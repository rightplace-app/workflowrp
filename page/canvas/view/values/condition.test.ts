import assert from "node:assert/strict";
import { test } from "node:test";
import { whyNot } from "../../model/edit.ts";
import { EMPTY_TEST } from "../../model/gap.ts";
import { groupsOf, joinAs, moreGroup, moreTest, moveTo, OPS, rightOf, setOp, stepTo, testsOf, treeOf, without } from "./condition.ts";
import type { Group, Op, Test } from "./condition.ts";
import { partAt, textAt } from "./pieces.ts";

/** The rows in one line: what a person reads. */
function said(text: string, node: Test | Group | null = treeOf(text)): string {
  if (!node) return "?";
  if (node.kind === "group") return `${node.not ? "not " : ""}${node.members.length > 1 ? node.join : ""}(${node.members.map((one) => said(text, one)).join(" | ")})`;
  const side = (path: readonly number[]) => textAt(text, partAt(text, path)!);
  return `${side(node.left.path)} ${OPS[node.op].words}${node.right ? ` ${side(node.right.path)}` : ""}`;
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
    ["not ($a > 1)", "not ($a is more than 1)"],
    ["not ($a and $b)", "not and($a counts as yes | $b counts as yes)"],
    ['$a > 0 && not ($a < 3 and $b != "y")', 'and($a is more than 0 | not and($a is less than 3 | $b is not "y"))'],
    ["not (($a or $b) and $c)", "not and(or($a counts as yes | $b counts as yes) | $c counts as yes)"],
    ['not string.startsWith($a, "x")', 'not ($a starts with "x")'],
    ["not file.exists($a)", "file.exists($a) does not count as yes"],
  ];
  for (const [text, rows] of all) assert.equal(said(text), rows, text);
  assert.equal(treeOf("$a >"), null);
  assert.equal(treeOf(""), null);
});

const CONDITIONS = ["$a", "$a > 1", "$a and $b", "$a > 1 && $b", "($a > 1 and $b > 2) or $c == 3", "$x or ($a and ($b or $c))", "($a or $b)", 'string.contains($a, "x") and not $b', "not ($a and $b) or $c", "$a + 1 > 2 and $b", "not ($a > 1)", "not ($a > 1 or $b)", 'not ($a > 1) and not string.startsWith($b, "x")', "not ($a and not ($b > 1 or $c)) and $c"];

/** With only one test left in `not ( … )`, "not" can go into the words of that test: `not ($a)` is "does not count as yes". */
const loose = (text: string, row: string): string => (text.includes("not (") ? row.replace("does not count", "counts").replace("does not contain", "contains") : row);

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
        after.forEach((other, at) => at !== index && assert.equal(loose(next, said(next, other)), loose(next, said(text, tests[at])), next));
        assert.equal(loose(next, OPS[after[index].op].words), loose(next, OPS[op].words), `${text}: ${op} gives ${next}`);
      }
      const less = without(text, one);
      if (tests.length === 1) assert.equal(less, null);
      else assert.deepEqual(testsOf(treeOf(less!)!).map((other) => loose(text, said(less!, other))), tests.filter((other) => other !== one).map((other) => loose(text, said(text, other))), `${text} without ${index} gives ${less}`);
      tests.forEach((_, to) => {
        if (to === index) return;
        const moved = moveTo(text, index, to)!;
        const wanted = tests.map((other) => loose(text, said(text, other)));
        wanted.splice(to, 0, ...wanted.splice(index, 1));
        assert.deepEqual(testsOf(treeOf(moved)!).map((other) => loose(text, said(moved, other))), wanted, `${text}: ${index} to ${to} gives ${moved}`);
      });
    });
  }
});

test("a new test or group says nothing new, and its place is where one goes on to type", () => {
  for (const text of CONDITIONS) {
    for (const group of [null, ...groupsOf(treeOf(text)!)]) {
      const count = testsOf(treeOf(text)!).length;
      // Beside everything, the new one is joined with "and". A group around everything has its own word.
      const tree = treeOf(text)!;
      if (group === null && tree.kind === "group" && !tree.not) continue;
      const more = moreTest(text, group)!;
      const word = (group?.join ?? "and") === "and" ? "true" : "false";
      assert.equal(textAt(more.text, partAt(more.text, more.path)!), word, more.text);
      assert.equal(testsOf(treeOf(more.text)!).length, count + 1, more.text);
      const set = moreGroup(text, group)!;
      assert.equal(textAt(set.text, partAt(set.text, set.path)!), word, set.text);
      assert.equal(testsOf(treeOf(set.text)!).length, count + 2, set.text);
    }
    for (const group of groupsOf(treeOf(text)!).filter((one) => one.members.length > 1)) {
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

/** Some presses of the arrow keys on the test with this number, always the same test. */
function pressed(text: string, index: number, ...by: (1 | -1)[]): string {
  for (const one of by) {
    const moved = stepTo(text, index, one);
    if (moved) ({ text, index } = moved);
  }
  return text;
}

test("A8: the arrow keys move a test in its own group, and past a group as a whole", () => {
  const text = "($count > 100 && $taxRate > 0.25) || $total > 5000";
  assert.equal(pressed(text, 2, -1), "$total > 5000 || ($count > 100 && $taxRate > 0.25)", "\"or\" stays \"or\"");
  assert.equal(pressed(text, 2, -1, 1), text, "down takes back up");
  assert.equal(stepTo(text, 2, -1)!.index, 0, "it passed two tests");
  assert.equal(pressed(text, 1, 1), text, "it does not leave its group");
  assert.equal(pressed(text, 0, 1), "($taxRate > 0.25 && $count > 100) || $total > 5000");
  assert.equal(stepTo("$a", 0, 1), null);
});

test("a test that is dragged goes into another group only between two of its tests", () => {
  const text = "$a or ($b and $c) or $d";
  assert.equal(moveTo(text, 0, 1), "($b and $a and $c) or $d");
  assert.equal(moveTo(text, 0, 2), "($b and $c) or $a or $d", "behind the last test of the group is beside the group");
  assert.equal(moveTo(text, 3, 1), "$a or $d or ($b and $c)");
  assert.equal(moveTo(text, 1, 2), "$a or ($c and $b) or $d", "at the edge of its own group it stays in it");
  assert.equal(moveTo(text, 1, 3), "$a or ($c) or $d or $b");
});

test("what is turned round stays turned round when it is changed, moved or gets one more test", () => {
  const one = "not ($a > 1)";
  const [group] = groupsOf(treeOf(one)!);
  assert.equal(moreTest(one, group)!.text, "not ($a > 1 and true)");
  assert.equal(moreTest(one, null)!.text, "not ($a > 1) and true");
  assert.equal(setOp(one, testsOf(treeOf(one)!)[0], "is"), "not ($a == 1)");
  assert.equal(joinAs("not ($a or $b)", groupsOf(treeOf("not ($a or $b)")!)[0], "and"), "not ($a and $b)");
  // The only test of its group takes the "not" along, with the keys and with the mouse.
  assert.equal(pressed("$x and not ($a > 1) and $b", 1, 1), "$x and $b and not ($a > 1)");
  assert.equal(moveTo("$x and not ($a > 1) and $b", 1, 0), "not ($a > 1) and $x and $b");
  assert.equal(moveTo("$x and not ($a > 1) and $b", 1, 2), "$x and $b and not ($a > 1)");
  assert.equal(without("$x and not ($a > 1)", testsOf(treeOf("$x and not ($a > 1)")!)[1]), "$x");
});

test("in a block that is not in the script yet a new test is empty, too, and one begins with its first value", () => {
  const more = moreTest(EMPTY_TEST, null, true)!;
  assert.equal(more.text, `${EMPTY_TEST} and ${EMPTY_TEST}`);
  assert.deepEqual(more.path, [1, 0]);
  const group = moreGroup(EMPTY_TEST, null, true)!;
  assert.equal(group.text, `${EMPTY_TEST} and (${EMPTY_TEST} or ${EMPTY_TEST})`);
  assert.deepEqual(partAt(group.text, group.path)?.type, "text");
});
