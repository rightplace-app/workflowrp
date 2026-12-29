import assert from "node:assert/strict";
import { test } from "node:test";
import { addEntry, addItem, freeKey, keyAt, moveRow, partAt, removeRow, renameKey, withBlanks } from "./pieces.ts";
import { whyNot } from "../../model/edit.ts";

test("a row is added like those before it", () => {
  assert.equal(addItem("[]", [], '""'), '[""]');
  assert.equal(addItem("[ ]", [], "1"), "[1]");
  assert.equal(addItem("[1, 2]", [], "3"), "[1, 2, 3]");
  assert.equal(addItem("[1,2]", [], "3"), "[1,2,3]");
  assert.equal(addItem("[\n  1,\n  2\n]", [], "3"), "[\n  1,\n  2,\n  3\n]");
  assert.equal(addItem("[\n  1\n]", [], "3"), "[\n  1,\n  3\n]");
  assert.equal(addEntry("{a: 1}", [], "name", '""'), '{a: 1, name: ""}');
  assert.equal(addEntry("{a: {b: 1}, c: 2}", [0], "d e", "0"), '{a: {b: 1, "d e": 0}, c: 2}');
  assert.equal(addItem("{a: 1}", [], "3"), null);
  assert.equal(addEntry("[1]", [], "a", "3"), null);
});

test("a row goes, and what is beside it stays", () => {
  assert.equal(removeRow("[1, 2, 3]", [], 0), "[2, 3]");
  assert.equal(removeRow("[1, 2, 3]", [], 1), "[1, 3]");
  assert.equal(removeRow("[1, 2, 3]", [], 2), "[1, 2]");
  assert.equal(removeRow("[1]", [], 0), "[]");
  assert.equal(removeRow("[1,]", [], 0), "[]");
  assert.equal(removeRow("{a: 1, b: [1, 2]}", [1], 1), "{a: 1, b: [1]}");
  assert.equal(removeRow("{a: 1, b: 2}", [], 0), "{b: 2}");
  assert.equal(removeRow("[1]", [], 4), null);
});

test("no comment gets lost", () => {
  const list = "[\n  1, # one\n  2, # two\n  3 # three\n]";
  for (const [at, gone] of [[0, "1"], [1, "2"], [2, "3"]] as const) {
    const next = removeRow(list, [], at)!;
    for (const word of ["# one", "# two", "# three"]) assert.ok(next.includes(word), next);
    assert.equal(partAt(next, [])!.type, "list");
    assert.ok(!new RegExp(`^  ${gone}\\b`, "m").test(next), next);
  }
  assert.equal(moveRow(list, [], 2, 0), "[\n  3, # one\n  1, # two\n  2 # three\n]");
});

test("a row is moved, and the text stays readable", () => {
  assert.equal(moveRow("[1, 2, 3]", [], 0, 2), "[2, 3, 1]");
  assert.equal(moveRow("[1, 2, 3]", [], 2, 0), "[3, 1, 2]");
  assert.equal(moveRow('{a: [1, 2], b: "x"}', [0], 1, 0), '{a: [2, 1], b: "x"}');
  assert.equal(moveRow("[1]", [], 0, 1), null);
});

test("whatever an entry is called is read again as it was typed", () => {
  for (const key of ["total", "first name", "이름", "a", "5", "$x", 'say "hi"', "it's", "a\\b", "true", "null", "if", "a: b", " ", "x ", "[a]", "`x`", "a-b", "#1"]) {
    const next = renameKey("{a: 1, b: 2}", 1, key);
    if (key.trim() === "") {
      assert.notEqual(whyNot(next), null);
      continue;
    }
    assert.equal(keyAt(next, 1), key, next);
    assert.equal(whyNot(next), null, next);
    assert.equal(keyAt(next, 0), "a");
  }
  assert.equal(renameKey('{"a b": 1}', 0, "c"), "{c: 1}");
});

test("a new entry gets a name that is free", () => {
  assert.equal(freeKey(partAt("{}", [])!), "name");
  assert.equal(freeKey(partAt("{name: 1, name2: 2}", [])!), "name3");
});

test("blanks around the name of an entry are only in the field", () => {
  assert.equal(withBlanks("status2", "status2 "), "status2 ");
  assert.equal(withBlanks("status2", ""), "status2");
  assert.equal(withBlanks("other", "status2 "), "other", "another name stands there now");
  assert.equal(withBlanks("", " "), " ");
});
