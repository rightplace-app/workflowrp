import assert from "node:assert/strict";
import { test } from "node:test";
import { draw } from "../../layout/layout-testing.ts";
import { plainMeasure } from "../../layout/layout.ts";
import type { Box } from "../../layout/types.ts";
import { fieldIn } from "./field-spot.ts";
import type { FieldSpot } from "./field-spot.ts";

const boxWith = (text: string, kind: Box["kind"], index = 0): Box => draw(text).boxes.filter((box) => box.kind === kind && !(box.kind === "card" && box.shape === "start"))[index];
const spot = (box: Box, key: string, text: string, path?: number[]): FieldSpot => {
  const step = box.kind === "set" ? box.rows[0].id : box.id;
  return fieldIn(box, { step, key, ...(path ? { path } : {}) }, text, plainMeasure) ?? assert.fail(`no field for ${key}`);
};

test("the field stands where the value stood, and grows with what is typed", () => {
  const card = boxWith("math.add 5 1 into $x", "card");
  assert.ok(card.kind === "card");
  const small = spot(card, "arg:1", "1");
  const long = spot(card, "arg:1", "1234567890123456");
  assert.equal(small.word.s, "1");
  assert.equal(small.shift, 0);
  assert.equal(small.w, 76);
  assert.equal(small.x, long.x);
  assert.ok(long.w > small.w);
});

test("it never leaves its card, however much is typed", () => {
  for (const script of ["math.add 5 1 into $x", 'log "one" "two" "three" "four" "five" "six"', "set $a as 1", "makeIt 1 2 3 4\ndef makeIt $a $b $c $d\n  log $a\nenddef"]) {
    const card = boxWith(script, "card");
    assert.ok(card.kind === "card");
    const words = [...card.lines.flatMap((line) => line.words), ...card.rows.map((row) => row.word)].filter((word) => word.key && (word.t === "v" || word.t === "n"));
    assert.ok(words.length > 0, script);
    for (const word of words) {
      const { x, w } = spot(card, word.key!, "x".repeat(200), word.path);
      assert.ok(x >= 40 - 1 && x + w <= card.w, `${script}: ${word.s} at ${x}, ${w} wide`);
    }
  }
});

test("in the head of a block it rather lies over the number of steps than over the words before it", () => {
  const frame = boxWith("for $i from 1 to 10 by 2\n  log $i\nendfor", "frame");
  assert.ok(frame.kind === "frame" && frame.count);
  const last = frame.lines[0].words.at(-1)!;
  const { x, w, shift, room } = spot(frame, last.key!, last.s, last.path);
  assert.equal(shift, 0);
  assert.ok(w >= 76 && room <= w);
  assert.ok(x + w <= frame.w - 36, "the arrow is free");
});

test("on the label of a way it goes on below the arrow and beyond the label", () => {
  // The second one fills its way, so there is only the room between two ways.
  for (const test of ["$count == 0", '$order.customer.address.city == "y"']) {
    const way = boxWith(`if $a > 1\n  log 1\nelseif ${test}\n  log 2\nelse\n  log 3\nendif`, "way", 1);
    assert.ok(way.kind === "way");
    const last = way.lines.at(-1)!.words.at(-1)!;
    const { shift } = spot(way, last.key!, "0", last.path);
    assert.ok(shift > -6, `${test}: it covers ${-shift} of the words before it`);
  }
});

test("rows and results have a field as wide as their row", () => {
  const set = boxWith("set $a as 1\nset $b as 2", "set");
  assert.ok(set.kind === "set");
  assert.ok(spot(set, "value", "1").w > 150);
  assert.ok(spot(set, "name", "$a").x < spot(set, "value", "1").x);
  const card = boxWith("math.add 5 1 into $x", "card");
  assert.ok(spot(card, "result", "$x").w > 200);
  assert.equal(fieldIn(card, { step: card.id, key: "title" }, "", plainMeasure), null, "what the card does not show has no place on it");
});
