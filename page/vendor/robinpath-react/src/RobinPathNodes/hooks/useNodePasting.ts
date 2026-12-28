/**
 * Hook for handling node paste operations
 */

import { useCallback } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import type { ASTNode } from "../types";
import { findNodeInAST } from "../utils/astUtils";
import { nodeClipboardAtom, type NodeClipboard } from "../atoms";

interface UseNodePastingProps {
  script: string;
  ast: ASTNode[];
  eventAST: ASTNode[];
  onScriptChange?: (script: string) => void;
}

interface PasteToEmptyContext {
  parentNodeKey?: string;
}

interface PlusButtonPasteContext {
  fromKey?: string;
  toKey?: string;
}

export function useNodePasting({
  script,
  ast,
  eventAST,
  onScriptChange,
}: UseNodePastingProps) {
  const clipboard = useAtomValue(nodeClipboardAtom);
  const setClipboard = useSetAtom(nodeClipboardAtom);

  /**
   * Handle pasting into an empty body (empty function/for/do body or empty canvas)
   */
  const handlePasteToEmpty = useCallback(
    (context: PasteToEmptyContext) => {
      if (!clipboard) return;

      const lines = script.split("\n");
      const clipboardLines = clipboard.code.split("\n");

      let newLines: string[];
      let insertionDone = false;

      if (context.parentNodeKey) {
        // Pasting into an empty function/for/do body
        // First try to find in main AST
        let parentNode = findNodeInAST(context.parentNodeKey, ast);

        // If not found in main AST, check extracted functions and events
        if (!parentNode) {
          // Check if it's a func-* key - search for function definition in script
          if (context.parentNodeKey.startsWith("func-")) {
            const funcName = context.parentNodeKey.replace("func-", "");
            // Find the line with "def funcName" pattern
            const defLineIndex = lines.findIndex((line) => {
              const trimmed = line.trim();
              return (
                trimmed === `def ${funcName}` ||
                trimmed.startsWith(`def ${funcName} `) ||
                trimmed.startsWith(`def ${funcName}$`)
              );
            });
            if (defLineIndex !== -1) {
              // Create a synthetic node with codePos
              parentNode = {
                type: "define",
                codePos: { startRow: defLineIndex, endRow: defLineIndex, startCol: 0, endCol: 0 },
              } as ASTNode;
            }
          }
          // Check if it's an event-* key
          else if (context.parentNodeKey.startsWith("event-")) {
            const index = parseInt(
              context.parentNodeKey.replace("event-", ""),
              10
            );
            if (!isNaN(index) && eventAST && eventAST[index]) {
              parentNode = eventAST[index];
            }
          }
        }

        if (parentNode && parentNode.codePos) {
          const { startRow } = parentNode.codePos;

          // Determine indentation from the parent node's first line
          const parentFirstLine = lines[startRow] || "";
          const parentIndent = parentFirstLine.match(/^(\s*)/)?.[1] || "";
          const bodyIndent = parentIndent + "  "; // Add one level of indentation

          // Find and strip base indentation from clipboard content
          const nonEmptyLines = clipboardLines.filter((line) => line.trim());
          const baseIndent =
            nonEmptyLines.length > 0
              ? nonEmptyLines.reduce((min, line) => {
                  const indent = line.match(/^(\s*)/)?.[1] || "";
                  return indent.length < min.length ? indent : min;
                }, nonEmptyLines[0].match(/^(\s*)/)?.[1] || "")
              : "";

          // Re-indent clipboard lines: strip base indent, add target indent
          const indentedClipboardLines = clipboardLines.map((line) => {
            if (!line.trim()) return ""; // Empty lines stay empty
            const stripped = line.startsWith(baseIndent)
              ? line.slice(baseIndent.length)
              : line;
            return bodyIndent + stripped;
          });

          // Insert after the opening line
          newLines = [
            ...lines.slice(0, startRow + 1),
            ...indentedClipboardLines,
            ...lines.slice(startRow + 1),
          ];
          insertionDone = true;
        }
      }

      if (!insertionDone) {
        // Main canvas empty or fallback - insert at the beginning of the script
        newLines = [...clipboardLines, ...lines];
      }

      const newScript = newLines.join("\n");
      onScriptChange?.(newScript);

      // Clear cut clipboard after paste
      if (clipboard.isCut) {
        setClipboard(null);
      }
    },
    [clipboard, script, ast, eventAST, onScriptChange, setClipboard]
  );

  /**
   * Handle pasting from plus button context menu (after a specific node)
   */
  const handlePlusButtonPaste = useCallback(
    (context: PlusButtonPasteContext) => {
      if (!clipboard) return;

      const { fromKey } = context;
      const clipboardLines = clipboard.code.split("\n");
      const lines = script.split("\n");

      let insertLineIndex = -1;
      let targetIndent = "";

      if (fromKey) {
        // Find the node to insert after - check eventAST for event keys
        const isEventKey = fromKey.startsWith("event-");
        const fromNode = isEventKey
          ? findNodeInAST(fromKey, eventAST || [], "event")
          : findNodeInAST(fromKey, ast);
        if (fromNode && fromNode.codePos) {
          insertLineIndex = fromNode.codePos.endRow;
          // Get indentation from the from node's line
          const fromLine = lines[fromNode.codePos.startRow] || "";
          targetIndent = fromLine.match(/^(\s*)/)?.[1] || "";
        }
      }

      // If we couldn't find the node, insert at the end
      if (insertLineIndex === -1) {
        insertLineIndex = lines.length - 1;
      }

      // Find and strip base indentation from clipboard content
      const nonEmptyLines = clipboardLines.filter((line) => line.trim());
      const baseIndent =
        nonEmptyLines.length > 0
          ? nonEmptyLines.reduce((min, line) => {
              const indent = line.match(/^(\s*)/)?.[1] || "";
              return indent.length < min.length ? indent : min;
            }, nonEmptyLines[0].match(/^(\s*)/)?.[1] || "")
          : "";

      // Re-indent clipboard lines
      const indentedClipboardLines = clipboardLines.map((line) => {
        if (!line.trim()) return "";
        const stripped = line.startsWith(baseIndent)
          ? line.slice(baseIndent.length)
          : line;
        return targetIndent + stripped;
      });

      // Insert after the target line
      const newLines = [
        ...lines.slice(0, insertLineIndex + 1),
        ...indentedClipboardLines,
        ...lines.slice(insertLineIndex + 1),
      ];

      const newScript = newLines.join("\n");
      onScriptChange?.(newScript);

      // Clear cut clipboard after paste
      if (clipboard.isCut) {
        setClipboard(null);
      }
    },
    [clipboard, script, ast, eventAST, onScriptChange, setClipboard]
  );

  return {
    clipboard,
    handlePasteToEmpty,
    handlePlusButtonPaste,
  };
}
