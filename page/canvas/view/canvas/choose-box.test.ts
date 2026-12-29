import assert from "node:assert/strict";
import { test } from "node:test";
import { draw } from "../../layout/layout-testing.ts";
import { sentence, tell } from "../../model/sentence.ts";
import { findStep } from "../../model/read.ts";
import { stepsInBox } from "./choose-box.ts";
import type { Area } from "./camera.ts";

const page = draw(`set $a as 1
set $b as 2
log "one"
if $a > 1
  log "two"
  log "three"
endif
log "four"`);
const chosen = (box: Area) => stepsInBox(page, box).map((id) => tell(sentence(findStep(page.ctx.script, id)!, page.ctx)));
const boxOf = (kind: string, index = 0) => page.boxes.filter((box) => box.kind === kind)[index];

test("a card is chosen when it is touched, every row of a set card with it", () => {
  const set = boxOf("set");
  assert.deepEqual(chosen({ x: set.x - 5, y: set.y + 5, w: 10, h: 5 }), ["Set $a to 1", "Set $b to 2"]);
});

test("an open block has to be wholly inside, and then goes as one", () => {
  const frame = boxOf("frame");
  const around = { x: frame.x - 4, y: frame.y - 4, w: frame.w + 8, h: frame.h + 8 };
  assert.deepEqual(chosen(around), ["If $a is more than 1"]);
  assert.deepEqual(chosen({ ...around, y: frame.y + 10 }), ['Log "two"', 'Log "three"'], "only the steps in it");
});

test("all of it: the order in which one reads, without the first card", () => {
  assert.deepEqual(chosen({ x: -10, y: -10, w: page.width + 20, h: page.height + 20 }), ["Set $a to 1", "Set $b to 2", 'Log "one"', "If $a is more than 1", 'Log "four"']);
  assert.deepEqual(chosen({ x: -50, y: 0, w: 5, h: 5 }), []);
});
