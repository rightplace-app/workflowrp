/** The editor in React. The only file here that knows it. */
import { useSyncExternalStore } from "react";
import type { CanvasEditor } from "./editor.ts";
import type { EditorState } from "./types.ts";

/** The whole state. What uses it is drawn again after every change, also after every typed letter. */
export function useEditor(editor: CanvasEditor): EditorState {
  return useSyncExternalStore(editor.subscribe, editor.get, editor.get);
}

/**
 * One thing out of the state: a card asks whether it is chosen, and is drawn again only when that
 * changes. `pick` has to give the same value while nothing changed: a word, a number, or a part of the
 * state as it is, and no new object.
 */
export function useEditorValue<T>(editor: CanvasEditor, pick: (state: EditorState) => T): T {
  const read = () => pick(editor.get());
  return useSyncExternalStore(editor.subscribe, read, read);
}
