/**
 * Script-as-source-of-truth atoms (Phase 3 / Day 3).
 *
 * See:
 *   - docs/adr/0001-script-as-source-of-truth.md (the decision)
 *   - plan/STATE_DESIGN.md (atom shapes)
 *   - plan/AUDIT.md (state inventory before the refactor)
 *
 * Day 3 lands the infrastructure WITHOUT swapping consumers — the existing
 * writable `astAtom` from `./ast.ts` keeps running, and the new derived
 * `astAtom` here is exported but NOT aliased into the public namespace via
 * `./index.ts`. Day 4 migrates consumers from the writable to the derived,
 * then deletes the old one and renames this one.
 *
 * Why no alias during Day 3: existing consumers call
 * `useSetAtom(astAtom)` and `setAst(...)`. A derived async atom is not
 * writable. Aliasing this atom over the writable one would break every
 * setter call (which is most of the editor's mutation paths). Day 3's
 * exit criterion is "smoke test still passes" — the safe path keeps the
 * old atom live until Day 4 swaps each setter to write into `scriptAtom`
 * instead, at which point the derived AST re-resolves automatically.
 */

import { atom } from "jotai";
import { loadable } from "../../../shims/jotai-utils";
import type { ASTNode } from "../types";

/**
 * SOURCE: the canonical script string. Every editor mutation funnels
 * through `setScriptAtom`. Default `''`. Hosts initialise this via the
 * `script` prop on `<RobinPathNodes>`; subsequent updates flow outward
 * via the `onScriptChange` callback.
 *
 * This atom replaces the dead `scriptAtom` previously declared in
 * `./execution.ts:240`. That declaration is removed in this commit and
 * the one fallback reader (`useNodeContextMenu.ts`) is repointed here.
 */
export const scriptAtom = atom<string>("");

/**
 * Parser injection. The library does not ship a parser — hosts wire
 * the runtime they prefer (PHP backend, JS @robinpath/core, Tauri
 * sidecar, etc.) via the `onParseAST` prop on `<RobinPathNodes>`. The
 * library entry point writes the prop into this atom on mount; the
 * derived `astAtom` reads from it during derivation.
 *
 * Stored as a mutable ref wrapper so that React's identity-changing
 * callbacks (e.g. inline arrow functions, or props recreated on every
 * host render) don't churn the derivation. The CURRENT value of
 * `parserAtom.current` is read on each derive; replacing the wrapper
 * object only invalidates derivations that depend on the wrapper
 * reference, not on its inner `current`.
 */
export type ParserFn = (script: string) => Promise<ASTNode[]>;
export const parserAtom = atom<{ current: ParserFn | null }>({ current: null });

/**
 * Printer injection. Same shape and rationale as `parserAtom`. Required
 * for form-panel and canvas mutations to round-trip back to source.
 * Without it, the library degrades to "code editor only" mode for
 * mutations: form-panel edits no-op (no AST→code path; updatedScript
 * falls through to the original).
 */
export type PrinterFn = (script: string, ast: ASTNode[]) => Promise<string>;
export const printerAtom = atom<{ current: PrinterFn | null }>({ current: null });

/**
 * Last successfully-resolved AST. Used as the displayed AST during a
 * transient parse failure (mid-typing in code editor — script is
 * unparseable for a few ms) so the canvas / nav tree don't blank out.
 * Internal-ish: consumers should read `astAtom` (or `astLoadableAtom`),
 * which already factors this in. Writable from a subscription effect
 * (Day 4 wires it).
 */
export const previousAstAtom = atom<ASTNode[]>([]);

/**
 * Last parse error message; null when the most recent parse succeeded.
 * Surfaced in DevToolPanel's Errors tab. Renamed from the existing
 * `astErrorAtom` (in `./ast.ts`) and relocated here; Day 4 deletes the
 * old name. During Day 3 both exist; nothing reads from this atom yet.
 */
export const parseErrorAtom = atom<string | null>(null);

/**
 * DERIVED: parsed AST. Async because parsing goes through the
 * host-provided parser. Resolution rules:
 *
 *   - Empty / whitespace-only script -> resolve to `[]` (no error).
 *   - Parser missing (host hasn't wired it yet, or first render) ->
 *     resolve to `previousAstAtom` (keeps current display).
 *   - Parser throws -> resolve to `previousAstAtom` (don't blank UI);
 *     error message lands in `parseErrorAtom` via the side-effect
 *     subscription wired in Day 4.
 *   - Parser returns -> resolve to the new AST; `previousAstAtom` is
 *     updated by the same subscription.
 *
 * Consumers MUST NOT call `useAtom` on this directly without a Suspense
 * boundary because reads return a Promise that suspends. Use
 * `astLoadableAtom` for non-Suspense reads (the canvas, which can't
 * suspend during a drag interaction).
 */
export const astAtom = atom(async (get): Promise<ASTNode[]> => {
  const script = get(scriptAtom);
  if (!script.trim()) return [];
  const parser = get(parserAtom).current;
  if (!parser) return get(previousAstAtom);
  try {
    return await parser(script);
  } catch {
    // Side-effect subscription (Day 4) sets parseErrorAtom and updates
    // previousAstAtom on success; this branch keeps the UI stable.
    return get(previousAstAtom);
  }
});

/**
 * Loadable wrapper around `astAtom` for consumers that need
 * loading/error states without suspending (e.g. the canvas mid-drag).
 *
 * Usage:
 *   const ast = useAtomValue(astLoadableAtom);
 *   if (ast.state === 'loading') return <Spinner />;
 *   if (ast.state === 'hasError') return <Err />;
 *   return <Canvas ast={ast.data} />;
 */
export const astLoadableAtom = loadable(astAtom);
