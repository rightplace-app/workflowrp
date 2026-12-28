import { useEffect, useRef } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import type { ASTNode } from '../types';
import {
  astAtom,
  extractedFunctionsAtom,
  eventASTAtom,
  astErrorAtom,
  astLoadingAtom,
  appErrorsAtom,
  isUpdatingFromNodeEditorAtom,
  lastScriptFromNodeEditorAtom,
  type AppError,
} from '../atoms';

/** Detect decorators (`@title`, `@desc`, `@pos`, …) that aren't followed by
 *  a statement before EOF or another decorator chain that itself has no
 *  statement. Orphan decorators silently break the parser and the user
 *  sees a blank canvas without an error — surfacing them up front gives
 *  them an actionable target plus a "Fix in Code" jump. */
function findOrphanDecorators(script: string): Array<{ name: string; line: number }> {
  const lines = script.split("\n");
  const orphans: Array<{ name: string; line: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const match = trimmed.match(/^@([A-Za-z_][A-Za-z0-9_]*)/);
    if (!match) continue;
    let attached = false;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) continue;
      if (next.startsWith("//") || next.startsWith("#")) continue;
      if (next.startsWith("@")) continue;
      attached = true;
      break;
    }
    if (!attached) orphans.push({ name: match[1], line: i + 1 });
  }
  return orphans;
}

/**
 * Extract function definitions from the AST (replaces getExtractedFunctions).
 * Scans for 'define' nodes at any depth.
 */
function extractFunctionsFromAST(ast: ASTNode[]): ASTNode[] {
  const functions: ASTNode[] = [];
  const walk = (nodes: ASTNode[]) => {
    for (const node of nodes) {
      if (node.type === 'define') {
        functions.push(node);
      }
      if (node.body) walk(node.body);
      if (node.thenBranch) walk(node.thenBranch);
      if (node.elseBranch) walk(node.elseBranch);
      if (node.elseifBranches) {
        for (const b of node.elseifBranches) {
          if (b.body) walk(b.body);
        }
      }
      if (node.blocks) {
        for (const b of node.blocks) {
          if (b.body) walk(b.body);
        }
      }
    }
  };
  walk(ast);
  return functions;
}

/**
 * Extract event handler AST nodes (replaces getEventAST).
 * Scans for 'onBlock' nodes.
 */
function extractEventAST(ast: ASTNode[]): ASTNode[] {
  const events: ASTNode[] = [];
  const walk = (nodes: ASTNode[]) => {
    for (const node of nodes) {
      if (node.type === 'onBlock') {
        events.push(node);
      }
      if (node.body) walk(node.body);
      if (node.thenBranch) walk(node.thenBranch);
      if (node.elseBranch) walk(node.elseBranch);
    }
  };
  walk(ast);
  return events;
}

export function useASTGeneration(
  script: string,
  onChange?: (script: string, ast: ASTNode[]) => void,
  onParseAST?: (script: string) => Promise<ASTNode[]>
) {
  const setAst = useSetAtom(astAtom);
  const setExtractedFunctions = useSetAtom(extractedFunctionsAtom);
  const setEventAST = useSetAtom(eventASTAtom);
  const setError = useSetAtom(astErrorAtom);
  const setLoading = useSetAtom(astLoadingAtom);
  const setAppErrors = useSetAtom(appErrorsAtom);

  // Day-4: editorAstAtom collapsed into astAtom. setEditorAst now writes
  // the same atom as setAst — kept here under the legacy name so the effect
  // bodies (lines 132, 144) need no further edits this phase.
  const setEditorAst = useSetAtom(astAtom);
  const [isUpdatingFromNodeEditor, setIsUpdatingFromNodeEditor] = useAtom(isUpdatingFromNodeEditorAtom);
  const [lastScriptFromNodeEditor, setLastScriptFromNodeEditor] = useAtom(lastScriptFromNodeEditorAtom);

  // Debounce timer refs — prevent AST parsing on every keystroke
  const editorAstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainAstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Generate AST when script changes (for editor highlighting)
  // Debounced: waits 400ms after last keystroke before parsing
  useEffect(() => {
    // Same guard as the main AST effect — `lastScriptFromNodeEditor`
    // defaults to `""`, so don't treat empty-script transitions as
    // node-editor-driven (otherwise deleting the last node leaves the
    // editor AST stale).
    if (
      isUpdatingFromNodeEditor ||
      (lastScriptFromNodeEditor !== "" && script === lastScriptFromNodeEditor)
    ) {
      return;
    }

    if (lastScriptFromNodeEditor !== '' && script !== lastScriptFromNodeEditor) {
      setLastScriptFromNodeEditor('');
    }

    if (!script || !script.trim()) {
      setEditorAst([]);
      setLastScriptFromNodeEditor('');
      return;
    }

    if (!onParseAST) return;

    // Debounce — don't parse until user stops typing for 400ms
    if (editorAstTimerRef.current) clearTimeout(editorAstTimerRef.current);
    editorAstTimerRef.current = setTimeout(async () => {
      try {
        const generatedAst = await onParseAST(script);
        setEditorAst(generatedAst || []);
      } catch (error) {
        console.error('Error generating AST for editor:', error);
      }
    }, 400);

    return () => {
      if (editorAstTimerRef.current) clearTimeout(editorAstTimerRef.current);
    };
  }, [script, setEditorAst, isUpdatingFromNodeEditor, lastScriptFromNodeEditor, setLastScriptFromNodeEditor, onParseAST]);

  // Main AST generation effect (debounced below — see setTimeout).
  useEffect(() => {
    // Skip when the NodeEditor has already pushed a fresh AST through
    // its own commit path (form edits, decorator toggles, …). The parent
    // immediately runs setAst with the regenerated AST and flips
    // `isUpdatingFromNodeEditor` for ~500 ms; re-parsing the same script
    // here would clobber the just-committed atom with a *new* tree of
    // identical content, which churns memoised refs downstream and was
    // showing up in the form as a brief flicker back to the previous
    // value when the parse landed on top of the user's still-pending
    // input.
    //
    // The `script === lastScriptFromNodeEditor` check ONLY suppresses
    // re-parses when the node editor has actually written a script
    // (sentinel non-empty value). The atom defaults to `""`, so without
    // the `lastScriptFromNodeEditor !== ""` guard, deleting the last
    // node — which yields `script === ""` — would be mistaken for a
    // node-editor-driven update and the empty-AST branch below would
    // never fire, leaving the deleted card on the canvas.
    if (
      isUpdatingFromNodeEditor ||
      (lastScriptFromNodeEditor !== "" && script === lastScriptFromNodeEditor)
    ) {
      return;
    }

    let isCancelled = false;

    const updateAST = async () => {
      if (!script || !script.trim()) {
        if (!isCancelled) {
          setAst([]);
          setExtractedFunctions([]);
          setEventAST([]);
          setError(null);
          setAppErrors([]);
          onChange?.(script, []);
        }
        return;
      }

      if (!onParseAST) return;

      if (!isCancelled) {
        setLoading(true);
        setError(null);
      }

      // Orphan decorator scan — runs before parse so the user sees a clear
      // diagnostic even when the parser silently strips them. Each entry
      // points at a script line so DevToolPanel's "Fix in Code" button
      // can jump there.
      const orphans = findOrphanDecorators(script);
      const orphanErrors: AppError[] = orphans.map((o) => ({
        id: `orphan-${o.line}-${o.name}`,
        type: "orphan-decorator",
        message: `Orphan @${o.name} on line ${o.line} — decorator has no following statement`,
        line: o.line,
        hint: `Remove @${o.name} or add a node beneath it.`,
      }));

      try {
        const newAst = await onParseAST(script);

        if (isCancelled) return;

        // Extract functions and events from the AST locally
        const functions = extractFunctionsFromAST(newAst || []);
        const eventAst = extractEventAST(newAst || []);

        if (!isCancelled) {
          setAst(newAst || []);
          setExtractedFunctions(functions);
          setEventAST(eventAst);
          setError(null);
          setAppErrors(orphanErrors);
          onChange?.(script, newAst || []);
        }
      } catch (err) {
        console.error('Error generating AST:', err);
        if (!isCancelled) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          setError(errorMessage);
          setAppErrors([
            ...orphanErrors,
            {
              id: "parse-error",
              type: "parse",
              message: errorMessage,
            },
          ]);
        }
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    };

    // Debounced parse — coalesces rapid script changes (typing in the
    // code editor) but stays short enough that explicit user actions
    // (cut, paste, duplicate, context-menu mutations) feel immediate.
    // 150 ms is well under the perceptual threshold while still
    // batching key-by-key updates.
    const timeoutId = setTimeout(() => {
      updateAST().catch(err => {
        console.error('Unhandled error in updateAST:', err);
        if (!isCancelled) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          setError(errorMessage);
          setLoading(false);
        }
      });
    }, 150);

    return () => {
      isCancelled = true;
      clearTimeout(timeoutId);
    };
  }, [script, setAst, setExtractedFunctions, setEventAST, setError, setLoading, setAppErrors, onChange, onParseAST, isUpdatingFromNodeEditor, lastScriptFromNodeEditor]);
}
