import assert from "node:assert/strict";
import { test } from "node:test";
import { placeList } from "./place.ts";

const bounds = { w: 800, h: 600 };

test("the list stands below its field, or above it when there is no room", () => {
  assert.deepEqual(placeList({ x: 100, y: 50, w: 80, h: 24 }, bounds, { w: 304, h: 200 }), { x: 100, y: 80, w: 304, h: 200 });
  assert.deepEqual(placeList({ x: 100, y: 500, w: 80, h: 24 }, bounds, { w: 304, h: 200 }), { x: 100, y: 294, w: 304, h: 200 });
});

test("beside a card it stands at the right, or at the left when the right is too narrow", () => {
  assert.equal(placeList({ x: 100, y: 50, w: 80, h: 24 }, bounds, { w: 304, h: 200 }, true).x, 192);
  assert.equal(placeList({ x: 600, y: 50, w: 80, h: 24 }, bounds, { w: 304, h: 200 }, true).x, 284);
});

test("it is never over the edge, never higher than 420, and never over the field while there is room elsewhere", () => {
  for (const beside of [false, true]) for (const w of [200, 360, 800]) for (const h of [120, 300, 900]) {
    for (let x = -100; x < w + 100; x += 37) for (let y = -60; y < h + 60; y += 23) for (const tall of [60, 300, 900]) {
      const anchor = { x, y, w: 90, h: 24 };
      const box = placeList(anchor, { w, h }, { w: 304, h: tall }, beside);
      const said = JSON.stringify({ anchor, w, h, tall, beside, box });
      assert.ok(box.x >= 8 && box.x + box.w <= w - 8 && box.y >= 8 && box.y + box.h <= h - 8, said);
      assert.ok(box.h <= 420 && box.h > 0, said);
      const isOver = box.y < y + 24 && box.y + box.h > y && box.x < x + 90 && box.x + box.w > x;
      if (y >= 60 && y <= h - 90) assert.ok(!isOver, said);
    }
  }
});
