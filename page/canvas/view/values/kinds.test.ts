import assert from "node:assert/strict";
import { test } from "node:test";
import { whyNot } from "../../model/edit.ts";
import { closing, kindOf, kindOfTyped, markIn, turned } from "./kinds.ts";

test("the kind of a value is that of what stands in the script", () => {
  const all: [string, ReturnType<typeof kindOf>][] = [['"a"', "text"], ["14", "number"], ["-2.5", "number"], ["true", "flag"], ["null", "empty"], ["$a.b", "name"], ["[1]", "list"], ["{a: 1}", "object"], ["$a + 1", "formula"], ["($a)", "formula"], ["", null], ["$a +", "formula"]];
  for (const [text, kind] of all) assert.equal(kindOf(text), kind, text);
});

test("what could not be saved has the sign of what was meant, not that of the old value", () => {
  const needed = "A number is needed here, or a name that holds one.";
  for (const [typed, kind] of [["0.2.1", "number"], ["1,5", "number"], ["-", "number"], ["abc", "text"], ["2026-12-28", "text"], ["[1, 2]", "list"], ["$a.", "name"], ["", null]] as const) assert.equal(kindOfTyped(typed, needed), kind, typed);
  for (const [typed, kind] of [["$order.total * (1 + $taxRate", "formula"], ["$a+", "formula"], ["not (", "formula"], ["[1, 2", "list"], ["{a: 1", "object"], ['"abc', "text"]] as const) assert.equal(kindOfTyped(typed, whyNot(typed)!), kind, typed);
});

test("only the mistake one is told about is marked", () => {
  const typed = "$order.total * (1 + $taxRate";
  const at = markIn(typed, whyNot(typed)!)!;
  assert.equal(typed.slice(0, at.from) + "|" + typed.slice(at.from, at.to), "$order.total * |(");
  assert.equal(markIn(typed, "A number is needed here, or a name that holds one."), null);
  assert.equal(markIn(typed, ""), null);
});

test("another kind keeps what is there wherever it can", () => {
  assert.equal(turned("14", "14", "text").text, '"14"');
  assert.equal(turned('"14"', "14", "number").text, "14");
  assert.equal(turned('"abc"', "abc", "number").text, "0");
  assert.equal(turned('"no"', "no", "flag").text, "false");
  assert.equal(turned("$a", "$a", "list").text, "[$a]");
  assert.equal(turned("$a", "$a", "object").text, "{value: $a}");
  assert.equal(turned("", "", "list").text, "[]");
  assert.deepEqual(turned("$a", "$a", "formula"), { text: null, type: "$a" });
  assert.deepEqual(turned('"abc"', "abc", "formula"), { text: "0", type: null });
  for (const [text, typed] of [['"a\\"b"', 'a"b'], ["[1, 2]", "[1, 2]"], ["$a", "$a"], ["null", "null"], ["", ""]]) {
    for (const kind of ["text", "number", "flag", "list", "object"] as const) assert.equal(whyNot(turned(text, typed, kind).text!), null, `${text} as ${kind}`);
  }
});

test("a bracket that is missing at the end is found, and nothing else is", () => {
  assert.equal(closing("$order.total * (1 + $taxRate"), ")");
  assert.equal(closing("[1, {a: (2 + 3"), ")}]");
  assert.equal(closing('string.trim("a)'), '")');
  assert.equal(closing("$a * (1 +"), "");
  assert.equal(closing("$a * 2"), "");
  assert.equal(closing("$a * 2)"), "");
});

test("the kind a value has already changes nothing in how it is written", () => {
  for (const [text, typed, kind] of [["`a $b`", "a $b", "text"], ["'it'", "it", "text"], ["14", "14", "number"], ["true", "yes", "flag"], ["[1,  2]", "[1,  2]", "list"]] as const) {
    assert.equal(turned(text, typed, kind).text, text, text);
  }
  assert.equal(turned("14", "15", "number").text, "15", "what was typed goes along");
});
