import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOf, editorKeyOf, isLetter, KEYS, keysOf, RUN_KEYS, runKeyOf, SHEET, shown, signsOf, signsOfRow, stepKeyOf, STOP_KEYS } from "./keys.ts";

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
  assert.equal(runKeyOf(press("Enter", { key: "Enter", metaKey: true, shiftKey: true }), true), "runFrom");
  for (const none of [{}, { shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true, altKey: true }, { metaKey: true, ctrlKey: true }]) {
    assert.equal(runKeyOf(press("Enter", { key: "Enter", ...none }), true), null, JSON.stringify(none));
  }
  for (const none of [{}, { shiftKey: true }, { metaKey: true, shiftKey: true }]) assert.equal(runKeyOf(press("Period", { key: ".", ...none }), true), null, JSON.stringify(none));
  assert.equal(commandOf(press("Enter", { metaKey: true }), true), null, "the canvas has nothing of its own there");
  assert.deepEqual([shown(RUN_KEYS, true), shown(STOP_KEYS, true), shown(RUN_KEYS, false), shown(STOP_KEYS, false)], ["⌘↩", "⌘.", "Ctrl+Enter", "Ctrl+."]);
});

test("the window with all keys has every key of the table, once", () => {
  const told = SHEET.flatMap(({ rows }) => rows.flatMap(({ ids = [] }) => ids));
  assert.deepEqual([...told].sort(), Object.keys(KEYS).sort());
  for (const { rows } of SHEET) for (const row of rows) assert.ok(signsOfRow(row, true).flat().length > 0 && row.words !== "", row.words);
});

test("no key means two things in the same place, and none is one of RightPlace's own", () => {
  const all = Object.values(KEYS).flat();
  assert.equal(new Set(all).size, all.length);
  // shortcutDefs.ts and useGlobalShortcuts.ts of RightPlace. ⌘K is the first half of its keys for panes.
  const taken = ["mod+KeyB", "mod+alt+KeyB", "mod+KeyJ", "mod+KeyP", "mod+KeyD", "mod+shift+KeyD", "mod+shift+KeyO", "mod+shift+KeyF", "mod+KeyN", "mod+KeyT", "mod+KeyW", "mod+shift+KeyW", "mod+shift+KeyT",
    "mod+Comma", "ctrl+Tab", "ctrl+shift+Tab", "mod+shift+BracketLeft", "mod+shift+BracketRight", "mod+alt+ArrowLeft", "mod+alt+ArrowRight", "mod+KeyK", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `mod+Digit${digit}`)];
  assert.deepEqual(all.filter((keys) => taken.includes(keys)), []);
});

test("the arrows and Home count wherever they stand on the keyboard", () => {
  assert.equal(stepKeyOf(press("Numpad2", { key: "ArrowDown" }), true), "next");
  assert.equal(stepKeyOf(press("ArrowDown", { key: "ArrowDown", altKey: true, shiftKey: true }), true), "duplicate");
  assert.equal(stepKeyOf(press("KeyC", { key: "ㅊ", metaKey: true }), true), "copy");
  assert.equal(stepKeyOf(press("KeyC", { key: "c", ctrlKey: true }), true), null, "Ctrl is not ⌘ on a Mac");
  assert.equal(stepKeyOf(press("KeyC", { key: "c", metaKey: true, shiftKey: true }), true), null);
});

test("the keys of the whole editor", () => {
  assert.equal(editorKeyOf(press("KeyF", { key: "ㄹ", metaKey: true }), true), "find");
  assert.equal(editorKeyOf(press("KeyE", { key: "e", ctrlKey: true }), true), null, "on a Mac that moves the cursor");
  assert.equal(editorKeyOf(press("KeyK", { key: "k", metaKey: true }), true), null, "RightPlace's own");
  assert.equal(editorKeyOf(press("KeyK", { key: "K", metaKey: true, shiftKey: true }), true), "everything");
  assert.equal(editorKeyOf(press("Slash", { key: "?", shiftKey: true }), true), "keys");
  assert.equal(editorKeyOf(press("Minus", { key: "?", shiftKey: true }), false), "keys", "a German keyboard");
  assert.equal(editorKeyOf(press("Slash", { key: "/" }), true), null);
  assert.equal(editorKeyOf(press("F12", { key: "F12", shiftKey: true }), true), "used");
  assert.equal(editorKeyOf(press("ArrowUp", { key: "ArrowUp", metaKey: true }), true), "out");
});

test("the window shows each key alone", () => {
  assert.deepEqual(signsOf("mod+alt+KeyG", true), ["⌥", "⌘", "G"]);
  assert.deepEqual(signsOf("mod+alt+KeyG", false), ["Ctrl", "Alt", "G"]);
  assert.deepEqual(signsOf("shift+Slash", true), ["?"]);
  assert.deepEqual(signsOfRow({ ids: ["larger", "smaller"], words: "" }, true), [["⌘", "+"], ["⌘", "−"]]);
  assert.deepEqual(signsOfRow({ signs: ["mod", "press"], words: "" }, true), [["⌘", "press"]]);
});
