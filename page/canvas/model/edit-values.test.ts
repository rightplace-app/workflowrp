import assert from "node:assert/strict";
import { test } from "node:test";
import { idOf, lines, read, take, undone, whyOf } from "./edit-testing.ts";
import { asName, asText, guess, whyNot } from "./edit-text.ts";
import { addValue, moveValue, plainLines, removeValue, setCondition, setName, setNamed, setResult, setValue } from "./edit-values.ts";
import { readValue } from "./expr.ts";
import { findStep, readScript, stepsOf } from "./read.ts";
import type { Edit, Script } from "./types.ts";

/** What an edit of the first step makes of these lines. */
const first = (text: string, edit: (script: Script, id: string) => Edit): string => {
  const script = readScript(text);
  const [step] = stepsOf(script.parts[0].list);
  const after = take(script, edit(script, step.id));
  assert.ok(findStep(after, step.id), "it is not the same step any more");
  return after.text;
};
const set = (text: string, key: string, value: string): string => first(text, (script, id) => setValue(script, id, key, value));
const refused = (text: string, key: string, value: string): string => {
  const script = readScript(text);
  return whyOf(setValue(script, stepsOf(script.parts[0].list)[0].id, key, value));
};

/* ------------------------------------------------------------- what is typed */

test("a text comes back out of its quotes as it was typed", () => {
  for (const text of ["", "plain", 'say "hi"', "it's", "a\\b", "\\n", "one\ntwo\tthree\r", "50 % # 1", "$x and `code`", "\\"]) {
    for (const quote of ['"', "'"] as const) {
      const expr = readValue(asText(text, quote));
      assert.ok(expr?.type === "text" && expr.value === text, `${JSON.stringify(text)} in ${quote}`);
    }
  }
  assert.equal(asText("$x and `code`", "`"), "`$x and \\`code\\``");
});

test("A11: what is typed is offered as what it can be, and is always a text as well", () => {
  const kinds = (typed: string) => guess(typed).map(({ kind, text }) => `${kind} ${text}`);
  assert.deepEqual(kinds("14"), ["number 14", 'text "14"']);
  assert.deepEqual(kinds("-0.5"), ["number -0.5", 'text "-0.5"']);
  assert.deepEqual(kinds("$x"), ["name $x", 'text "$x"']);
  assert.deepEqual(kinds("$order.total"), ["name $order.total", 'text "$order.total"']);
  assert.deepEqual(kinds("[1, 2]"), ["list [1, 2]", 'text "[1, 2]"']);
  assert.deepEqual(kinds("[draft]"), ['text "[draft]"']);
  assert.deepEqual(kinds('{a: $x, b: "c"}').map((one) => one.split(" ")[0]), ["object", "text"]);
  assert.deepEqual(kinds("true"), ["flag true", 'text "true"']);
  assert.deepEqual(kinds("yes"), ['text "yes"']);
  assert.deepEqual(kinds("Hello there"), ['text "Hello there"']);
  assert.deepEqual(kinds("2026-12-28"), ['text "2026-12-28"']);
  assert.deepEqual(kinds("$a + 1"), ["formula $a + 1", 'text "$a + 1"']);
  assert.deepEqual(kinds("10/2")[0], 'text "10/2"');
  assert.deepEqual(kinds('"as it is"')[0], 'text "as it is"');
  assert.deepEqual(kinds(""), ['text ""']);
  for (const typed of ["{a: 1", 'half "open', "a # b", "§"]) assert.deepEqual(kinds(typed), [`text ${asText(typed)}`]);
});

test("why something is no value is said in one sentence", () => {
  assert.equal(whyNot('{a: $x, b: [1, "c"]}'), null);
  assert.match(whyNot("")!, /missing/);
  assert.match(whyNot("{a: 1")!, /"\{" is never closed: "\}"/);
  assert.match(whyNot("1]")!, /Nothing opens/);
  assert.match(whyNot('"abc')!, /The text is never closed/);
  assert.match(whyNot("$a +")!, /missing behind "\+"/);
  assert.match(whyNot("* 2")!, /missing before "\*"/);
  assert.match(whyNot("$a > < 2")!, /missing between ">" and "<"/);
  assert.match(whyNot("a # b")!, /begins a comment/);
  assert.match(whyNot("$a $b")!, /not one value/);
  assert.match(whyNot("if")!, /word of the language/);
});

test("a name can be typed with and without its sign", () => {
  assert.deepEqual([asName("total"), asName(" $total "), asName("$1a"), asName("a b"), asName(""), asName("$a.b")], ["$total", "$total", null, null, null, null]);
  assert.equal(asName("$a.b", true), "$a.b");
});

/* -------------------------------------------------------------- one value */

test("A8: one of several values is changed, the others stay", () => {
  assert.equal(set("math.multiply 100 1.1 into $x # c\n", "arg:0", "200"), "math.multiply 200 1.1 into $x # c\n");
  assert.equal(set("math.multiply(100,  1.1)", "arg:1", "$rate"), "math.multiply(100,  $rate)");
  assert.equal(set('http.get url="a"  retry=2\n', "named:retry", "3"), 'http.get url="a"  retry=3\n');
  assert.equal(set("set $x as {a: 1,\n  b: 2} # c\n", "value", "[]"), "set $x as [] # c\n");
});

test("a calculation among other values gets brackets, and the call if it has to", () => {
  assert.equal(set("math.add $a 5\n", "arg:1", "$b + 1"), "math.add $a ($b + 1)\n");
  assert.equal(set("math.add $a 5\n", "arg:0", "$b + 1"), "math.add($b + 1, 5)\n");
  assert.equal(set("math.add $a 5\n", "arg:0", "$b * 2 + 1"), "math.add(($b * 2 + 1), 5)\n");
  assert.equal(set("math.add $a 5\n", "arg:1", "-$b"), "math.add $a (-$b)\n");
  assert.equal(set("math.add $a 5\n", "arg:1", "-3"), "math.add $a -3\n");
  assert.equal(set("math.add($a, 5)\n", "arg:0", "$b + 1"), "math.add($b + 1, 5)\n");
  assert.equal(set('emit "x" 1\n', "arg:0", "$a + 1"), 'emit "x" ($a + 1)\n');
  assert.equal(set('log "a" + $b\n', "arg:0", '"a" + $c'), 'log "a" + $c\n', "what stood there without brackets stays so");
});

test("a value that is not written yet gets the place the language wants", () => {
  assert.equal(set("$x = 5\n", "fallback", "0"), "set $x as 5 0\n");
  assert.equal(set("set $x as $y # c\n", "fallback", "0"), "set $x as $y 0 # c\n");
  assert.equal(set("var $x\n", "value", "1"), "var $x 1\n");
  assert.equal(set("for $i from 1 to 10 # c\n  log 1\nendfor\n", "by", "2"), "for $i from 1 to 10 by 2 # c\n  log 1\nendfor\n");
  assert.equal(set("return\n", "value", "$x"), "return $x\n");
  assert.equal(set('ask "Which?" into $x\n', "choices", '["a", "b"]'), 'ask "Which?" ["a", "b"] into $x\n');
  assert.equal(set('approve "Send?"\n', "detail", '"3 invoices"'), 'approve "Send?" "3 invoices"\n');
  assert.equal(set('import "prices"\n', "alias", "prices"), 'import "prices" as prices\n');
  assert.equal(set("while\n  log 1\nendwhile\n", "cond", "$a"), "while $a\n  log 1\nendwhile\n");
  assert.equal(set("if $a then\n  log 1\nelseif then\n  log 2\nendif\n", "1:cond", "$b"), "if $a then\n  log 1\nelseif $b then\n  log 2\nendif\n");
  assert.equal(set("log\n", "arg:0", "1"), "log 1\n");
  assert.equal(set("http.get\n", "named:url", '"a"'), 'http.get url="a"\n');
});

test("a value taken away takes its word and its sign along", () => {
  const drop = (text: string, key: string) => first(text, (script, id) => removeValue(script, id, key));
  assert.equal(drop("math.add 1 2 3\n", "arg:1"), "math.add 1 3\n");
  assert.equal(drop("math.add 1 2 3 # c\n", "arg:2"), "math.add 1 2 # c\n");
  assert.equal(drop("math.add(1, 2)\n", "arg:0"), "math.add(2)\n");
  assert.equal(drop("math.add(1, 2)\n", "arg:1"), "math.add(1)\n");
  assert.equal(drop("log(1) into $x\n", "arg:0"), "log() into $x\n");
  assert.equal(drop('http.get url="a" retry=2\n', "named:url"), "http.get retry=2\n");
  assert.equal(drop("set $x as $y 0\n", "fallback"), "set $x as $y\n");
  assert.equal(drop("for $i from 1 to 10 by 2\n  log 1\nendfor\n", "by"), "for $i from 1 to 10\n  log 1\nendfor\n");
  const script = read("set $x as 5");
  assert.match(whyOf(removeValue(script, idOf(script, "set"), "value")), /can not do without/);
});

test("a list of values: one more, another order", () => {
  const add = (text: string, at: number, value: string) => first(text, (script, id) => addValue(script, id, at, value));
  assert.equal(add("math.add 1 2 into $x\n", 2, "3"), "math.add 1 2 3 into $x\n");
  assert.equal(add("math.add 1 2\n", 0, "0"), "math.add 0 1 2\n");
  assert.equal(add("math.add(1, 2)\n", 1, "$b + 1"), "math.add(1, $b + 1, 2)\n");
  assert.equal(add("math.add(\n  1,\n  2\n)\n", 2, "3"), "math.add(\n  1,\n  2,\n  3\n)\n");
  assert.equal(add("math.add()\n", 0, "1"), "math.add(1)\n");
  assert.equal(add('emit "x"\n', 0, "$a"), 'emit "x" $a\n');
  const move = (text: string, from: number, to: number) => first(text, (script, id) => moveValue(script, id, from, to));
  assert.equal(move("math.add 1 2 3\n", 0, 2), "math.add 2 3 1\n");
  assert.equal(move("math.add(1,  $b + 1)\n", 1, 0), "math.add($b + 1,  1)\n");
  assert.equal(move("math.add 1 ($b + 1)\n", 1, 0), "math.add(($b + 1), 1)\n");
  const script = read("math.add 1 2");
  whyOf(addValue(script, idOf(script, "math"), 5, "1"));
  whyOf(moveValue(script, idOf(script, "math"), 0, 2));
});

test("values with a name are written, changed and taken away", () => {
  const named = (text: string, name: string, value: string | null) => first(text, (script, id) => setNamed(script, id, name, value));
  assert.equal(named('http.get "a" into $x\n', "retry", "2"), 'http.get "a" retry=2 into $x\n');
  assert.equal(named('http.get("a")\n', "retry", "$n + 1"), 'http.get("a", retry=($n + 1))\n');
  assert.equal(named("http.get retry=2\n", "retry", null), "http.get\n");
});

test("A11: a value that cannot be used is refused with its reason, and nothing is written", () => {
  assert.match(refused("set $x as {a: 1}\n", "value", "{a: 1, b:"), /never closed/);
  assert.match(refused("math.add 1 2\n", "arg:0", ""), /missing/);
  assert.match(refused("math.add 1 2\n", "arg:0", "1 2"), /not one value/);
  assert.match(refused("log 1\n", "arg:0", "2 # c"), /comment/);
  assert.match(refused('ask "Which?"\n', "question", "$x"), /only a text/);
  assert.match(refused('ask "Which?" ["a"]\n', "choices", "$x"), /list/);
  refused("math.add 1 2\n", "arg:7", "1");
  refused("log 1\n", "nothing", "1");
  refused('import "a"\n', "alias", "a b");
  // Typing never changes what kind of value it is: a text in quotes stays a text.
  assert.equal(set('set $x as "a"\n', "value", asText("[draft]")), 'set $x as "[draft]"\n');
});

test("a value that calls something makes the step a call, and it stays the same step", () => {
  assert.equal(set("set $x as 5\n", "value", "math.add 1 2"), "set $x as math.add 1 2\n");
  assert.equal(set("$x = 5\n", "value", "math.add(1, 2)"), "$x = math.add(1, 2)\n");
});

test("the lines for the model are plain text", () => {
  const script = read("if $a then", "  think", "    Say hi", "  endthink", "endif");
  const id = idOf(script, "think");
  const after = take(script, setValue(script, id, "text", "\nSay $name:\n\n  - hi\n# no comment\n"));
  assert.equal(after.text, lines("if $a then", "  think", "    Say $name:", "", "      - hi", "    # no comment", "  endthink", "endif"));
  assert.equal(plainLines(after, findStep(after, id)!), "Say $name:\n\n  - hi\n# no comment");
  assert.match(whyOf(setValue(script, id, "text", "a\nendthink\nb")), /end the text/);
  whyOf(setValue(script, id, "text", " \n"));
  assert.equal(set("think\nendthink\n", "text", "Say hi"), "think\n  Say hi\nendthink\n");
});

/* -------------------------------------------------------------- conditions */

test("a condition is changed on its own", () => {
  const script = read("if $a > 1 then # c", "  log 1", "elseif $b then", "  log 2", "else", "  log 3", "endif");
  const id = idOf(script, "if");
  const edit = setCondition(script, id, 1, "($a or $b) and $c");
  assert.equal(take(script, edit).text, script.text.replace("elseif $b", "elseif ($a or $b) and $c"));
  assert.equal(undone(script, edit), script.text);
  assert.equal(take(script, setValue(script, id, "0:cond", "$x")).text, script.text.replace("$a > 1", "$x"));
  assert.match(whyOf(setCondition(script, id, 0, "$a and")), /missing/);
  whyOf(setCondition(script, id, 0, "$a then log 1"));
  whyOf(setCondition(script, id, 2, "$a"));
  whyOf(setCondition(script, id, 7, "$a"));
  assert.equal(first("if $a then log 1 else log 2\n", (one, step) => setCondition(one, step, 0, "$b")), "if $b then log 1 else log 2\n");
});

/* ------------------------------------------------------------------- names */

test("the name a step makes", () => {
  const name = (text: string, value: string | null, which?: "name" | "item" | "key" | "error") => first(text, (script, id) => setName(script, id, value, which));
  assert.equal(name("set $a as 1\n", "total"), "set $total as 1\n");
  assert.equal(name("$a.b = 1\n", "$a.c"), "$a.c = 1\n");
  assert.equal(name("for $x in $l\n  log $x\nendfor\n", "order"), "for $order in $l\n  log $x\nendfor\n");
  assert.equal(name("for $x in $l # c\n  log $x\nendfor\n", "i", "key"), "for $x in $l key $i # c\n  log $x\nendfor\n");
  assert.equal(name("for $x in $l key $i\n  log $x\nendfor\n", null, "key"), "for $x in $l\n  log $x\nendfor\n");
  assert.equal(name("do\n  log 1\ncatch\n  log 2\nenddo\n", "e"), "do\n  log 1\ncatch $e\n  log 2\nenddo\n");
  assert.equal(name("do\n  log 1\ncatch $e\n  log 2\nenddo\n", "why"), "do\n  log 1\ncatch $why\n  log 2\nenddo\n");
  const script = read("set $a as 1", "for $x in $l key $i", "  log 1", "endfor", "return 1");
  whyOf(setName(script, idOf(script, "set"), "a b"));
  whyOf(setName(script, idOf(script, "set"), null));
  whyOf(setName(script, idOf(script, "for"), null));
  whyOf(setName(script, idOf(script, "for"), "$i"));
  whyOf(setName(script, idOf(script, "return"), "x"));
});

test("the name of a result, behind the step and in front of it", () => {
  const result = (text: string, name: string | null, way?: number) => first(text, (script, id) => setResult(script, id, name, way));
  assert.equal(result("math.add 1 2 # c\n", "sum"), "math.add 1 2 into $sum # c\n");
  assert.equal(result("math.add(1, 2)", "$sum"), "math.add(1, 2) into $sum");
  assert.equal(result("math.add 1 2 into $a # c\n", null), "math.add 1 2 # c\n");
  assert.equal(result("math.add 1 2 into $a\n", "b"), "math.add 1 2 into $b\n");
  assert.equal(result("$a = math.add(1, 2)\n", "b"), "$b = math.add(1, 2)\n");
  assert.equal(result("$a = math.add(1, 2)\n", null), "math.add(1, 2)\n");
  assert.equal(result("set $a as math.add 1 2\n", null), "math.add 1 2\n");
  assert.equal(result('ask "Which?"\n', "answer"), 'ask "Which?" into $answer\n');
  assert.equal(result("do # c\n  log 1\nenddo\n", "r"), "do into $r # c\n  log 1\nenddo\n");
  assert.equal(result("together\n  do\n    log 1\n  enddo\n  log 2\nendtogether\n", "r", 0), "together\n  do into $r\n    log 1\n  enddo\n  log 2\nendtogether\n");
  const script = read("if $a then", "  log 1", "endif", "log 2");
  whyOf(setResult(script, idOf(script, "if"), "x"));
  whyOf(setResult(script, idOf(script, "log 2"), "x y"));
});
