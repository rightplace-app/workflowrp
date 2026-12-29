import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOf, isLetter, keysOf, shown } from "./keys.ts";

const press = (code: string, more: Partial<Parameters<typeof commandOf>[0]> = {}) => ({ key: "", code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...more });

test("the place of a key counts, not its letter", () => {
  assert.equal(commandOf(press("KeyZ", { key: "ㅋ", metaKey: true }), true), "undo");
  assert.equal(commandOf(press("KeyZ", { metaKey: true, shiftKey: true }), true), "redo");
  assert.equal(commandOf(press("KeyZ", { ctrlKey: true }), false), "undo");
  assert.equal(commandOf(press("KeyZ", { ctrlKey: true }), true), null, "Ctrl is not ⌘ on a Mac");
  assert.equal(commandOf(press("NumpadEnter"), true), "edit");
  assert.equal(commandOf(press("Digit1", { key: "!", shiftKey: true }), true), "fit");
});

test("a letter of any writing opens the card for a new step, a key with ⌘ does not", () => {
  for (const key of ["l", "L", "ㅎ", "é", "日"]) assert.ok(isLetter(press("", { key })), key);
  for (const key of ["1", " ", "Enter", "Process", "/"]) assert.ok(!isLetter(press("", { key })), key);
  assert.ok(!isLetter(press("KeyL", { key: "l", metaKey: true })));
});

test("the menus show the keys as the system does", () => {
  assert.equal(shown("alt+shift+Enter", true), "⌥⇧↩");
  assert.equal(shown("mod+shift+KeyZ", true), "⇧⌘Z");
  assert.equal(shown("mod+shift+KeyZ", false), "Ctrl+Shift+Z");
  assert.notEqual(keysOf("fit"), "");
});
