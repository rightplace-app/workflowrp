import assert from "node:assert/strict";
import { test } from "node:test";
import { ctxOf } from "../../layout/layout-testing.ts";
import { walk } from "../../model/read.ts";
import { markOf, marksOf, NONE } from "./marks.ts";

const SCRIPT = `set $rate as 2
set $other as 5
math.add $rate 1 into $sum
log $sum $other
def tax $rate
  log $rate
enddef`;

const { script } = ctxOf(SCRIPT);
const ids: string[] = [];
for (const part of script.parts) walk(part.list, (step) => void ids.push(step.id));
const [rate, other, sum, log, inside] = ids;

test("who makes what the chosen step reads, and who reads what it makes", () => {
  const marks = marksOf(script, [sum], null);
  assert.deepEqual(marks(rate), { made: " $rate ", read: "" });
  assert.deepEqual(marks(log), { made: "", read: " $sum " });
  assert.deepEqual(marks(other), NONE);
  assert.deepEqual(marks(sum), NONE, "not the chosen step itself");
  assert.deepEqual(marks(inside), NONE, "the same name in a function is another one");
});

test("nothing is marked without a step, or with several", () => {
  assert.deepEqual(marksOf(script, [], null)(rate), NONE);
  assert.deepEqual(marksOf(script, [sum, log], null)(rate), NONE);
});

test("a name that is looked for is marked wherever it is made or read", () => {
  const marks = marksOf(script, [log], "$rate");
  assert.equal(marks(rate).made, " $rate ");
  assert.equal(marks(sum).read, " $rate ");
  assert.deepEqual(marks(other), NONE);
});

test("the mark stands on the value it is about, not on its neighbour", () => {
  const marked = { made: " $a ", read: " $b " };
  assert.equal(markOf({ t: "n", s: "$a", key: "name" }, marked), "made");
  assert.equal(markOf({ t: "n", s: "$a", key: "arg:0" }, marked), "", "it reads $a, it does not make it");
  assert.equal(markOf({ t: "n", s: "$b.total", key: "arg:0" }, marked), "read");
  assert.equal(markOf({ t: "v", s: "$b * 2", key: "value" }, marked), "read");
  assert.equal(markOf({ t: "n", s: "$bill", key: "arg:0" }, marked), "", "another name that begins the same");
  assert.equal(markOf({ t: "b", s: "$a" }, marked), "");
  assert.equal(markOf({ t: "n", s: "$a", key: "param:0" }, marked, true), "made", "what a function gets");
});
