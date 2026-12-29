import assert from "node:assert/strict";
import { test } from "node:test";
import { beginningOf, RESULT_MAX, resultOf } from "./result.ts";

/** What came out, when the program wrote it so. */
const of = (ok: string, type: string) => resultOf(`{"t":"done","run":"a-1","ok":${ok},"type":"${type}"}`, JSON.parse(ok), type);

test("numbers stay as the program wrote them", () => {
  assert.equal(of("9223372036854775807", "int").text, "9223372036854775807");
  assert.equal(of("2.0", "float").text, "2.0");
  assert.equal(of("1e300", "float").text, "1e300");
  assert.equal(of("[9223372036854775807,-2.0]", "list").text, "[9223372036854775807, -2.0]");
});

test("a text is shown as it is, a text in a list with its quotes", () => {
  assert.deepEqual(of('"a\\n\\"b\\" <b>"', "string"), { type: "string", text: 'a\n"b" <b>', isCut: false });
  assert.equal(of('["a","","\\"ok\\":1,\\"type\\":"]', "list").text, '["a", "", "\\"ok\\":1,\\"type\\":"]');
});

test("nothing, false and what is empty", () => {
  assert.deepEqual(of("null", "null"), { type: "null", text: "null", isCut: false });
  assert.deepEqual(of("null", "float"), { type: "float", text: "null", isCut: false });
  assert.equal(of("false", "bool").text, "false");
  assert.equal(of('""', "string").text, "");
  assert.equal(of("[]", "list").text, "[]");
  assert.equal(of('{"__robinpath_empty_object__":true}', "object").text, "{}");
  assert.equal(of('{"a":{"__robinpath_empty_object__":true},"b":[]}', "object").text, '{"a": {}, "b": []}');
});

test("a long list has a line for each value, and its short ones stay on one line", () => {
  const people = [{ name: "Ada", tags: ["x", "y"] }, { name: "Bob with a name that is long enough to need lines of its own", tags: [] }];
  assert.equal(of(JSON.stringify(people), "list").text, `[
  {"name": "Ada", "tags": ["x", "y"]},
  {
    "name": "Bob with a name that is long enough to need lines of its own",
    "tags": []
  }
]`);
  const deep = JSON.parse(of(JSON.stringify({ a: people, b: "[{,:" }), "object").text) as unknown;
  assert.deepEqual(deep, { a: people, b: "[{,:" });
});

test("only the beginning of something large", () => {
  const list = of(JSON.stringify(Array.from({ length: 300_000 }, (_, at) => at)), "list");
  assert.equal(list.isCut, true);
  assert.equal(list.text.length, RESULT_MAX);
  assert.ok(list.text.startsWith("[\n  0,\n  1,\n"));
  const text = of(JSON.stringify("x".repeat(RESULT_MAX + 1)), "string");
  assert.deepEqual([text.isCut, text.text.length], [true, RESULT_MAX]);
  assert.equal(of(JSON.stringify("x".repeat(RESULT_MAX)), "string").isCut, false);
  assert.ok(of(`${"[".repeat(3_000)}${"]".repeat(3_000)}`, "list").text.length <= RESULT_MAX);
});

test("an emoji is not cut in two", () => {
  assert.equal(beginningOf("a😀b", 2), "a");
  assert.equal(beginningOf("a😀b", 3), "a😀");
  assert.equal(beginningOf("a😀b", 4), "a😀b");
});
