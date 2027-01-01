import { isWidth, LIST, OUTCOME, PANEL } from "../canvas/view/panel-width.ts";

// How the person likes the editor: steps, code or both, and whether the step
// list and the panel are open, and how wide they are.
export interface EditorView {
  mode?: "edit" | "both" | "code";
  list?: boolean;
  panel?: boolean;
  /** How wide the panel was pulled. */
  panelWidth?: number;
  listWidth?: number;
  /** How wide the outcome of a saved run was pulled. */
  outcomeWidth?: number;
  /** The notes of a step are open in the panel. */
  notes?: boolean;
  /** The headings that are folded in the window with all steps. */
  foldedSteps?: readonly string[];
}

/** What the editor before this one wrote for the same choice. */
const OLD_MODES: Record<string, EditorView["mode"]> = { node: "edit", "node-code": "both", code: "code", result: "edit" };
const MODES: readonly unknown[] = ["edit", "both", "code"];

/** Reads what was kept, also by the editor before this one; its widths and styles mean nothing any more. */
export function readView(stored: unknown): EditorView {
  if (typeof stored !== "object" || stored === null) return {};
  const { mode, list, panel, panelWidth, listWidth, outcomeWidth, notes, foldedSteps } = stored as Record<string, unknown>;
  const known = MODES.includes(mode) ? (mode as EditorView["mode"]) : typeof mode === "string" ? OLD_MODES[mode] : undefined;
  return {
    ...(known ? { mode: known } : {}), ...(typeof list === "boolean" ? { list } : {}), ...(typeof panel === "boolean" ? { panel } : {}), ...(isWidth(panelWidth, PANEL) ? { panelWidth } : {}), ...(isWidth(listWidth, LIST) ? { listWidth } : {}), ...(isWidth(outcomeWidth, OUTCOME) ? { outcomeWidth } : {}),
    ...(typeof notes === "boolean" ? { notes } : {}), ...(Array.isArray(foldedSteps) ? { foldedSteps: foldedSteps.filter((id): id is string => typeof id === "string") } : {}),
  };
}

/** A workflow that is opened for the first time shows its steps (owner, 2026-12-28), beside the code when that was the last choice. Later it opens as it was left (`canvas-views.ts`). */
export const firstMode = ({ mode }: EditorView): "edit" | "both" => (mode === "both" ? "both" : "edit");
