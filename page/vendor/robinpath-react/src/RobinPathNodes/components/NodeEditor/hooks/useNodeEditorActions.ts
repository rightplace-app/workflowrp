import { useCallback } from "react";
import type { ASTNode } from "../../../types";
import { extractCodeFromNode } from "../../../utils/codeExtraction";
import { useRobinPathOps } from "../../../contexts/RobinPathOpsContext";

export function useNodeEditorActions(
  script: string | undefined,
  onChange: ((script: string, ast: ASTNode[]) => void) | undefined,
  setEditorError: (error: string | null) => void
) {
  const { onParseAST, onFormatScript, onAstToCode } = useRobinPathOps();

  const updateCodeAndNotify = useCallback(
    async (finalUpdatedAST: ASTNode[]) => {
      if (!onChange || script === undefined) return false;

      try {
        let updatedScript: string;

        // If script is empty, extract code from each node using codePos
        if (!script || !script.trim()) {
          const codeLines: string[] = [];
          for (const node of finalUpdatedAST) {
            const nodeCode = extractCodeFromNode(node, script);
            if (nodeCode) {
              codeLines.push(nodeCode.trim());
            }
          }
          updatedScript = codeLines.join('\n');
        } else if (onAstToCode) {
          // Canonical path — host applies the modified AST through
          // PatchPlanner + PatchApplier so decorator edits, set/assign
          // value changes and title/desc updates round-trip cleanly.
          updatedScript = await onAstToCode(script, finalUpdatedAST);
        } else if (onFormatScript) {
          // Legacy fallback — host only exposes a formatter. Mutations
          // to `finalUpdatedAST` are lost here; surfaced as a warning
          // so the missing wiring is obvious.
          console.warn(
            "[NodeEditor] onAstToCode not provided; falling back to format-only — AST mutations will not persist"
          );
          updatedScript = await onFormatScript(script);
        } else {
          updatedScript = script;
        }

        if (typeof updatedScript !== "string") {
          throw new Error("Failed to generate code from AST");
        }

        // Re-parse to get fresh AST with correct positions
        let finalAST = finalUpdatedAST;
        try {
          const regeneratedAST = await onParseAST(updatedScript);
          if (regeneratedAST && regeneratedAST.length > 0) {
            finalAST = regeneratedAST;
          }
        } catch (err) {
          console.error("[NodeEditor] Error regenerating AST:", err);
        }

        onChange(updatedScript, finalAST);
        setEditorError(null);
        return true;
      } catch (err: any) {
        console.error("[NodeEditor] AST Update Error:", err);
        setEditorError(err.message || "Failed to update code");
        return false;
      }
    },
    [script, onChange, setEditorError, onParseAST, onFormatScript, onAstToCode]
  );

  const handleConvertASTToCode = useCallback(
    async (ast: ASTNode[] | undefined, fullAst: ASTNode[] | undefined) => {
      if (!onChange || script === undefined || !ast) {
        console.warn(
          "[NodeEditor] Cannot convert AST to code: onChange, script, or ast is missing"
        );
        return;
      }

      try {
        const astToConvert = fullAst || ast;
        await updateCodeAndNotify(astToConvert);
      } catch (err) {
        console.error("[NodeEditor] Error converting AST to code:", err);
      }
    },
    [onChange, script, updateCodeAndNotify]
  );

  return { updateCodeAndNotify, handleConvertASTToCode };
}
