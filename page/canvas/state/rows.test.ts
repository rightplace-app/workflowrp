import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "./testing.ts";
import type { Opened } from "./testing.ts";
import { isScript } from "./rows.ts";

const SOME = ["$order = {id: 1, status: \"new\"}", "$orders = [1, 2]", "set $count as 5", "log 1"];
/** The rows for what is typed into the value of "log 1", with a star before the marked one. */
const rows = ({ editor, id }: Opened, text: string): string[] => {
  editor.cancel();
  editor.startTyping({ step: id("log 1"), key: "arg:0" });
  if (text !== "") editor.type(text);
  return editor.rows().map((row, index) => `${index === editor.get().typing?.row ? "*" : ""}${row.kind} ${row.text}`);
};

test("first what was typed, as it will be written, then the names that have it in them", () => {
  const opened = open(SOME);
  assert.deepEqual(rows(opened, "12").slice(0, 2), ["*number 12", 'text "12"']);
  assert.ok(rows(opened, "coun").includes("name $count"));
  assert.equal(rows(opened, "coun")[0], '*text "coun"');
});

test("$order marks $order, and $order.st its part", () => {
  const opened = open(SOME);
  assert.ok(rows(opened, "$order").includes("*name $order"));
  assert.ok(rows(opened, "$order.st").includes("*name $order.status"));
  opened.editor.take();
  assert.match(opened.text(), /log \$order\.status\n$/);
});

test("a name that no step makes is offered as it is typed, and $ alone is the last value", () => {
  const opened = open(["log 1"]);
  assert.deepEqual(rows(opened, "$other"), ["*name $other"]);
  assert.equal(opened.editor.rows()[0].about, "no step makes it");
  assert.deepEqual(rows(opened, "$"), ["*name $"]);
  assert.equal(opened.editor.rows()[0].about, "the last value");
  assert.equal(rows(open(SOME), "$").at(-1), "name $", "names come first, for most people type it to see them");
});

test("the arrow keys go round, and Enter takes the marked row", () => {
  const opened = open(["log 1"]);
  rows(opened, "12");
  opened.editor.moveRow(1);
  opened.editor.take();
  assert.equal(opened.text(), 'log "12"\n', "the row with quotes was chosen, so it is a text now");
});

test("the card for a new step finds steps by their words, and takes a whole line", () => {
  const { editor, text } = open(["log 1"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.typeAdd("math.add 1 2");
  assert.deepEqual(editor.addRows()[0], { kind: "line", text: "math.add 1 2" });
  editor.take();
  assert.equal(text(), "log 1\nmath.add 1 2\n");
  editor.openAdd({ list: "main", at: 0 });
  editor.typeAdd("send a letter to nobody at all");
  assert.ok(editor.addRows().every((row) => row.kind === "step"), "a sentence is no line of the language");
  editor.typeAdd("qqqqqq");
  assert.equal(editor.take(), false);
  assert.match(editor.get().notice!.text, /Nothing is called "qqqqqq"/);
});

test("a letter that was copied by chance is no workflow", () => {
  const ctx = open(["log 1"]).editor.ctx();
  assert.equal(isScript(ctx, 'log "a"\nmath.add 1 2\n'), true);
  assert.equal(isScript(ctx, "if $a\n  log 1\nendif\n"), true);
  assert.equal(isScript(ctx, "Dear Ann\nthank you for the letter\n"), false);
  assert.equal(isScript(ctx, "if $a\n  log 1\n"), false);
  assert.equal(isScript(ctx, ""), false);
});

test("blanks alone are a text of their own, and only an empty field is empty", () => {
  const typed = (line: string, key: string, text: string): [string, string] => {
    const { editor, id, text: all } = open([line]);
    editor.startTyping({ step: id(line.split(" ")[0]), key });
    editor.type(text);
    const { typing } = editor.get();
    const row = editor.rows()[typing!.row];
    editor.leave();
    return [all().trimEnd(), row?.text ?? ""];
  };
  assert.deepEqual(typed('array.join $l ", " into $x', "arg:1", " "), ['array.join $l " " into $x', '" "']);
  assert.deepEqual(typed('string.split $t "," into $y', "arg:1", " "), ['string.split $t " " into $y', '" "']);
  assert.deepEqual(typed('string.concat "a" "," "b" into $z', "arg:1", " "), ['string.concat "a" " " "b" into $z', '" "']);
  assert.deepEqual(typed('log "a"', "arg:0", "  "), ['log "  "', '"  "']);
  assert.deepEqual(typed('log "a" "b"', "arg:1", ""), ['log "a"', ""], "an empty field takes the value away");
  // Where only a number, a name or a condition can stand, blanks are nothing.
  assert.deepEqual(typed("math.add 1 2 into $a", "result", " "), ["math.add 1 2", ""]);
  const { editor, id } = open(["repeat 3", "  log 1", "endrepeat"]);
  editor.startTyping({ step: id("repeat"), key: "times" });
  editor.type(" ");
  editor.leave();
  assert.match(editor.get().unsaved[0].why, /missing/);
});

test("a new step is written with a blank as its value", () => {
  const { editor, text } = open(['set $t as "a b"']);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("string.split");
  editor.type("$t");
  editor.take();
  editor.type(" ");
  assert.equal(editor.take(), true);
  assert.match(text(), /string\.split \$t " "/);
});

test("the name for how the model came to its answer is a name one makes, not a text", () => {
  const opened = open(["set $why as 1", "think into $answer", "  Say hello", "endthink", "log $answer"]);
  const { editor, id } = opened;
  editor.startTyping({ step: id("think"), key: "observe" });
  assert.deepEqual(editor.rows().slice(0, 1).map((row) => [row.kind, row.label, row.text]), [["here", "A new name", "$why2"]]);
  editor.type("reason");
  assert.deepEqual(editor.rows().map((row) => [row.kind, row.text]), [["here", "$reason"]], "no text in quotes, which the language does not take here");
  editor.take();
  assert.match(opened.text(), /^think observe \$reason into \$answer$/m);
  assert.deepEqual(editor.get().unsaved, []);
  // From here on it is a name like any other, and it is offered to the steps below.
  assert.ok(rows({ ...opened, id: (start) => id(start === "log 1" ? "log $answer" : start) }, "reas").includes("name $reason"));
});
