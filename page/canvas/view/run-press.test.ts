import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../state/testing.ts";
import { leftOutOf, NOT_READ, pressOf, takeTyped } from "./run-press.ts";

test("what is typed in a field is in the script before it runs", () => {
  const page = open("set $a as 1\nlog $a\n");
  assert.equal(takeTyped(page.editor), true);
  page.editor.startTyping({ step: page.id("set $a"), key: "value" }, "panel");
  page.editor.type("42");
  assert.equal(takeTyped(page.editor), true);
  assert.equal(page.text(), "set $a as 42\nlog $a\n");
  assert.equal(page.editor.get().typing, null);
});

test("what can not be saved keeps its field open with the reason, and nothing runs", () => {
  const page = open("set $a as 1\nlog $a\n");
  const at = { step: page.id("set $a"), key: "name" };
  page.editor.startTyping(at, "panel");
  page.editor.type("not a name");
  assert.equal(takeTyped(page.editor), false);
  const { typing, unsaved } = page.editor.get();
  assert.deepEqual([typing?.at, typing?.where, typing?.text], [at, "panel", "not a name"]);
  assert.ok(unsaved[0].why);
  assert.equal(page.text(), "set $a as 1\nlog $a\n");
  // Once more is no way around it.
  assert.equal(takeTyped(page.editor), false);
  // Somewhere else it waits, and the run says that it is not in it.
  page.editor.choose(page.id("log $a"));
  assert.equal(takeTyped(page.editor), true);
  assert.deepEqual(leftOutOf(page.editor.get()), { steps: 0, values: 1 });
});

test("a lone $ only asked for the names, and is no value", () => {
  const page = open("set $a as 1\nlog $a\n");
  page.editor.startTyping({ step: page.id("log $a"), key: "arg:0" });
  page.editor.type("$");
  assert.equal(takeTyped(page.editor), true);
  assert.equal(page.text(), "set $a as 1\nlog $a\n");
});

test("the row of the list that is marked is taken, as with Enter", () => {
  const page = open('set $name as "Ada"\nset $nap as 1\nlog "end"\n');
  const field = { step: page.id("log"), key: "arg:0" };
  const list = () => page.editor.rows().map((row) => row.text);
  // "$" and a name that was gone to.
  page.editor.startTyping(field);
  page.editor.type("$");
  page.editor.moveRow(1);
  const wanted = list()[page.editor.get().typing!.row];
  assert.equal(takeTyped(page.editor), true);
  assert.equal(page.text(), `set $name as "Ada"\nset $nap as 1\nlog ${wanted}\n`);
  page.editor.undo();
  // The same words as another kind of text.
  page.editor.startTyping(field);
  page.editor.type("end$na");
  assert.deepEqual(list().slice(0, 2), ['"end$na"', "`end$na`"]);
  page.editor.moveRow(1);
  assert.equal(takeTyped(page.editor), true);
  assert.equal(page.text(), 'set $name as "Ada"\nset $nap as 1\nlog `end$na`\n');
  page.editor.undo();
  // Whoever goes to a row and then types on has chosen nothing.
  page.editor.startTyping(field);
  page.editor.type("$n");
  page.editor.moveRow(1);
  page.editor.type("$");
  assert.equal(takeTyped(page.editor), true);
  assert.equal(page.text(), 'set $name as "Ada"\nset $nap as 1\nlog "end"\n');
});

test("a value of which nobody can say where it belongs is not written by running", () => {
  const page = open('log "one" "two"\n');
  page.editor.setPanel(false);
  page.editor.startTyping({ step: page.id("log"), key: "arg:0" });
  page.editor.type("ONE");
  page.editor.receive('log "x" "y" "z"\n');
  // The panel asks first, and is opened for it.
  assert.equal(takeTyped(page.editor), false);
  assert.equal(page.editor.get().panel, true);
  page.editor.keepTyped();
  assert.deepEqual([page.editor.get().typing?.outside, page.editor.get().unsaved[0].ask], [null, true]);
  assert.equal(takeTyped(page.editor), false);
  assert.equal(page.text(), 'log "x" "y" "z"\n');
  assert.equal(page.editor.get().typing?.text, "ONE");
});

test("a step that was changed elsewhere while one typed is asked about first", () => {
  const page = open("log 1\nlog 2\n");
  page.editor.startTyping({ step: page.id("log 1"), key: "arg:0" });
  page.editor.type("7");
  page.editor.receive("log 5\nlog 2\n", "elsewhere");
  page.editor.setPanel(false);
  if (!page.editor.get().typing) page.editor.startTyping({ step: page.id("log 5"), key: "arg:0" });
  assert.equal(page.editor.get().typing?.outside, "changed");
  assert.equal(takeTyped(page.editor), false);
  assert.equal(page.editor.get().panel, true);
  assert.equal(page.editor.get().typing?.text, "7");
});

test("a whole line in the card for a new step is taken; words that only look for a step are not", () => {
  const page = open("log 1\n");
  const place = () => ({ list: page.editor.get().script.parts[0].list.id, at: 1 });
  page.editor.openAdd(place());
  assert.equal(takeTyped(page.editor), true);
  page.editor.typeAdd('log "two"');
  assert.equal(takeTyped(page.editor), true);
  assert.equal(page.text(), 'log 1\nlog "two"\n');

  page.editor.openAdd(place());
  page.editor.typeAdd("log");
  assert.equal(takeTyped(page.editor), false);
  assert.equal(page.editor.get().adding?.text, "log");
  // Said at the card, too, until something else is typed.
  assert.equal(page.editor.get().notice!.text, "Choose a step from the list first, then run");
  assert.equal(page.editor.get().adding?.why, page.editor.get().notice!.text);
  page.editor.typeAdd("set $q as (1 +");
  assert.equal(page.editor.get().adding?.why, undefined);
  assert.equal(takeTyped(page.editor), false);
  assert.equal(page.editor.get().adding?.why, "This is no step yet, so nothing ran");
  assert.equal(page.text(), 'log 1\nlog "two"\n');
});

test("what is said in the footer fits there", () => {
  const page = open("log 1\n");
  const said = ["log", "set $q as (1 +"].map((text) => {
    page.editor.openAdd({ list: page.editor.get().script.parts[0].list.id, at: 1 });
    page.editor.typeAdd(text);
    takeTyped(page.editor);
    return page.editor.get().notice!.text;
  });
  for (const text of [...said, NOT_READ]) assert.ok(text.length <= 48, text);
});

test("a press that was meant for Stop does not run it once more", () => {
  const press = (more: Partial<Parameters<typeof pressOf>[0]>) => pressOf({ isStop: false, isStopping: false, count: 1, at: 10_000, turnedAt: -Infinity, ...more });
  assert.equal(press({}), "run");
  assert.equal(press({ isStop: true }), "stop");
  // It ended by itself a moment before, or the press waited behind the end.
  assert.equal(press({ turnedAt: 9_940 }), null);
  assert.equal(press({ turnedAt: 12_000 }), null);
  assert.equal(press({ turnedAt: 9_000 }), "run");
  assert.equal(press({ isStop: true, count: 2 }), null);
  assert.equal(press({ isStop: true, isStopping: true }), null);
  // Enter on the button counts no presses.
  assert.equal(press({ count: 0 }), "run");
});

test("a step that is not finished is left out as one, whatever waits in it", () => {
  const page = open("log 1\n");
  page.editor.openAdd({ list: page.editor.get().script.parts[0].list.id, at: 1 });
  page.editor.pick("if");
  assert.equal(page.editor.get().unfinished.length, 1);
  page.editor.leave();
  assert.deepEqual(leftOutOf(page.editor.get()), { steps: 1, values: 0 });
});
