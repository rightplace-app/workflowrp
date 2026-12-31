import { PANEL_LEAST, PANEL_MOST } from "../canvas/view/panel-width.ts";

// How the person likes the editor: steps, code or both, and whether the step
// list and the panel are open, and how wide the panel is.
export interface EditorView {
  mode?: "edit" | "both" | "code";
  list?: boolean;
  panel?: boolean;
  /** How wide the panel was pulled. */
  panelWidth?: number;
}

/** What the editor before this one wrote for the same choice. */
const OLD_MODES: Record<string, EditorView["mode"]> = { node: "edit", "node-code": "both", code: "code", result: "edit" };
const MODES: readonly unknown[] = ["edit", "both", "code"];

/** Reads what was kept, also by the editor before this one; its widths and styles mean nothing any more. */
export function readView(stored: unknown): EditorView {
  if (typeof stored !== "object" || stored === null) return {};
  const { mode, list, panel, panelWidth } = stored as Record<string, unknown>;
  const known = MODES.includes(mode) ? (mode as EditorView["mode"]) : typeof mode === "string" ? OLD_MODES[mode] : undefined;
  return { ...(known ? { mode: known } : {}), ...(typeof list === "boolean" ? { list } : {}), ...(typeof panel === "boolean" ? { panel } : {}), ...(typeof panelWidth === "number" && panelWidth >= PANEL_LEAST && panelWidth <= PANEL_MOST ? { panelWidth } : {}) };
}

/** A workflow opens with its steps (owner, 2026-12-28), beside the code when that was the last choice. */
export const firstMode = ({ mode }: EditorView): "edit" | "both" => (mode === "both" ? "both" : "edit");
