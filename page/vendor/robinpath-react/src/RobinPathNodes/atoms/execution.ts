/**
 * Execution and run state atoms
 */

import { atom } from "jotai";
import { atomWithStorage } from "../../../shims/jotai-utils";
import type { ASTNode, RunLog, ExecutionStep } from "../types";
import { astAtom, eventASTAtom } from "./ast";

// Dev tool tab atom. The `form` tab is host-supplied — it appears only
// when a host plugs into `customComponents.devToolFormTab` (typically
// for scripts that declare `@type` inputs). When no host content is
// available, DevToolPanel hides the tab and falls back to `log`.
export type DevToolTabType = "errors" | "result" | "log" | "variable" | "form";
export const devToolTabAtom = atomWithStorage<DevToolTabType>("comp-rp-dev-tool__tab", "log");

/**
 * Availability flag for the Form tab. Set by RobinPathNodes whenever
 * the host provides `customComponents.devToolFormTab`; consumed by
 * both DevToolPanel (own tabs in edit mode) and TabBar (result-mode
 * strip) so the tab visibility stays consistent across modes.
 */
export const devToolFormTabAvailableAtom = atom(false);

/** "Run" view-toggle option in the tab bar. Pure visual state — does
 *  not trigger execution. Switched on automatically when Run All fires
 *  (so the user knows a run is "in view"); user can also click it to
 *  toggle without triggering a run. */
export const runViewActiveAtom = atom(false);

// Result view mode atom
export type ResultViewMode = "json" | "table" | "raw";
export const resultViewModeAtom = atomWithStorage<ResultViewMode>("robinpath-result-view-mode", "raw");

// ── Result Drawer (right-side inset panel) ──
//
// The drawer replaces the fullscreen `editMode === "result"` mode. It
// auto-opens on Run All / Run This Block / Run From Here, keeping the
// canvas visible alongside the output so users don't lose their place.
// Width is persisted per-user so it survives reloads.
export const resultDrawerOpenAtom = atomWithStorage<boolean>("rp.resultDrawer.open", false);
export const resultDrawerWidthAtom = atomWithStorage<number>("rp.resultDrawer.width", 420);

// Phase-4 of the drawer migration flipped this default to `true` —
// the drawer is now the only result UI and the fullscreen `editMode
// === "result"` mode is gone (along with the third "Result" button
// in the top tab strip). The atom stays in place rather than being
// deleted so existing localStorage values for users who flipped it
// off during phases 1-3 still serialise without warning. New users
// get `true`. Future cleanup may delete the atom entirely once the
// migration is more than a release old.
export const resultDrawerEnabledAtom = atomWithStorage<boolean>("rp.resultDrawer.enabled", true);

// Run section atoms
export const runResultAtom = atom(null as unknown);
export const runErrorAtom = atom(null as string | null);
export const runLogsAtom = atom([] as RunLog[]);
export const executionStepsAtom = atom([] as ExecutionStep[]);
export const variablesAtom = atom({} as Record<string, unknown>);

/**
 * Builder-declared form variables (mirrors `variablesAtom` but for the
 * pre-run shape). Populated by `RobinPathNodes` whenever the host
 * supplies a `formManifest` so the navigator's Values tab can show
 * draggable pills for each form input — even before the script has
 * been run. Independent of `variablesAtom` so a runtime value never
 * silently overrides the declared one (the navigator merges both).
 *
 * Array (not record) preserves the form-builder's field order, which
 * matches the order users drag from.
 */
export interface FormVariableEntry {
  /** Bare variable name, no `$` prefix — matches VariableTable's
   *  keyPath convention so NodeForm.tsx's drop handler accepts it
   *  without translation. */
  name: string;
  /** Form-builder label, used as the row's secondary text. */
  label?: string;
  /** Form-builder kind: 'string' | 'number' | 'bool' | 'select' | 'credential'. */
  kind: string;
  /** Live value from the Configure tab's preview state. */
  value: unknown;
}
export const formVariablesAtom = atom<FormVariableEntry[]>([]);

// ── Node Flow State (n8n-style execution visualization) ──

export interface NodeExecutionState {
  status: 'idle' | 'running' | 'done' | 'error' | 'skipped';
  durationMs?: number;
  result?: unknown;
  error?: string;
  logs?: string[];
  variables?: Record<string, unknown>;
  /** Progress: current/total (from `progress` builtin) */
  progressCurrent?: number;
  progressTotal?: number;
  progressMessage?: string;
  /** Branch taken (for if/else nodes) */
  branch?: string;
}

/** Maps nodeKey → execution state. Updated in real-time via SSE block events. */
export const nodeFlowStateAtom = atom(new Map<string, NodeExecutionState>());

// ── Script structure: derived from AST (Figma pattern — single source of truth) ──

interface StructureNode {
  key: string;
  label: string;
  type: string;
  children?: StructureNode[];
}

interface ParsedVariable {
  name: string;
  description?: string;
  initialValue?: unknown;
}

/**
 * Pick a label for a structure node. Only honors the `@title` decorator
 * — every other decorator (especially `@pos x y` from drag-positioned
 * nodes) is metadata and must not bleed into the label. Falls back to
 * the AST `name` field, then the node type.
 */
function getStructureLabel(node: ASTNode): string {
  const decorators = (node as any).decorators;
  if (Array.isArray(decorators)) {
    const titleDec = decorators.find((d: any) => d?.name === "title");
    if (titleDec) {
      if (titleDec.value !== undefined) return String(titleDec.value);
      const arg = titleDec.args?.[0];
      if (arg?.type === "string" || arg?.type === "literal") {
        return String(arg.value);
      }
    }
  }
  return (node as any).name || node.type || "unknown";
}

/**
 * Recursively build a navigator-friendly structure tree. Walks `body`
 * for the usual block-bearing types (def / do / for / together / on /
 * node) and the `thenBranch` / `elseifBranches[].body` / `elseBranch`
 * triplet for `ifBlock` so its branch contents show up under the if
 * node in the navigator just like def / do / on children do.
 *
 * Keys are computed from the path so the navigator → canvas selection
 * round-trip stays in sync (matches the React Flow nodeKey scheme:
 * `root-0`, `root-1-then-0`, `root-2-elseif-0-1`, …).
 */
function buildStructureNode(node: ASTNode, parentKey: string, index: number): StructureNode {
  // Day-9: use positional key first to match the React Flow canvas
  // identity scheme (`root-N`, `root-N-then-M`, …) and the runtime
  // block-event keys synthesised by `handleRun` in the host. Previously
  // this preferred the parser's `nodeKey` (e.g. `node_3`), which meant
  // nav-tree clicks set `selectedNodeKeyAtom = "node_3"` while canvas
  // clicks set it to `"root-2"` — same node, two names, drift between
  // surfaces. The docstring above already specified the canonical scheme;
  // the code accidentally inverted the precedence. The positional path
  // is now primary; we keep nodeKey as a last-resort fallback only when
  // a node lacks both a parser nodeKey and a parent context (shouldn't
  // happen with the current parser).
  const key = `${parentKey}-${index}`;
  const type = node.type || "unknown";

  let children: StructureNode[] = [];
  if (type === "ifBlock") {
    const thenBranch = ((node as any).thenBranch || []) as ASTNode[];
    const elseifBranches = ((node as any).elseifBranches || []) as Array<{ body?: ASTNode[] }>;
    const elseBranch = ((node as any).elseBranch || []) as ASTNode[];
    children = [
      ...thenBranch.map((c, i) => buildStructureNode(c, `${key}-then`, i)),
      ...elseifBranches.flatMap((b, j) =>
        (b?.body ?? []).map((c, i) => buildStructureNode(c, `${key}-elseif-${j}`, i)),
      ),
      ...elseBranch.map((c, i) => buildStructureNode(c, `${key}-else`, i)),
    ];
  } else {
    const body = ((node as any).body || []) as ASTNode[];
    children = body.map((c, i) => buildStructureNode(c, key, i));
  }

  return {
    key,
    label: getStructureLabel(node),
    type,
    children,
  };
}

/**
 * Walk the AST and collect every top-level (and nested) `set $foo as ...`
 * assignment so the dev panel's Variable tab can show declared variables
 * with their initial values. Without this, `displayedVariables` falls back
 * to an empty array and the tab always reads "No variables found".
 */
function collectVariables(nodes: ASTNode[] | undefined): ParsedVariable[] {
  if (!nodes || nodes.length === 0) return [];
  const seen = new Map<string, ParsedVariable>();
  const walk = (list: ASTNode[]) => {
    for (const node of list) {
      const n = node as unknown as {
        type: string;
        targetName?: string;
        literalValue?: unknown;
        body?: ASTNode[];
        thenBody?: ASTNode[];
        elseBody?: ASTNode[];
        elseifBranches?: Array<{ body?: ASTNode[] }>;
      };
      if (n.type === "assignment" && n.targetName && !seen.has(n.targetName)) {
        seen.set(n.targetName, {
          name: n.targetName,
          initialValue: n.literalValue,
        });
      }
      // Recurse into block bodies so nested assignments inside if/for/do
      // also surface in the Variable tab.
      if (n.body) walk(n.body);
      if (n.thenBody) walk(n.thenBody);
      if (n.elseBody) walk(n.elseBody);
      if (n.elseifBranches) {
        for (const branch of n.elseifBranches) {
          if (branch.body) walk(branch.body);
        }
      }
    }
  };
  walk(nodes);
  return Array.from(seen.values());
}

/** Derived atom — always in sync with AST, no effects needed */
export const scriptStructureAtom = atom((get) => {
  const ast = get(astAtom);
  const events = get(eventASTAtom);
  if (!ast || ast.length === 0) return null;
  return {
    main: ast
      .filter((n) => n.type !== "define" && n.type !== "onBlock")
      .map((n, i) => buildStructureNode(n, "root", i)),
    functions: ast
      .filter((n) => n.type === "define")
      .map((n, i) => buildStructureNode(n, "root", i)),
    // Events use the `event-${i}` key scheme so navigator clicks resolve
    // against eventAST (via findNodeInAST(.., 'event')) and tabs open
    // under the `event-` prefix that astForConnectionsAtom understands.
    events: (events || []).map((n, i) => buildStructureNode(n, "event", i)),
    /** Declared variables walked from the AST. Powers the Variable tab. */
    variables: collectVariables(ast),
  };
});
export const isRunningAtom = atom(false);
export const hasRunOnceAtom = atom(false);
export const stopRunAtom = atom(false);

// Dev tool selected node for filtering
export const devToolSelectedNodeKeyAtom = atom("all" as string);

// Editor focus atom
export const isEditorFocusedAtom = atom(false);

// Node editor update tracking atoms (to prevent AST regeneration loops)
// Day-3 note: these flags exist because the current architecture has two
// independent writers into astAtom. Phase 3 deletes them once consumers
// migrate to the script-as-source model in Day 4 — there are no races to
// prevent when there's one writer (`scriptAtom`) and the AST is derived.
export const isUpdatingFromNodeEditorAtom = atom(false);
export const lastScriptFromNodeEditorAtom = atom("");

// `scriptAtom` previously lived here as a dead placeholder. It now lives
// in ./script.ts as the canonical source of truth. See ADR 0001.
// Re-exported here for backwards compatibility with the existing index.ts
// export — Day 4 removes both the re-export and the index.ts barrel entry.
export { scriptAtom } from "./script";
