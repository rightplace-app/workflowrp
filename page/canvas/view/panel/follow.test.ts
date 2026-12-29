import assert from "node:assert/strict";
import { test } from "node:test";
import { createFollow } from "./follow.ts";

test("at the end it follows, further up it does not", () => {
  const follow = createFollow();
  follow.placed(500, 500, 0);
  assert.equal(follow.scrolled(500, 500, 1), true);
  assert.equal(follow.scrolled(300, 500, 10), false);
  assert.equal(follow.scrolled(320, 500, 20), false);
  assert.equal(follow.scrolled(490, 500, 30), true);
});

test("whoever scrolls to the end gets there, though it has moved on meanwhile", () => {
  const follow = createFollow();
  follow.placed(1_000, 1_000, 0);
  assert.equal(follow.scrolled(400, 1_000, 5_000), false);
  // 22 points more with every picture; the scrolling was aimed at the end of 5,100.
  for (let now = 5_016, end = 1_022; now < 5_250; now += 16, end += 22) follow.placed(400, end, now);
  assert.equal(follow.scrolled(1_100, 1_330, 5_250), true);
});

test("a fast log does not hold on to somebody who scrolls up", () => {
  const follow = createFollow();
  let end = 1_000;
  for (let now = 0; now < 1_000; now += 16) follow.placed((end += 300), end, now);
  // 200 points up is further down than the end was a moment ago, but it is the way up.
  assert.equal(follow.scrolled(end - 200, end, 1_000), false);
  for (let now = 1_016; now < 1_100; now += 16) follow.placed(end - 200, (end += 300), now);
});

test("an end of long ago is no end any more", () => {
  const follow = createFollow();
  follow.placed(100, 1_000, 0);
  follow.placed(100, 2_000, 1_000);
  follow.placed(100, 3_000, 2_000);
  follow.placed(100, 3_100, 2_100);
  assert.equal(follow.scrolled(1_100, 3_100, 2_100), false);
});

test("while somebody scrolls nothing is put back, also when the scrolling was not told yet", () => {
  const follow = createFollow();
  follow.placed(500, 500, 0);
  // Our own move, told a little later.
  follow.scrolled(500, 500, 10);
  assert.equal(follow.isMoving(500, 11), false);
  assert.equal(follow.isMoving(500.6, 11), false);
  assert.equal(follow.isMoving(430, 11), true);
  follow.scrolled(430, 500, 20);
  follow.placed(430, 520, 30);
  assert.equal(follow.isMoving(430, 100), true);
  assert.equal(follow.isMoving(430, 200), false);
  follow.touched(300);
  assert.equal(follow.isMoving(430, 310), true, "the wheel was turned, and nothing has moved yet");
});
