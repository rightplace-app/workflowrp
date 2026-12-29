import assert from "node:assert/strict";
import { test } from "node:test";
import { open, said } from "./testing.ts";
import type { Opened } from "./testing.ts";

const back = ({ editor }: Opened): string[] => (editor.get().back ?? []).map((id) => said(editor, id));

test("after Undo and Redo it is known what to look at: the step that went back, not those that made room for it", () => {
  const page = open(["log 1", "log 2", "log 3", "log 4"]);
  const { editor } = page;
  assert.equal(editor.get().back, null);
  editor.move([page.id("log 1")], { list: "main", at: 4 });
  editor.choose(null);
  editor.undo();
  assert.deepEqual(back(page), ["log 1"]);
  editor.redo();
  assert.deepEqual(back(page), ["log 1"]);
  editor.undo();
  editor.remove([page.id("log 3")]);
  editor.choose(null);
  editor.undo();
  assert.deepEqual(back(page), ["log 3"]);
  editor.redo();
  assert.deepEqual(back(page), ["log 4"], "it is gone, and this one stands there now");
});

test("a value that was changed, and a step that is not finished, are looked at, too", () => {
  const page = open(["log 1", "log 2"]);
  const { editor } = page;
  editor.setValue(page.id("log 2"), "arg:0", "5");
  editor.undo();
  assert.deepEqual(back(page), ["log 2"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("math.add");
  const [draft] = editor.get().unfinished;
  editor.remove([draft.id]);
  editor.undo();
  assert.deepEqual(back(page), ["? math.add"]);
});
