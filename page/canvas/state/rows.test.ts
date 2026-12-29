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
