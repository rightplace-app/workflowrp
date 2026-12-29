/** What the tests of the editor share. Nothing on the page uses it. */
import assert from "node:assert/strict";
import { catalog } from "../layout/layout-testing.ts";
import { idOf, lines } from "../model/edit-testing.ts";
import { thingsOf } from "../model/identity.ts";
import { placeOfStep, textOf, walk } from "../model/read.ts";
import type { Script } from "../model/types.ts";
import { inOrder } from "./drafts.ts";
import { createEditor } from "./editor.ts";
import type { CanvasEditor, EditorOptions } from "./editor.ts";
import { GONE } from "./waiting.ts";

export interface Opened {
  editor: CanvasEditor;
  /** Every script the page got. */
  out: string[];
  /** The id of the step, heading or part that begins with these letters. */
  id(start: string, nth?: number): string;
  text(): string;
  /** The chosen steps by the first line of their text; an unfinished one as "?" and its name. */
  chosen(): string[];
  clip: { text: string };
}

/** An editor with a page that hands every script back at once, as the real one does. */
export function open(text: string | string[], more: Partial<EditorOptions> = {}): Opened {
  const out: string[] = [];
  const clip = { text: "" };
  const editor = createEditor({
    script: typeof text === "string" ? text : lines(...text), catalog,
    onChange(next) {
      out.push(next);
      editor.receive(next);
    },
    clipboard: { read: async () => clip.text, write: async (next) => void (clip.text = next) },
    ...more,
  });
  return {
    editor, out, clip,
    id: (start, nth) => idOf(editor.get().script, start, nth),
    text: () => editor.get().script.text,
    chosen: () => editor.get().chosen.map((id) => said(editor, id)),
  };
}

export function said(editor: CanvasEditor, id: string): string {
  const { script, unfinished } = editor.get();
  const draft = unfinished.find((one) => one.id === id);
  if (draft) return `? ${draft.entry}`;
  const thing = thingsOf(script).find((one) => one.id === id);
  return thing ? script.text.slice(thing.at).split("\n")[0] : id;
}

/** The text of every step, without the steps inside: what must never get lost. */
export function stepsIn(script: Script): string[] {
  const found: string[] = [];
  for (const part of script.parts) walk(part, (step) => void found.push(textOf(script, step.ways.length > 0 ? step.head : step.text)));
  return found;
}

/** What always holds, whatever was done. */
export function check(editor: CanvasEditor): void {
  const state = editor.get();
  const { script } = state;
  const ids = thingsOf(script).map((thing) => thing.id);
  assert.equal(new Set(ids).size, ids.length, "an id is there twice");
  const known = new Set([...ids, ...script.parts.map((part) => part.id), ...state.unfinished.map((one) => one.id)]);
  if (!script.problems.some((problem) => problem.locks)) {
    for (const id of state.chosen) assert.ok(known.has(id), `chosen, but not there: ${id}`);
    // A text whose step was taken away elsewhere stays, and says so.
    for (const { at, why } of state.unsaved) assert.ok(known.has(at.step) || why === GONE, `not saved, but not there: ${at.step}`);
    const lists = new Set(script.parts.flatMap((part) => {
      const all = [part.list.id];
      walk(part, (step) => void all.push(...step.ways.map((way) => way.list.id)));
      return all;
    }));
    for (const { place, around } of state.unfinished) {
      assert.ok(lists.has(place.list), `an unfinished step in a list that is not there: ${place.list}`);
      for (const id of around) assert.ok(known.has(id), `around a step that is not there: ${id}`);
      const held = around.map((id) => placeOfStep(script, id)!);
      held.forEach((one, index) => assert.ok(index === 0 || (one.list === held[0].list && one.index > held[index - 1].index), "a block round steps that are not together"));
      assert.equal(place.before, undefined);
    }
    assert.equal(inOrder(state.unfinished), state.unfinished, "unfinished steps out of their order");
  }
  assert.ok(script.parts.some((part) => part.id === state.part), "a part is shown that is not there");
  assert.equal(new Set(state.chosen).size, state.chosen.length, "chosen twice");
  assert.ok(state.cursor === null ? state.chosen.length === 0 : state.chosen.includes(state.cursor), "the cursor is on a step that is not chosen");
  // While half a block is there, the field waits for its step.
  if (state.typing && !state.typing.outside && !script.problems.some((problem) => problem.locks)) assert.ok(known.has(state.typing.at.step), "typing into a step that is not there");
}
