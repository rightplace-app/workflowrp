import assert from "node:assert/strict";
import { test } from "node:test";
import { draw } from "../../layout/layout-testing.ts";
import type { Step } from "../../model/types.ts";
import { walk } from "../../model/read.ts";
import { areaOf, firstValue, placeBeside } from "./places.ts";
import { isSameBox } from "./same.ts";

const SCRIPT = "set $a as 1\nset $b as 2\nif $a > 1\n  log 1\nendif\nlog 2";
const page = draw(SCRIPT);
const steps: Step[] = [];
walk(page.part.list, (step) => void steps.push(step));
const [a, b, block, , last] = steps;
const beside = (id: string | null, above = false) => placeBeside(page, { script: page.ctx.script, unfinished: [] }, page.part, id, above);

test("above and below a step, also between the rows of one card", () => {
  const list = page.part.list.id;
  assert.deepEqual(beside(b.id, true), beside(a.id), "the place between two rows is one place");
  assert.deepEqual(beside(b.id), beside(block.id, true));
  assert.equal(beside(block.id)?.list, list, "below a block, not in it");
  assert.deepEqual(beside(last.id), beside(null), "without a step: at the end");
  assert.deepEqual(beside(page.part.id), beside(a.id, true), "below the first card");
});

test("Enter begins with the value, not with the name, and with what is still empty", () => {
  assert.equal(firstValue(page.boxOf(a.id), a.id)?.key, "value");
  assert.equal(firstValue(page.boxOf(last.id), last.id)?.key, "arg:0");
  assert.deepEqual(firstValue(page.boxOf(block.id), block.id), { step: block.id, key: "0:cond", path: [0] });
  assert.equal(firstValue(page.boxOf(page.part.id), page.part.id), null);
});

test("a row of a set card is where its step is", () => {
  const [first, second] = [areaOf(page, a.id)!, areaOf(page, b.id)!];
  assert.equal(second.y - first.y, 26);
  assert.equal(areaOf(page, "nothing"), null);
});

test("a box that says the same is the same, although every step was read again", () => {
  const again = draw(SCRIPT);
  assert.ok(page.boxes.every((box, index) => box !== again.boxes[index] && isSameBox(box, again.boxes[index])));
  const other = draw(SCRIPT.replace("log 2", "log 3"));
  assert.deepEqual(page.boxes.filter((box, index) => !isSameBox(box, other.boxes[index])).map((box) => box.id), [last.id]);
});
