/** What typing writes, and what it shows before: from the first letter to Enter, Tab, Escape or a press elsewhere. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { open } from "./testing.ts";
import type { Opened } from "./testing.ts";
import type { ValueAt } from "./types.ts";

/** Types into a value of the first step and leaves it. The line after it, or the reason that nothing was written. */
function left(page: Opened, at: Omit<ValueAt, "step">, text: string): string {
  const { editor } = page;
  const [first] = editor.get().script.parts[0].list.items;
  assert.equal(editor.startTyping({ step: first.id, ...at }, "panel"), true);
  editor.type(text);
  editor.leave();
  const { unsaved } = editor.get();
  return unsaved.length > 0 ? `(${unsaved[0].why})` : page.text().split("\n")[0];
}
const after = (line: string, key: string, text: string, path?: number[]): string => left(open([line, ...(line.startsWith("for ") ? ["  log 1", "endfor"] : [])]), { key, ...(path ? { path } : {}) }, text);

test("a number typed halfway is no text: it waits and says why", () => {
  assert.match(after("set $x as 1", "value", "0."), /^\(/);
  assert.equal(after("set $x as 1", "value", "0.5"), "set $x as 0.5");
  assert.equal(after("set $x as 1", "value", "later"), 'set $x as "later"');
});

test("a formula in brackets stays a formula, with one pair of brackets", () => {
  assert.equal(after("log (math.add 1 2)", "arg:0", "math.add 1 3"), "log (math.add 1 3)");
  assert.equal(after("log (math.add 1 2)", "arg:0", "(math.add 1 3)"), "log (math.add 1 3)");
  assert.equal(after("log(math.add 1 2)", "arg:0", "math.add 1 3"), "log(math.add 1 3)");
});

test("the range of a loop can be typed as it stands there, with brackets or without", () => {
  assert.equal(after("for $i in range 1 10", "list", "range 1 20"), "for $i in range 1 20");
  assert.equal(after("for $i in range 1 10", "list", "(range 1 3)"), "for $i in (range 1 3)");
});

test("a text can be made empty, and two quote marks are the empty text", () => {
  assert.equal(after('set $x as "a"', "value", ""), 'set $x as ""');
  assert.equal(after('set $x as "a"', "value", '""'), 'set $x as ""');
  assert.equal(after('string.replace "a b" " " "x" into $r', "arg:2", ""), 'string.replace "a b" " " "" into $r');
  assert.equal(after('set $x as ["a", "b"]', "value", "", [1]), 'set $x as ["a", ""]');
});

test("a name with nothing behind its dot is no name, as a value and as a result", () => {
  assert.match(after("set $x as 1", "value", "$order."), /behind the dot/);
  assert.match(after("set $x as 1", "name", "order."), /^\(/);
  assert.match(after("math.add 1 2 into $x", "result", "order."), /^\(/);
  assert.equal(after("set $x as 1", "value", "$order.id"), "set $x as $order.id");
});

test("what is shown while one types is what leaving writes", () => {
  const { editor, id, text } = open(["set $order as {id: 1}", "log $order", "set $x as 1"]);
  editor.startTyping({ step: id("set $x"), key: "value" }, "panel");
  assert.equal(editor.preview(), null, "nothing is typed yet");
  editor.type("$ord");
  const shown = editor.preview();
  editor.type("$order.");
  assert.equal(editor.preview(), null, "this can not be written, so the old value stays");
  editor.type("$ord");
  assert.deepEqual(editor.preview(), shown);
  editor.leave();
  assert.ok(shown === null || text().includes(`set $x as ${shown.text}\n`), text());
  editor.startTyping({ step: id("log $order"), key: "arg:0" }, "panel");
  editor.type("7");
  assert.deepEqual([editor.preview()?.text, editor.preview()?.whole, editor.preview()?.splices.length], ["7", "7", 1]);
  assert.ok(text().includes("log $order"), "to look at it writes nothing");
});

test("one value of a list is shown with the whole list around it", () => {
  const { editor, id } = open(["set $x as [1, 2, 3]"]);
  editor.startTyping({ step: id("set"), key: "value", path: [1] }, "panel");
  editor.type("5");
  assert.deepEqual([editor.preview()?.text, editor.preview()?.whole], ["5", "[1, 5, 3]"]);
});

test("Shift and Tab go back value by value, and end the typing before the first", () => {
  const { editor, id, text } = open(["math.add 1 2 into $x"]);
  // The card says "Add 2 to 1", so the second value comes first there.
  editor.startTyping({ step: id("math"), key: "arg:0" }, "card");
  editor.type("5");
  editor.take(undefined, "back");
  assert.equal(text(), lines("math.add 5 2 into $x"));
  assert.equal(editor.get().typing?.at.key, "arg:1");
  editor.take(undefined, "back");
  assert.equal(editor.get().typing, null);
});

test("Escape after another kind takes the new kind back, without a trace in the undo", () => {
  const { editor, id, text } = open(["log 1", 'set $x as "a"']);
  const at = { step: id("set"), key: "value" };
  editor.setValue(at.step, "value", "0");
  editor.startTyping(at, "panel", true);
  assert.equal(text(), lines("log 1", "set $x as 0"));
  editor.cancel();
  assert.equal(text(), lines("log 1", 'set $x as "a"'));
  assert.deepEqual([editor.undo(), editor.redo()], [false, false]);
});

test("Escape in a field that was there before leaves the last change alone", () => {
  const { editor, id, text } = open(['set $x as "a"']);
  const at = { step: id("set"), key: "value" };
  editor.setValue(at.step, "value", "0");
  editor.startTyping(at, "panel");
  editor.type("12");
  editor.cancel();
  assert.equal(text(), lines("set $x as 0"));
});

test("only the steps that still read the old name are renamed with it", () => {
  const { editor, id, text } = open(["set $total as 1", "set $count as 2", "math.add $total 1 into $total", "log $total"]);
  editor.startTyping({ step: id("math"), key: "result" }, "panel");
  editor.type("sum");
  editor.take(editor.rows().findIndex((row) => row.kind === "here"));
  assert.equal(text(), lines("set $total as 1", "set $count as 2", "math.add $total 1 into $sum", "log $total"));
  assert.equal(editor.renameLeft(), true);
  assert.equal(text(), lines("set $total as 1", "set $count as 2", "math.add $total 1 into $sum", "log $sum"));
  editor.undo();
  assert.equal(text(), lines("set $total as 1", "set $count as 2", "math.add $total 1 into $total", "log $total"), "both are one undo");
});

test("another name for a file goes to every call of it", () => {
  const { editor, id, text } = open(['import "f" as g', "g.run 1", "set $x as (g.run 2)", "other.run 3"]);
  editor.startTyping({ step: id("import"), key: "alias" }, "panel");
  editor.type("if");
  editor.leave();
  assert.match(editor.get().unsaved[0].why, /"if" is a word of the language/);
  editor.startTyping({ step: id("import"), key: "alias" }, "panel");
  editor.type("p");
  editor.leave();
  assert.equal(text(), lines('import "f" as p', "p.run 1", "set $x as (p.run 2)", "other.run 3"));
});

test("the comment at the end of a line can be changed and taken away", () => {
  const { editor, id, text } = open(['log "x" # why so']);
  for (const [typed, line] of [["because", 'log "x" # because'], ["", 'log "x"']]) {
    editor.startTyping({ step: id("log"), key: "tail" }, "panel");
    editor.type(typed);
    editor.leave();
    assert.equal(text(), lines(line));
  }
});

test("without the text for the first card the next heading takes its place, and the footer says so", () => {
  const { editor, text } = open(["# Purpose", "", "# Section one", "", "set $a as 1"]);
  editor.startTyping({ step: editor.get().script.parts[0].id, key: "note" }, "panel");
  editor.type("");
  editor.leave();
  assert.equal(text(), lines("# Section one", "", "set $a as 1"));
  assert.match(editor.get().notice!.text, /“Section one” comes first in the script now/);
});
