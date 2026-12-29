import assert from "node:assert/strict";
import { test } from "node:test";
import { draw } from "./layout-testing.ts";
import { hasMap, MAP, mapGoTo, mapMarks, mapPaths, mapScale, mapTicks, mapWindow } from "./map.ts";

const script = (count: number): string => Array.from({ length: count }, (_, at) => `log ${at}\nfor $x in $list\n  log $x\nendfor`).join("\n");

const numbers = (path: string): number[][] => [...path.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)/g)].map((found) => found.slice(1).map(Number));

test("the whole part stands in the strip, however long it is", () => {
  for (const count of [2, 700]) {
    const layout = draw(script(count));
    const scale = mapScale({ w: layout.width, h: layout.height }, 900);
    const { frames, cards } = mapPaths(layout, scale);
    for (const [x, y, w, h] of [...numbers(frames), ...numbers(cards)]) assert.ok(x >= 7.9 && x + w <= MAP - 7.9 && y >= 7.9 && y + h <= 893.9, `${x} ${y} ${w} ${h}`);
    assert.ok(numbers(cards).length <= 2 * 884, "of cards that would lie over each other one is drawn");
  }
});

test("each step that is marked has its place, also a row of a card with several", () => {
  const layout = draw(`set $a as 1\nset $b as 2\nset $c as 3\nlog $a`);
  const scale = mapScale({ w: layout.width, h: layout.height }, 900);
  const set = layout.boxes.find((box) => box.kind === "set");
  assert.ok(set?.kind === "set");
  const tops = set.rows.map((row) => numbers(mapMarks(layout, scale, [row.id]))[0][1]);
  assert.ok(tops[0] < tops[1] && tops[1] < tops[2]);
  assert.equal(mapMarks(layout, scale, ["gone"]), "");
});

test("a tick stands beside the step it is for, left of all steps", () => {
  const layout = draw(`set $a as 1\nset $b as 2\nset $c as 3\nlog $a`);
  const scale = mapScale({ w: layout.width, h: layout.height }, 900);
  const [set, log] = [layout.boxes.find((box) => box.kind === "set"), layout.boxes.find((box) => box.kind === "card" && box.shape !== "start")];
  assert.ok(set?.kind === "set" && log);
  const ids = [...set.rows.map((row) => row.id), log.id];
  const ticks = ids.map((id) => numbers(mapTicks(layout, scale, [id]))[0]);
  ids.forEach((id, index) => {
    const [x, y] = numbers(mapMarks(layout, scale, [id]))[0];
    assert.ok(ticks[index][0] + ticks[index][2] < x, "they cover no step");
    assert.ok(Math.abs(ticks[index][1] - y) < 3, `${id}: ${ticks[index][1]} ${y}`);
  });
  assert.equal(mapTicks(layout, scale, ["gone"]), "");
});

test("a press brings the middle of the window there", () => {
  const layout = draw(script(100));
  const scale = mapScale({ w: layout.width, h: layout.height }, 900);
  for (const zoom of [0.5, 1]) for (const at of [100, 450, 700]) {
    const { top, height } = mapWindow({ y: mapGoTo(at, zoom, 900, scale), zoom }, 900, scale);
    assert.ok(Math.abs(top + height / 2 - at) < 0.01, `${top + height / 2} is not ${at}`);
  }
});

test("the frame of the window can always be seen", () => {
  const layout = draw(script(700));
  const scale = mapScale({ w: layout.width, h: layout.height }, 900);
  for (const y of [40, -layout.height / 2, 800 - layout.height]) {
    const { top, height } = mapWindow({ y, zoom: 1 }, 900, scale);
    assert.ok(height >= 12 && top >= 2 && top + height <= 898);
  }
});

test("when the strip is there", () => {
  const window = { w: 1000, h: 800 };
  assert.equal(hasMap({ h: 2000 }, window, 1, false), false);
  assert.equal(hasMap({ h: 2500 }, window, 1, false), true);
  assert.equal(hasMap({ h: 2100 }, window, 1, true), true, "one block that folds does not take it away");
  assert.equal(hasMap({ h: 900 }, window, 0.5, false), true);
  assert.equal(hasMap({ h: 9000 }, { w: 450, h: 800 }, 1, false), false, "not where the steps have no room");
});
