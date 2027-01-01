import assert from "node:assert/strict";
import { test } from "node:test";
import { idOf, lines, read, take, undone, whyOf } from "./edit-testing.ts";
import { asName, asText, guess, mistakeIn, whyNot } from "./edit-text.ts";
import { addValue, moveValue, plainLines, removeValue, setCondition, setName, setNamed, setResult, setValue, setWayName } from "./edit-values.ts";
import { readValue } from "./expr.ts";
import { findStep, readScript, stepsOf } from "./read.ts";
import { stopsOf } from "./runner.ts";
import type { Edit, Script } from "./types.ts";

/** What an edit of the first step makes of these lines. */
const first = (text: string, edit: (script: Script, id: string) => Edit): string => {
  const script = readScript(text);
  const [step] = stepsOf(script.parts[0].list);
  const after = take(script, edit(script, step.id));
  assert.ok(findStep(after, step.id), "it is not the same step any more");
  if (stopsOf(text).length === 0) assert.deepEqual(stopsOf(after.text), [], after.text);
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
  // An amount, a telephone number and a long number are texts: as numbers or names they would lose letters.
  for (const typed of ["$100", "$5.00", "01012345678", "12345678901234567890", "1e5", "{default: 1}", "0.1000000000000000055"]) assert.deepEqual(kinds(typed)[0], `text ${asText(typed)}`, typed);
  assert.deepEqual([kinds("$100").length, kinds("007"), kinds("1e5"), kinds("0"), kinds("1.50")], [2, ['text "007"', "number 007"], ['text "1e5"'], ["number 0", 'text "0"'], ["number 1.50", 'text "1.50"']]);
  for (const typed of ["{a: 1", 'half "open', "a # b", "§"]) assert.deepEqual(kinds(typed), [`text ${asText(typed)}`]);
});

test("where a value goes wrong is known, so that it can be marked there", () => {
  const all: [string, string | null][] = [
    ["$order.total * (1 + $taxRate", "("], ["  [1, (2", "["], ["1]", "]"], ["$a +", "+"], ["* 2", "*"], ["$a > < 2", "> <"], ['$a + "abc', '"'], ["a § b", "§"], ["$a and if", "if"],
    // About all of it, or about nothing that could be marked.
    ["$a $b", null], ["", null], ["(1 +\n2", null],
  ];
  for (const [typed, letters] of all) {
    const mistake = mistakeIn(typed)!;
    assert.equal(mistake.at && typed.slice(mistake.at.from, mistake.at.to), letters, typed);
    assert.equal(mistake.why, whyNot(typed));
  }
  assert.equal(mistakeIn("1 + $a"), null);
});

test("why something is no value is said in one sentence", () => {
  assert.equal(whyNot('{a: $x, b: [1, "c"]}'), null);
  assert.match(whyNot("")!, /missing/);
  assert.match(whyNot("{a: 1")!, /The bracket before "a" is not closed/);
  assert.match(whyNot("1]")!, /Nothing opens/);
  assert.match(whyNot('"abc')!, /The text is never closed/);
  assert.match(whyNot("$a +")!, /missing behind "\+"/);
  assert.match(whyNot("* 2")!, /missing before "\*"/);
  assert.match(whyNot("$a > < 2")!, /missing between ">" and "<"/);
  assert.match(whyNot("a # b")!, /begins a comment/);
  assert.match(whyNot("$a $b")!, /not one value/);
  assert.match(whyNot("if")!, /word of the language/);
  assert.match(whyNot("1e5")!, /"1e5"/);
  assert.match(whyNot("{default: 1}")!, /needs quotes/);
  assert.match(whyNot("[1, # one\n 2]")!, /comment/i);
  assert.equal(whyNot("(1 +\n 2)"), null, "the lines are joined when it is written");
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
  assert.equal(set('ask "Which?" into $x\n', "like", '{"a": 1}'), 'ask "Which?" like {"a": 1} into $x\n');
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
  assert.match(refused("set $x as {a: 1}\n", "value", "{a: 1, b:"), /not closed/);
  assert.match(refused("math.add 1 2\n", "arg:0", ""), /missing/);
  assert.match(refused("math.add 1 2\n", "arg:0", "1 2"), /not one value/);
  assert.match(refused("log 1\n", "arg:0", "2 # c"), /comment/);
  assert.match(refused('ask "Which?"\n', "question", "$x"), /only a text/);
  assert.match(refused('ask "Which?" like ["a"]\n', "like", "$x"), /list/);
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

/* ---------------------------------------------- what the runner can not read */

test("a list where another value stood: the word \"as\" comes before it, or it would be a place in the name", () => {
  for (const list of ["[1, 2]", "[]", '["a"]', "[$a]"]) assert.equal(set("set $r 1 # c\n", "value", list), `set $r as ${list} # c\n`);
  assert.equal(set('default $tags "a"\n', "value", "[]"), "default $tags as []\n");
  assert.equal(set("set $o.a 1\n", "value", "[1]"), "set $o.a as [1]\n");
  assert.equal(set("set $r 1 2\n", "value", "[1]"), "set $r as [1] 2\n");
  assert.equal(set("set $r as 1\n", "value", "[1]"), "set $r as [1]\n");
  assert.equal(set("$r = 1\n", "value", "[1]"), "$r = [1]\n");
  assert.equal(set("var $r\n", "value", "[1]"), "var $r [1]\n");
});

test("a step without brackets gets some where something stands behind it", () => {
  const loop = (head: string) => `${head}\n  log 1\nend${head.split(" ")[0]}\n`;
  assert.equal(set("if $a then\n  log 1\nendif\n", "cond", "math.max 1 2"), "if (math.max 1 2) then\n  log 1\nendif\n");
  assert.equal(set("if $a then log(1)\n", "cond", "get"), "if (get) then log(1)\n");
  assert.equal(set(loop("while $a"), "cond", "f 1"), loop("while f 1"));
  assert.equal(set(loop("while $a # c"), "cond", "f 1"), loop("while (f 1) # c"));
  assert.equal(set(loop("for $x in $l key $i"), "list", "f 1"), loop("for $x in (f 1) key $i"));
  assert.equal(set(loop("for $i from 1 to 9 by 2"), "from", "f 1"), loop("for $i from (f 1) to 9 by 2"));
  assert.equal(set(loop("for $i from 1 to 9 by 2"), "to", "f 1"), loop("for $i from 1 to (f 1) by 2"));
  assert.equal(set("repeat 3 with\n  log 1\nendwith\n", "times", "f 1"), "repeat (f 1) with\n  log 1\nendwith\n");
  assert.equal(set("$x = 5 # c\n", "value", "f 1"), "$x = (f 1) # c\n");
  assert.equal(set("return 5 # c\n", "value", "f 1"), "return (f 1) # c\n");
  const script = read("if $a > 9 then $r = 1 else $r = 2");
  assert.equal(take(script, setValue(script, idOf(script, "$r = 1"), "value", "math.add 1 2")).text, lines("if $a > 9 then $r = (math.add 1 2) else $r = 2"));
  // A gap in the same line does not hide the fault.
  assert.equal(set("for $i from to 9\n  log 1\nendfor\n", "to", "f 1"), "for $i from to f 1\n  log 1\nendfor\n");
  assert.equal(set("for $i from to 9 by 2\n  log 1\nendfor\n", "to", "f 1"), "for $i from to (f 1) by 2\n  log 1\nendfor\n");
});

test("a value over several lines: round brackets are written on one, lists and texts stay", () => {
  assert.equal(set("$x = 1\n", "value", "(1 +\n  2)"), "$x = (1 + 2)\n");
  assert.equal(set("$x = 1\n", "value", "math.max(1,\n  2)"), "$x = math.max(1, 2)\n");
  assert.equal(set("if $a then\n  log 1\nendif\n", "cond", "($a and\r\n  $b)"), "if ($a and $b) then\n  log 1\nendif\n");
  for (const value of ["[\n  1,\n  2\n]", "{\n  a: 1,\n  b: 2\n}", '"one\ntwo"', '("a\n  b")']) assert.equal(set("$x = 1\n", "value", value), `$x = ${value}\n`);
  assert.equal(set("$x = 1\n", "value", "[1\n  + 2, (3\n)]"), "$x = [1 + 2, (3)]\n");
});

test("the settings of think take only what the language takes there", () => {
  const think = (head: string) => `${head}\n  Say hi\nendthink\n`;
  assert.equal(set(think("think"), "memory", '"orders"'), think('think memory "orders"'));
  assert.equal(set(think("think into $x"), "as", "json"), think("think as json into $x"));
  assert.equal(set(think("think"), "observe", "$orders"), think("think observe $orders"));
  assert.match(refused(think("think"), "memory", "$x"), /only a text/);
  assert.match(refused(think("think"), "fallback", "gpt"), /only a text/);
  assert.match(refused(think('think memory "a"'), "memory", "5"), /only a text/);
  refused(think("think"), "as", "{a: 1}");
  refused(think("think"), "as", '"json"');
  refused(think("think"), "observe", '"x"');
  refused(think("think"), "observe", "$x.y + 1");
  refused(think("think"), "model", "1 + 2");
  for (const key of ["guard", "tools"]) refused(think("think"), key, '"a"');
  assert.match(refused('ask "Which?"\n', "as", "xml"), /json, number/);
  assert.match(refused('remember "k"\n  Hello\nendremember\n', "text", "Hello!"), /"!"/);
  assert.match(refused('remember "k"\n  Hello\nendremember\n', "text", "We think so"), /"think"/);
  assert.match(refused('remember "k"\n  Hello\nendremember\n', "text", "It's fine"), /Put the whole line in quotes/);
  assert.equal(set('remember "k"\n  Hello\nendremember\n', "text", "Hello you"), 'remember "k"\n  Hello you\nendremember\n');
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

test("the names a way makes for its steps", () => {
  const name = (text: string, index: number, value: string | null, way = 0) => first(text, (script, id) => setWayName(script, id, way, index, value));
  const why = (text: string, index: number, value: string | null, way = 0) => {
    const script = readScript(text);
    return whyOf(setWayName(script, stepsOf(script.parts[0].list)[0].id, way, index, value));
  };
  const loop = (head: string) => `${head}\n  log $i\nendwith\n`;
  assert.equal(name(loop("repeat 3 with $i # c"), 0, "round"), loop("repeat 3 with $round # c"));
  assert.equal(name(loop("repeat 3 with # c"), 0, "i"), loop("repeat 3 with $i # c"));
  assert.equal(name(loop("repeat 3 with into $r"), 0, "i"), loop("repeat 3 with $i into $r"));
  assert.equal(name(loop("repeat 3 with $i into $r"), 1, "last"), loop("repeat 3 with $i $last into $r"));
  assert.equal(name(loop("repeat 3 with $i $last into $r"), 1, null), loop("repeat 3 with $i into $r"));
  assert.equal(name(loop("repeat 3 with $i"), 0, null), loop("repeat 3 with"));
  assert.equal(name(loop("array.map $l into $m with $x $i"), 1, "$n"), loop("array.map $l into $m with $x $n"));
  assert.match(why(loop("repeat 3 with $i $last"), 0, null), /second/);
  assert.match(why(loop("repeat 3 with $i $last"), 0, "last"), /other name/);
  why(loop("repeat 3 with $i"), 2, "x");
  why(loop("repeat 3 with $i"), 0, "a b");
  why(loop("repeat 3 with $i"), 0, "$a.b");
  assert.equal(name("do $a into $x\n  log $a\nenddo\n", 0, "b"), "do $b into $x\n  log $a\nenddo\n");
  assert.equal(name("do $a $b\n  log $a\nenddo\n", 0, null), "do $b\n  log $a\nenddo\n");
  assert.equal(name("do $a\n  log $a\nenddo\n", 1, "b"), "do $a $b\n  log $a\nenddo\n");
  // With names a group sees only these and gives nothing back, without any it shares everything: another meaning for all steps in it.
  assert.match(why("do\n  log 1\nenddo\n", 0, "a"), /shares/);
  assert.match(why("do $a\n  log 1\nenddo\n", 0, null), /shares/);
  assert.equal(name("together\n  do $a into $x\n    log $a\n  enddo\nendtogether\n", 0, "b"), "together\n  do $b into $x\n    log $a\n  enddo\nendtogether\n");
  assert.equal(name("do\n  log 1\ncatch $e\n  log 2\nenddo\n", 0, "why", 1), "do\n  log 1\ncatch $why\n  log 2\nenddo\n");
  why("if $a then\n  log 1\nendif\n", 0, "x");
  why("for $x in $l\n  log 1\nendfor\n", 0, "y");
});

test("a new name tells which steps still read the old one", () => {
  const left = (edit: Edit) => (edit.ok ? edit.left : undefined);
  const script = read("math.add 1 2 into $sum", "log $sum", "if $sum > 1 then", '  log `it is $sum` "$sum"', "endif", "for $x in [1]", "  log $x", "endfor", "set $n as 1");
  const [log, inside, item] = ["log $sum", "log `", "log $x"].map((start) => idOf(script, start));
  assert.deepEqual(left(setResult(script, idOf(script, "math"), "total")), { name: "$sum", steps: [log, idOf(script, "if"), inside] });
  assert.deepEqual(left(setResult(script, idOf(script, "math"), null))?.steps.length, 3);
  assert.deepEqual(left(setName(script, idOf(script, "for"), "y")), { name: "$x", steps: [item] });
  assert.equal(left(setName(script, idOf(script, "set"), "m")), undefined, "nobody reads it");
  assert.equal(left(setResult(script, idOf(script, "log $sum"), "z")), undefined, "there was no name");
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

test("a result goes into a place that has to be worked out only from the left side", () => {
  const result = (text: string, name: string | null) => first(text, (script, id) => setResult(script, id, name));
  for (const place of ["$l[$i]", "$o[$k]", "$l[5]"]) {
    assert.equal(result("math.add 3 4 # c\n", place), `${place} = math.add(3, 4) # c\n`);
    assert.equal(result("math.add(3, 4) into $x # c\n", place), `${place} = math.add(3, 4) # c\n`);
  }
  assert.equal(result("math.add 3 4\n", "$l[$i]"), "$l[$i] = math.add 3 4\n");
  assert.equal(result("$l[$i] = math.add 3 4\n", null), "math.add 3 4\n");
  assert.equal(result("math.add 3 4\n", '$o["name"]'), "math.add 3 4 into $o.name\n");
  assert.equal(result("math.add 3 4\n", '$o["First name"]'), 'math.add 3 4 into $o["First name"]\n');
  assert.equal(result("log hello\n", "x"), "$x = log hello\n", "a word that calls something would take in \"into\"");
  const script = read("do", "  log 1", "enddo", 'http.get url="a"', 'ask "Which?"');
  assert.match(whyOf(setResult(script, idOf(script, "do"), "$l[$i]")), /\$l\[\$i\]/);
  whyOf(setResult(script, idOf(script, "http"), "$l[$i]"));
  whyOf(setResult(script, idOf(script, "ask"), "$a.b"));
});

test("the result of a repeat, and of a call that hands its values to steps", () => {
  const result = (text: string, name: string | null, way?: number) => first(text, (script, id) => setResult(script, id, name, way));
  const loop = (head: string) => `${head}\n  log 1\nendwith\n`;
  assert.equal(result(loop("repeat 3 with $i # c"), "r"), loop("repeat 3 with $i into $r # c"));
  assert.equal(result(loop("repeat 3 with"), "r"), loop("repeat 3 with into $r"));
  assert.equal(result(loop("repeat 2 with $v into $out"), null), loop("repeat 2 with $v"));
  assert.equal(result(loop("repeat 2 with $v into $out"), "z"), loop("repeat 2 with $v into $z"));
  assert.equal(result(loop("repeat 2 into $out with $v"), "z"), loop("repeat 2 into $z with $v"));
  assert.equal(result(loop("repeat 2 into $out with $v"), null), loop("repeat 2 with $v"));
  assert.equal(result(loop("array.map $l with $x into $out"), "z"), loop("array.map $l with $x into $z"));
  assert.equal(result(loop("array.map $l with $x into $out"), null), loop("array.map $l with $x"));
  assert.equal(result(loop("array.map $l with $x"), "z"), loop("array.map $l into $z with $x"));
  assert.equal(result(loop("array.map $l into $a with $x into $b"), null, 0), loop("array.map $l into $a with $x"));
  assert.equal(result(loop("array.map $l into $a with $x into $b"), "c"), loop("array.map $l into $c with $x into $b"));
});

test("what a person chooses with an approval comes and goes with its name", () => {
  const result = (text: string, name: string | null) => first(text, (script, id) => setResult(script, id, name));
  assert.equal(result('approve "Save?" choose "docs" into $d\n', "where"), 'approve "Save?" choose "docs" into $where\n');
  assert.equal(set('approve "Save?"\n', "choose", '"docs"'), 'approve "Save?" choose "docs" into $docs\n');
  assert.equal(set('approve "Save $docs?" "$text"\n', "choose", '"acme.shop.order"'), 'approve "Save $docs?" "$text" choose "acme.shop.order" into $order\n');
  assert.equal(set('approve "Save $docs?" "$text"\n', "choose", '"docs"'), 'approve "Save $docs?" "$text" choose "docs" into $docs\n');
  assert.equal(set('approve "Save?"\n$docs = 1\n', "choose", '"docs"'), 'approve "Save?" choose "docs" into $docs2\n$docs = 1\n');
  assert.equal(set('approve "Save?" choose "docs" into $d\n', "choose", '"wordpress"'), 'approve "Save?" choose "wordpress" into $d\n');
  assert.equal(set('approve "Save?" choose "docs" into $d\n', "detail", '"more"'), 'approve "Save?" "more" choose "docs" into $d\n');
  assert.equal(first('approve "Save?" "a" choose "docs" into $d\n', (script, id) => removeValue(script, id, "choose")), 'approve "Save?" "a"\n');
  // The name and the choice do not stand alone.
  for (const [text, name] of [['approve "Save?"\n', "ok"], ['approve "Save?" choose "docs" into $d\n', null]] as const) {
    const script = readScript(text);
    const item = script.parts[0].list.items[0];
    assert.equal(setResult(script, item.id, name).ok, false);
  }
  for (const text of ['approve "Save?" choose "docs"', 'approve "Save?" into $d', 'approve "Save?" choose $a into $d', 'approve "Save?" choose "docs" into $d "more"']) {
    const item = readScript(text).parts[0].list.items[0];
    assert.equal(item.type === "step" && item.kind, "code", text);
  }
});

test("ask: who answers, in which form, and an example are put in, changed and taken away with their words", () => {
  const all = 'ask "Ok?" from "Kai" as json like {"a": 1} into $x\n';
  assert.equal(set('ask "Ok?" as json into $x\n', "agent", '"Kai"'), 'ask "Ok?" from "Kai" as json into $x\n');
  assert.equal(set('ask "Ok?" from "Mina"\n', "agent", '"Kai"'), 'ask "Ok?" from "Kai"\n');
  assert.equal(set('ask "Ok?" from "Kai" into $x\n', "as", "json"), 'ask "Ok?" from "Kai" as json into $x\n');
  assert.equal(set('ask "Ok?" from "Kai" as json into $x\n', "like", '{"a": 1}'), all);
  assert.equal(set(all, "as", "number"), 'ask "Ok?" from "Kai" as number like {"a": 1} into $x\n');
  const without = (key: string) => first(all, (script, id) => removeValue(script, id, key));
  assert.deepEqual(["agent", "as", "like"].map(without), ['ask "Ok?" as json like {"a": 1} into $x\n', 'ask "Ok?" from "Kai" like {"a": 1} into $x\n', 'ask "Ok?" from "Kai" as json into $x\n']);
  assert.equal(set('ask "Ok?"\n', "question", '"One\\nTwo $mail"'), 'ask "One\\nTwo $mail"\n');
});
