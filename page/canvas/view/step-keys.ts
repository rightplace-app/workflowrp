/**
 * The keys that do something with the chosen steps. They mean the same wherever steps are chosen, so they
 * stand here once and not in each place. Whoever calls this makes sure that the focus is on the steps and
 * not in a field: there Delete takes a letter away, not a step.
 */
import { readingOrder } from "../layout/order.ts";
import { placeOfStep } from "../model/read.ts";
import type { CanvasEditor } from "../state/editor.ts";

export interface PressedKey {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** What a press means, or null when it is none of these keys. */
export function stepKey(editor: CanvasEditor, { key, metaKey, ctrlKey, altKey, shiftKey }: PressedKey): (() => void) | null {
  const state = editor.get();
  if (metaKey || ctrlKey) {
    if (altKey || shiftKey) return null;
    switch (key.toLowerCase()) {
      case "a": return () => editor.chooseAll();
      case "c": return () => void editor.copy();
      case "x": return () => void editor.cut();
      case "v": return () => void editor.paste();
      default: return null;
    }
  }
  if (altKey) {
    if (key === "ArrowDown") return shiftKey ? () => void editor.duplicate() : () => void editor.nudge(1);
    return key === "ArrowUp" && !shiftKey ? () => void editor.nudge(-1) : null;
  }
  const how = shiftKey ? "range" : "only";
  switch (key) {
    case "ArrowDown": return () => editor.chooseNext(how);
    case "ArrowUp": return () => editor.choosePrevious(how);
    case "Home":
    case "End": {
      const part = state.script.parts.find((one) => one.id === state.part);
      const id = part && readingOrder(part, state.folds, state.unfinished).at(key === "Home" ? 0 : -1);
      return id === undefined ? null : () => editor.choose(id, how);
    }
    // As in every tree: the arrow closes what is open first, and then goes out of it.
    case "ArrowLeft":
    case "ArrowRight": {
      if (shiftKey || state.cursor === null) return null;
      const id = state.cursor;
      const at = placeOfStep(state.script, id);
      const isBlock = (at?.step.ways.length ?? 0) > 0;
      if (key === "ArrowLeft") {
        if (isBlock && !state.folds.has(id)) return () => editor.fold(id);
        return () => void (at?.up && editor.choose(at.up.id));
      }
      return () => (isBlock && state.folds.has(id) ? editor.unfold(id) : isBlock ? editor.chooseNext() : undefined);
    }
    case "Backspace":
    case "Delete": return shiftKey || state.chosen.length === 0 ? null : () => void editor.remove();
    case "Escape": return state.chosen.length === 0 ? null : () => editor.choose(null);
    default: return null;
  }
}
