import assert from "node:assert/strict";
import { test } from "node:test";
import { findStep } from "../model/read.ts";
import { open } from "../state/testing.ts";
import type { Opened } from "../state/testing.ts";
import { stepKey } from "./step-keys.ts";
import type { Pressed } from "./canvas/keys.ts";

const press = ({ editor }: Opened, key: string, more: Partial<Pressed> = {}): boolean => {
  const run = stepKey(editor, { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...more }, true);
  run?.();
  return run !== null;
};
const SCRIPT = "log 1\nif $a\n  log 2\nendif\nlog 3\n";

test("the arrows go through the steps, fold a block and go out of it", () => {
  const at = open(SCRIPT);
  at.editor.choose(at.id("log 2"));
  press(at, "ArrowLeft");
  assert.deepEqual(at.chosen(), ["if $a"]);
  press(at, "ArrowLeft");
  assert.equal(at.editor.get().folds.size, 1);
  press(at, "ArrowDown");
  assert.deepEqual(at.chosen(), ["log 3"]);
  press(at, "ArrowUp");
  press(at, "ArrowRight");
  assert.equal(at.editor.get().folds.size, 0);
  press(at, "ArrowRight");
  assert.deepEqual(at.chosen(), ["log 2"]);
});

test("Delete takes the chosen steps, and nothing when none is chosen", () => {
  const at = open(SCRIPT);
  assert.equal(press(at, "Backspace"), false);
  at.editor.choose(at.id("log 1"));
  press(at, "Delete");
  assert.equal(at.text(), "if $a\n  log 2\nendif\nlog 3\n");
  at.editor.undo();
  assert.equal(at.text(), SCRIPT);
});

test("a key RightPlace or the page has for something else is left alone", () => {
  const at = open(SCRIPT);
  at.editor.choose(at.id("log 1"));
  for (const [key, more] of [["d", { metaKey: true }], ["c", { metaKey: true, shiftKey: true }], ["Tab", {}], ["x", {}], ["Backspace", { metaKey: true }]] as const) assert.equal(press(at, key, more), false, key);
});

test("the right arrow goes on to the next way, and the left one out of the block", () => {
  const at = open("if $a\n  log 1\nelse\n  log 2\n  log 3\nendif\n");
  at.editor.choose(at.id("log 1"));
  press(at, "ArrowRight");
  assert.deepEqual(at.chosen(), ["log 2"]);
  press(at, "ArrowRight");
  assert.deepEqual(at.chosen(), ["log 2"], "there is no way behind it");
  press(at, "ArrowLeft");
  assert.deepEqual(at.chosen(), ["if $a"]);
});

test("Home, End and Shift choose to the ends", () => {
  const at = open(SCRIPT);
  at.editor.choose(at.id("log 2"));
  press(at, "End", { shiftKey: true });
  assert.deepEqual(at.chosen(), ["log 2", "log 3"]);
  press(at, "Home");
  assert.deepEqual(at.chosen(), ["log 1"]);
  press(at, "ArrowDown", { shiftKey: true });
  assert.deepEqual(at.chosen(), ["log 1", "if $a"]);
});

test("the place of the key counts: ⌘A and ⌥↓ with a Korean keyboard", () => {
  const at = open(SCRIPT);
  assert.ok(press(at, "ㅁ", { code: "KeyA", metaKey: true }));
  assert.equal(at.editor.get().chosen.length, 4);
  at.editor.choose(at.id("log 1"));
  assert.ok(press(at, "ArrowDown", { altKey: true }));
  assert.equal(at.text(), "if $a\n  log 1\n  log 2\nendif\nlog 3\n");
});

test("Home goes to the first step, past the first card and the heading above it", () => {
  const at = open("# What it is for\n\n# Load\n\nlog 1\nlog 2\n");
  at.editor.choose(at.id("log 2"));
  press(at, "Home");
  assert.deepEqual(at.chosen(), ["log 1"]);
  const empty = open("");
  press(empty, "Home");
  assert.deepEqual(empty.chosen(), ["main"]);
});

test("→ goes into a block, also into one in which nothing stands yet", () => {
  const at = open("log 1\nif $a > 0\nendif\nlog 2\n");
  at.editor.choose(at.id("if $a"));
  press(at, "ArrowRight");
  const { ways } = findStep(at.editor.get().script, at.id("if $a"))!;
  assert.deepEqual(at.editor.get().adding?.place, { list: ways[0].list.id, at: 0 });
  assert.equal(at.editor.get().notice, null);
  // Where one way has a step, that is what one goes to.
  const other = open("if $a > 0\nelse\n  log 1\nendif\n");
  other.editor.choose(other.id("if $a"));
  press(other, "ArrowRight");
  assert.deepEqual(other.chosen(), ["log 1"]);
});
