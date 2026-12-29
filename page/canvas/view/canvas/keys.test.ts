import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOf, isLetter, keysOf, RUN_KEYS, runKeyOf, shown, STOP_KEYS } from "./keys.ts";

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

test("⌘↩ runs and ⌘. stops, and nothing that is near to them does", () => {
  assert.equal(runKeyOf(press("Enter", { key: "Enter", metaKey: true }), true), "run");
  assert.equal(runKeyOf(press("NumpadEnter", { key: "Enter", metaKey: true }), true), "run");
  assert.equal(runKeyOf(press("Enter", { key: "Enter", ctrlKey: true }), false), "run");
  assert.equal(runKeyOf(press("Period", { key: ".", metaKey: true }), true), "stop");
  assert.equal(runKeyOf(press("KeyV", { key: ".", metaKey: true }), true), "stop", "another keyboard");
  for (const none of [{}, { shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true, shiftKey: true }, { metaKey: true, altKey: true }, { metaKey: true, ctrlKey: true }]) {
    assert.equal(runKeyOf(press("Enter", { key: "Enter", ...none }), true), null, JSON.stringify(none));
  }
  for (const none of [{}, { shiftKey: true }, { metaKey: true, shiftKey: true }]) assert.equal(runKeyOf(press("Period", { key: ".", ...none }), true), null, JSON.stringify(none));
  assert.equal(commandOf(press("Enter", { metaKey: true }), true), null, "the canvas has nothing of its own there");
  assert.deepEqual([shown(RUN_KEYS, true), shown(STOP_KEYS, true), shown(RUN_KEYS, false), shown(STOP_KEYS, false)], ["⌘↩", "⌘.", "Ctrl+Enter", "Ctrl+."]);
});
