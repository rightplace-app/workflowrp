/**
 * AST-related atoms
 */

import { atom } from "jotai";
import type { ASTNode } from "../types";
import { extractEventAST, extractFunctionsFromAST } from "../utils/astParts";
import { scriptAtom } from "./script";

// AST atoms
export const astAtom = atom([] as ASTNode[]);
export const extractedFunctionsAtom = atom([] as ASTNode[]);
export const eventASTAtom = atom([] as ASTNode[]);
export const astErrorAtom = atom(null as string | null);
export const astLoadingAtom = atom(false);

/** The script `astAtom` was read from; null before the first read. Steps are
 *  found in the script by line, so a tree may only change this very script. */
export const astScriptAtom = atom(null as string | null);
/** The one way to put a new tree in place: with the script it was read from. */
export const treeAtom = atom(null, (_get, set, script: string, ast: ASTNode[]) => {
  set(astAtom, ast);
  set(astScriptAtom, script);
  set(extractedFunctionsAtom, extractFunctionsFromAST(ast));
  set(eventASTAtom, extractEventAST(ast));
  set(astErrorAtom, null);
});
/** Why the nodes show an older script than there is now: it cannot be read. "" when they do not. */
export const nodesLockedAtom = atom((get) => (get(astScriptAtom) === get(scriptAtom) ? "" : (get(astErrorAtom) ?? "")));

// Editor AST atom — REMOVED in Day 4. Was previously a separate writable
// atom holding the same content as `astAtom`, written at a slightly
// different debounce by `useASTGeneration`. The audit (plan/AUDIT.md §1.1,
// defect A "parallel AST holders") traced canvas-vs-nav-tree drift back to
// this pair of independent writers.
//
// Day-3 introduced the new derived atom infrastructure. Day-4 collapsed
// editorAstAtom to an alias of astAtom, then migrated the 8 consumer call
// sites to import astAtom directly. With zero importers remaining, the
// export is removed. Any future code that needs an "editor-specific" AST
// view should add a NEW derived atom over astAtom — not a parallel one.

/** Surface-level error captured from any subsystem (parse, orphan-decorator
 *  scan, runtime). Rendered in DevToolPanel's "Errors" tab; each entry can
 *  optionally point at a script line so the "Fix in Code" button can jump
 *  the user there, or carry an `action` link that opens a host-specific
 *  destination (e.g. WP admin AI Providers settings) so the user can fix
 *  the root cause in one click instead of hunting for the right page. */
export interface AppError {
  id: string;
  type: "parse" | "orphan-decorator" | "runtime";
  message: string;
  line?: number;
  nodeKey?: string;
  hint?: string;
  /** Optional one-click remediation link. Host-supplied so each app
   *  (WP admin, Tauri desktop) can route to its own settings page. */
  action?: { label: string; href: string };
}
export const appErrorsAtom = atom([] as AppError[]);
