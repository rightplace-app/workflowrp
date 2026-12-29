import assert from "node:assert/strict";
import { test } from "node:test";
import { readScript, stepsOf } from "../../model/read.ts";
import { around, groups, markFrom, ownLines, paint, spanOf } from "./paint.ts";
import type { CodeLine } from "./paint.ts";

const told = (lines: CodeLine[]) => lines.map(({ number, indent, pieces }) => `${number}|${indent}|${pieces.map(({ text, kind, marked }) => `${marked ? "[" : ""}${kind ? `${kind}:` : ""}${text}${marked ? "]" : ""}`).join("·")}`);
const first = (text: string) => {
  const script = readScript(text);
  return { script, step: stepsOf(script.parts[0].list)[0] };
};

test("names, texts and words of the language have their own look", () => {
  const { script, step } = first('math.multiply $order.total "a" 2 into $tax # why\n');
  assert.deepEqual(told(paint(script, step.text)), ["1|0|math·.·multiply· ·name:$order.total· ·value:\"a\"· ·value:2· ·word:into· ·name:$tax· ·quiet:# why"]);
});

test("a key of an object is no word of the language", () => {
  const { script, step } = first("set $x as {key: 1, in: true}\n");
  assert.ok(!told(paint(script, step.text))[0].includes("word:key"));
  assert.ok(!told(paint(script, step.text))[0].includes("word:in"));
});

test("nothing of the text is lost, also over several lines and with Windows line ends", () => {
  for (const text of ["log \"a\" \\\n  \"b\"\n", "log \"a\" \\\r\n  \"b\"\r\n", "\n\nlog 1", "think into $a\n  Say it.\n  And more\nendthink\n", "if $a == 1\n\tlog 2\nendif", "$x = {a: [1, 2], \n  b: \"ü # no\"}\n"]) {
    const script = readScript(text);
    const lines = paint(script, { from: 0, to: text.length });
    const again = lines.map(({ indent, pieces }) => " ".repeat(indent) + pieces.map((piece) => piece.text).join("")).join("\n");
    assert.equal(again, text.replace(/\r/g, "").replace(/\t/g, "    "));
    assert.equal(lines[0].number, 1);
  }
});

test("the value with the cursor is marked, with what will stand there", () => {
  const { script, step } = first("math.add $a 1 into $b\n");
  assert.deepEqual(told(paint(script, step.text, { span: spanOf(step, "arg:1")!, text: "10" })), ["1|0|math·.·add· ·name:$a· ·[value:10]· ·word:into· ·name:$b"]);
  assert.deepEqual(told(paint(script, step.text, { span: spanOf(step, "result")!, text: "$sum" })), ["1|0|math·.·add· ·name:$a· ·value:1· ·word:into· ·[name:$sum]"]);
});

test("a mark goes around a whole formula, and into a condition", () => {
  const { script, step } = first('if $a > 1 and $b == "x"\n  log 1\nendif\n');
  const right = spanOf(step, "0:cond", [1, 1])!;
  assert.equal(script.text.slice(right.from, right.to), '"x"');
  assert.equal(script.text.slice(spanOf(step, "0:cond")!.from, spanOf(step, "0:cond")!.to), '$a > 1 and $b == "x"');
  assert.ok(told(paint(script, ownLines(step), { span: spanOf(step, "0:cond", [0])!, text: "$a > 1" }))[0].includes("[name:$a]·[ ]·[>]·[ ]·[value:1]"));
});

test("every name a step makes is found", () => {
  const { script } = first("for $one in $all key $i\n  log $one\nendfor\nset $x as 1 \"no\"\ndo\n  log 1\ncatch $e\n  log $e\nenddo\ntogether\n  do into $t\n    log 1\n  enddo\nendtogether\n");
  const [loop, set, group, together] = stepsOf(script.parts[0].list);
  const at = (step: typeof loop, key: string) => {
    const span = spanOf(step, key);
    return span && script.text.slice(span.from, span.to);
  };
  assert.deepEqual([at(loop, "name"), at(loop, "key"), at(loop, "list")], ["$one", "$i", "$all"]);
  assert.deepEqual([at(set, "name"), at(set, "value"), at(set, "fallback")], ["$x", "1", '"no"']);
  assert.deepEqual([at(group, "error"), at(together, "0:result"), at(together, "arg:4")], ["$e", "$t", null]);
});

test("of a block only the head is shown, and the lines around it can be", () => {
  const { script, step } = first("log 0\nif $a\n  log 1\n  log 2\nendif\nlog 3\n");
  assert.deepEqual(paint(script, ownLines(step)).map((line) => line.number), [1]);
  const block = stepsOf(script.parts[0].list)[1];
  assert.deepEqual(paint(script, ownLines(block)).map((line) => line.number), [2]);
  assert.deepEqual(paint(script, around(script, ownLines(block), 2)).map((line) => line.number), [1, 2, 3, 4]);
  assert.deepEqual(paint(script, around(script, stepsOf(script.parts[0].list)[2].text, 2)).map((line) => line.number), [4, 5, 6]);
});

test("a marked value of several pieces is one group", () => {
  const { script, step } = first("set $a as [1, 2] $b\n");
  const [line] = paint(script, step.text, { span: spanOf(step, "value")!, text: "[1, 2]" });
  assert.deepEqual(groups(line.pieces).map((group) => [group[0].marked, group.map((piece) => piece.text).join("")]), [[false, "set $a as "], [true, "[1, 2]"], [false, " $b"]]);
});

test("what an edit will write is marked from its first letter to its last", () => {
  const { script, step } = first("log 1 # why\nlog 2\n");
  const mark = markFrom(script, step.text, [{ span: { from: 5, to: 5 }, text: " 2" }]);
  assert.deepEqual(mark, { span: { from: 5, to: 5 }, text: " 2" });
  assert.deepEqual(markFrom(script, step.text, [{ span: { from: 4, to: 5 }, text: "7" }, { span: { from: 0, to: 3 }, text: "say" }]), { span: { from: 0, to: 5 }, text: "say 7" });
  assert.equal(markFrom(script, step.text, [{ span: { from: 16, to: 17 }, text: "3" }]), null, "a change elsewhere is not marked here");
});
