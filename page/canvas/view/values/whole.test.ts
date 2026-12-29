import assert from "node:assert/strict";
import { test } from "node:test";
import { heldAt } from "../../state/values.ts";
import { open } from "../../state/testing.ts";
import { addItem, moveRow, removeRow, renameKey } from "./pieces.ts";
import { change, waits } from "./whole.ts";
import type { Spot } from "./spots.ts";

const begin = (text: string) => {
  const page = open([text]);
  const step = page.id("set");
  return { ...page, step, type: (at: Omit<Spot, "step">, typed: string) => {
    assert.ok(page.editor.startTyping({ step, ...at } as Spot, "panel"));
    page.editor.type(typed);
  } };
};

test("what is being typed is written before a row is moved, added or taken away", () => {
  const { editor, text, step, type } = begin("set $x as [1, 2, 3]");
  type({ key: "value", path: [0] }, "10");
  assert.equal(change(editor, step, "value", (now) => moveRow(now, [], 0, 2)), "[2, 3, 10]");
  type({ key: "value", path: [2] }, "11");
  assert.equal(change(editor, step, "value", (now) => addItem(now, [], "4")), "[2, 3, 11, 4]");
  type({ key: "value", path: [1] }, "12");
  assert.equal(change(editor, step, "value", (now) => removeRow(now, [], 0), [0]), "[12, 11, 4]");
  assert.equal(text(), "set $x as [12, 11, 4]\n");
});

test("a text that is not saved never comes to stand in another row", () => {
  const { editor, text, step, type } = begin("set $x as [1, [2, 3], 4]");
  type({ key: "value", path: [1, 0] }, "$a + (");
  editor.leave();
  assert.equal(editor.get().unsaved.length, 1);
  assert.ok(waits(editor.get(), step, "value"));
  assert.ok(!waits(editor.get(), step, "value", [1]), "it is inside of this row");
  assert.ok(waits(editor.get(), step, "value", [0]));
  assert.equal(change(editor, step, "value", (now) => removeRow(now, [], 0), [0]), null);
  assert.equal(change(editor, step, "value", (now) => moveRow(now, [], 0, 1)), null);
  assert.equal(text(), "set $x as [1, [2, 3], 4]\n");
  assert.equal(editor.get().unsaved[0].text, "$a + (");
  // With its own row it goes, and one Undo after the other brings both back.
  assert.equal(change(editor, step, "value", (now) => removeRow(now, [], 1), [1]), "[1, 4]");
  assert.equal(editor.get().unsaved.length, 0);
  editor.undo();
  assert.equal(text(), "set $x as [1, [2, 3], 4]\n");
  editor.undo();
  assert.equal(editor.get().unsaved[0]?.text, "$a + (");
});

test("the name of an entry is typed like a value, and nothing else of the object changes", () => {
  const { editor, text, step, type } = begin('set $x as {id: 1, to: {name: "a", city: $c}}');
  const spot = { key: "value", path: [1], entry: 0 };
  const held = heldAt({ ctx: editor.ctx(), unfinished: [] }, { step, key: "value", path: [1] })!;
  type(spot, renameKey(held.text, 0, "first name"));
  editor.leave();
  assert.equal(text(), 'set $x as {id: 1, to: {"first name": "a", city: $c}}\n');
  type(spot, renameKey('{"first name": "a", city: $c}', 0, ""));
  editor.leave();
  assert.equal(text(), 'set $x as {id: 1, to: {"first name": "a", city: $c}}\n');
  assert.ok(waits(editor.get(), step, "value"));
  assert.ok(!waits(editor.get(), step, "value", [1, 0]), "the name belongs to its entry");
});
