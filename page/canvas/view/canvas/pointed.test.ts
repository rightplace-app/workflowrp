import assert from "node:assert/strict";
import { test } from "node:test";
import { ctxOf } from "../../layout/layout-testing.ts";
import { walk } from "../../model/read.ts";
import { marksOf } from "./marks.ts";
import { isSamePlace, marksWhile } from "./pointed.ts";
import type { Pointed } from "./pointed.ts";

const ctx = ctxOf(`set $rate as 2
@desc "Adds the shipping"
math.add $rate 1 into $sum
log $sum $rate
log $sum
set $lost as $nowhere
def tax $amount
  log $amount
enddef`);
const { script } = ctx;
const ids: string[] = [];
for (const part of script.parts) walk(part.list, (step) => void ids.push(step.id));
const [rate, sum, log, last, lost, inside] = ids;
const none = marksOf(script, [], null);
const over = (id: string, key?: string, path?: number[]): Pointed => ({ id, word: key === undefined ? null : { step: id, key, ...(path ? { path } : {}) } });
const tip = (pointed: Pointed): string | undefined => marksWhile(ctx, pointed, none)(pointed.id).tip;

test("pointing at a name that a step makes marks who reads it, and says so", () => {
  const marks = marksWhile(ctx, over(sum, "result"), none);
  assert.deepEqual([marks(sum).made, marks(log).read, marks(last).read, marks(rate).made], [" $sum ", " $sum ", " $sum ", ""]);
  assert.equal(marks(sum).tip, "Read by 2 steps: 3 and 4");
  assert.equal(tip(over(rate, "name")), "Read by 2 steps: 2 and 3");
  assert.equal(tip(over(lost, "name")), "No other step reads it");
});

test("pointing at a name that is read marks who makes it, and says so", () => {
  const marks = marksWhile(ctx, over(log, "arg:0"), none);
  assert.deepEqual([marks(sum).made, marks(log).read, marks(rate).made], [" $sum ", " $sum ", ""]);
  assert.equal(marks(log).tip, "Made by step 2");
  assert.equal(tip(over(lost, "value")), "No step before makes it");
  assert.equal(tip(over(inside, "arg:0")), "Given to this function");
});

test("the rest of a card tells what it has no room for", () => {
  assert.equal(tip(over(sum)), "Add 1 to $rate\nAdds the shipping\nmath.add");
  assert.equal(tip(over(sum, "arg:1")), "Add 1 to $rate\nAdds the shipping\nmath.add", "a number is no name");
  const chosen = marksOf(script, [sum], null);
  const marks = marksWhile(ctx, over(last), chosen);
  assert.deepEqual([marks(rate).made, marks(log).read], [chosen(rate).made, chosen(log).read], "what belongs to the chosen step stays marked");
});

test("with the pointer on nothing all is as before", () => {
  assert.equal(marksWhile(ctx, null, none), none);
});

test("a place is the same by its step, its key and its path", () => {
  assert.equal(isSamePlace(over(log, "arg:0"), over(log, "arg:0")), true);
  assert.equal(isSamePlace(over(log, "arg:0"), over(log, "arg:1")), false);
  assert.equal(isSamePlace(over(log, "arg:0", [1]), over(log, "arg:0")), false);
  assert.equal(isSamePlace(over(log), over(log, "arg:0")), false);
  assert.equal(isSamePlace(null, over(log)), false);
  assert.equal(isSamePlace(null, null), true);
});
