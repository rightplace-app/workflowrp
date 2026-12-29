import assert from "node:assert/strict";
import { test } from "node:test";
import { whyNot } from "../../model/edit.ts";
import { closing, kindOf, turned } from "./kinds.ts";

test("the kind of a value is that of what stands in the script", () => {
  const all: [string, ReturnType<typeof kindOf>][] = [['"a"', "text"], ["14", "number"], ["-2.5", "number"], ["true", "flag"], ["null", "empty"], ["$a.b", "name"], ["[1]", "list"], ["{a: 1}", "object"], ["$a + 1", "formula"], ["($a)", "formula"], ["", null], ["$a +", "formula"]];
  for (const [text, kind] of all) assert.equal(kindOf(text), kind, text);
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
