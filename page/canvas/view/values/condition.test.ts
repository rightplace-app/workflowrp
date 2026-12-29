import assert from "node:assert/strict";
import { test } from "node:test";
import { whyNot } from "../../model/edit.ts";
import { groupsOf, joinAs, moreGroup, moreTest, moveTo, OPS, rightOf, setOp, testsOf, treeOf, without } from "./condition.ts";
import type { Group, Op, Test } from "./condition.ts";
import { partAt, textAt } from "./pieces.ts";

/** The rows in one line: what a person reads. */
function said(text: string, node: Test | Group | null = treeOf(text)): string {
  if (!node) return "?";
  if (node.kind === "group") return `${node.join}(${node.members.map((one) => said(text, one)).join(" | ")})`;
  const side = (path: readonly number[]) => textAt(text, partAt(text, path)!);
  return node.op === null ? `<${side(node.path)}>` : `${side(node.left.path)} ${OPS[node.op].words}${node.right ? ` ${side(node.right.path)}` : ""}`;
}

test("a condition is one row for each test, and a group for what stands in brackets", () => {
  const all: [string, string][] = [
    ["$a > 1", "$a is more than 1"],
    ["$a", "$a counts as yes"],
    ["not $a", "$a does not count as yes"],
    ["$a != null", "$a has a value"],
    ["$a == null", "$a is nothing"],
    ["$a and $b and $c", "and($a counts as yes | $b counts as yes | $c counts as yes)"],
    ["($a > 1 and $b > 2) or $c == 3", "or(and($a is more than 1 | $b is more than 2) | $c is 3)"],
    ["(($a > 1))", "$a is more than 1"],
    ['string.contains($a, "x")', '$a contains the text "x"'],
    ['not string.contains($a, "x")', '$a does not contain the text "x"'],
    ["$a + 1 > $b * 2", "$a + 1 is more than $b * 2"],
    ["not ($a > 1)", "<not ($a > 1)>"],
    ["not ($a and $b)", "<not ($a and $b)>"],
  ];
  for (const [text, rows] of all) assert.equal(said(text), rows, text);
  assert.equal(treeOf("$a >"), null);
  assert.equal(treeOf(""), null);
});

const CONDITIONS = ["$a", "$a > 1", "$a and $b", "$a > 1 && $b", "($a > 1 and $b > 2) or $c == 3", "$x or ($a and ($b or $c))", "($a or $b)", 'string.contains($a, "x") and not $b', "not ($a and $b) or $c", "$a + 1 > 2 and $b"];

test("every change of every row gives a condition that can be read, with all other rows as they were", () => {
  for (const text of CONDITIONS) {
    const tree = treeOf(text)!;
    const tests = testsOf(tree);
    tests.forEach((one, index) => {
      for (const op of Object.keys(OPS) as Op[]) {
        const next = setOp(text, one, op);
        assert.ok(next !== null && whyNot(next) === null, `${text}: ${op} gives ${next}`);
        const after = testsOf(treeOf(next)!);
        assert.equal(after.length, tests.length, `${text}: ${op} gives ${next}`);
        after.forEach((other, at) => at !== index && assert.equal(said(next, other), said(text, tests[at]), next));
        // A whole condition can not be told from the first value of a test: "not ($a > 1)" has no words.
        if (one.op !== null) assert.equal(after[index].op, op, `${text}: ${op} gives ${next}`);
      }
      const less = without(text, one);
      if (tests.length === 1) assert.equal(less, null);
      else assert.deepEqual(testsOf(treeOf(less!)!).map((other) => said(less!, other)), tests.filter((other) => other !== one).map((other) => said(text, other)), `${text} without ${index} gives ${less}`);
      tests.forEach((_, to) => {
        if (to === index) return;
        const moved = moveTo(text, index, to)!;
        const wanted = tests.map((other) => said(text, other));
        wanted.splice(to, 0, ...wanted.splice(index, 1));
        assert.deepEqual(testsOf(treeOf(moved)!).map((other) => said(moved, other)), wanted, `${text}: ${index} to ${to} gives ${moved}`);
      });
    });
  }
});

test("a new test or group says nothing new, and its place is where one goes on to type", () => {
  for (const text of CONDITIONS) {
    for (const group of [null, ...groupsOf(treeOf(text)!)]) {
      const count = testsOf(treeOf(text)!).length;
      // Without a group the condition is one test, and the new one is joined with "and".
      if (group === null && treeOf(text)!.kind === "group") continue;
      const more = moreTest(text, group)!;
      const word = (group?.join ?? "and") === "and" ? "true" : "false";
      assert.equal(textAt(more.text, partAt(more.text, more.path)!), word, more.text);
      assert.equal(testsOf(treeOf(more.text)!).length, count + 1, more.text);
      const set = moreGroup(text, group)!;
      assert.equal(textAt(set.text, partAt(set.text, set.path)!), word, set.text);
      assert.equal(testsOf(treeOf(set.text)!).length, count + 2, set.text);
    }
    for (const group of groupsOf(treeOf(text)!)) {
      const other = joinAs(text, group, group.join === "and" ? "or" : "and")!;
      assert.equal(whyNot(other), null);
      assert.deepEqual(testsOf(treeOf(other)!).map((one) => said(other, one)), testsOf(treeOf(text)!).map((one) => said(text, one)), other);
    }
  }
});

test("the second value of a test is found after its words were changed", () => {
  const next = setOp("$a and $b", testsOf(treeOf("$a and $b")!)[1], "more")!;
  assert.equal(next, "$a and $b > 0");
  assert.deepEqual(rightOf(next, [1]), [1, 1]);
  assert.equal(rightOf("$a and $b", [1]), null);
});
