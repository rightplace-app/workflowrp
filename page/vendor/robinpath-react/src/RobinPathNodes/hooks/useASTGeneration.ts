import { useEffect } from 'react';
import { useSetAtom, useStore } from 'jotai';
import type { ASTNode } from '../types';
import {
  astScriptAtom,
  treeAtom,
  astErrorAtom,
  astLoadingAtom,
  appErrorsAtom,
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

export function useASTGeneration(
  script: string,
  onChange?: (script: string, ast: ASTNode[]) => void,
  onParseAST?: (script: string) => Promise<ASTNode[]>
) {
  const store = useStore();
  const setTree = useSetAtom(treeAtom);
  const setError = useSetAtom(astErrorAtom);
  const setLoading = useSetAtom(astLoadingAtom);
  const setAppErrors = useSetAtom(appErrorsAtom);

  // Main AST generation effect (debounced below — see setTimeout).
  useEffect(() => {
    // The tree is of this very script already: the node editor put it there with
    // its change (reading it again would give the form new objects while the
    // person types), or an edit that could not be read was taken back.
    if (store.get(astScriptAtom) === script) {
      setError(null);
      setLoading(false);
      setAppErrors((all) => all.filter((entry) => entry.type !== "parse"));
      return;
    }

    let isCancelled = false;

    const updateAST = async () => {
      if (!script || !script.trim()) {
        if (!isCancelled) {
          setTree(script, []);
          setAppErrors([]);
          onChange?.(script, []);
        }
        return;
      }

      if (!onParseAST) return;

      // An earlier error stays until the script can be read again.
      if (!isCancelled) setLoading(true);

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

        if (!isCancelled) {
          setTree(script, newAst || []);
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
  }, [script, store, setTree, setError, setLoading, setAppErrors, onChange, onParseAST]);
}
