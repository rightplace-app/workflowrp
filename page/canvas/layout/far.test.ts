import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part } from "../model/types.ts";
import { farBars } from "./far-bars.ts";
import { farRows } from "./far-rows.ts";
import { farSections, farStepAt } from "./far.ts";
import type { FarPicture } from "./far.ts";
import { ctxOf } from "./layout-testing.ts";
import { plainMeasure } from "./measure.ts";
import { readingOrder } from "./order.ts";

/** `count` steps in sections of ten, each with a loop and a choice. */
const long = (count: number): string => Array.from({ length: Math.ceil(count / 10) }, (_, at) => `# Part ${at + 1} of the month

set $a${at} as ${at}
log "one"
log "two"
for $x in $list
  log $x
  if $x == 1
    log "first"
  else
    log "other"
  endif
endfor
log "end"
log "done"`).join("\n\n");

const partOf = (text: string): { part: Part; ctx: ReturnType<typeof ctxOf> } => {
  const ctx = ctxOf(text);
  return { part: ctx.script.parts[0], ctx };
};

/** What must hold for every picture: all steps once, in the order in which one reads, nothing over something else, nothing outside. */
function check(picture: FarPicture, part: Part): void {
  const order = readingOrder(part).slice(1);
  assert.deepEqual(picture.rows.map((row) => row.id), order, "every step once, in its order");
  for (const [index, box] of picture.boxes.entries()) {
    assert.ok(box.x >= 0 && box.x + box.w <= picture.w && box.y + box.h <= picture.h, "a section inside of the picture");
    for (const other of picture.boxes.slice(index + 1)) assert.ok(box.x + box.w <= other.x || other.x + other.w <= box.x || box.y + box.h <= other.y || other.y + other.h <= box.y, `${box.section.title} lies over ${other.section.title}`);
  }
  const plain = picture.rows.filter((row) => !row.head);
  for (const [index, row] of plain.entries()) {
    assert.ok(row.w >= 4, `a bar that is ${row.w} wide`);
    assert.ok(picture.boxes.some((box) => row.x >= box.x && row.y >= box.y && row.x + row.w <= box.x + box.w && row.y + row.h <= box.y + box.h), "a step inside of its section");
    for (const other of plain.slice(index + 1)) assert.ok(row.x + row.w <= other.x || other.x + other.w <= row.x || row.y + row.h <= other.y || other.y + other.h <= row.y, "two steps lie over each other");
  }
}

const window = { w: 1240, h: 900 };

test("the sections of a part, with the steps before the first heading", () => {
  const { part } = partOf(`# Orders\n\nlog "a"\nif $a\n  log "b"\nendif\n\n# Totals\n\nlog "c"\n\n# Nothing yet\n`);
  const found = farSections(part, [], "Orders");
  // The first heading of a workflow is its name: it has no card on the canvas either.
  assert.deepEqual(found.map(({ title, count }) => [title, count]), [["First steps", 3], ["Totals", 1], ["Nothing yet", 0]]);
  assert.equal(found[0].id, null);
  assert.deepEqual(farSections(partOf(`log "a"`).part, [], "Daily").map(({ title, count }) => [title, count]), [["Daily", 1]]);
});

test("300 steps fit into the window as bars, and each can be pressed", () => {
  const { part } = partOf(long(300));
  const picture = farBars(farSections(part, [], "Month"), window, plainMeasure);
  check(picture, part);
  assert.ok(picture.w <= window.w && picture.h <= window.h);
  for (const { id, x, y, w, h } of picture.rows) assert.equal(farStepAt(picture, x + w / 2, y + h / 2), id);
  assert.equal(farStepAt(picture, picture.boxes[0].x + 20, picture.boxes[0].y + 12), null, "the title is no step");
});

test("a part without headings goes on in the next column", () => {
  const { part } = partOf(Array.from({ length: 200 }, (_, at) => `log ${at}`).join("\n"));
  const picture = farBars(farSections(part, [], "Long"), window, plainMeasure);
  check(picture, part);
  assert.ok(picture.boxes.length > 1 && picture.h <= window.h);
  assert.deepEqual(picture.boxes.map((box) => box.goesOn), picture.boxes.map((_, index) => index > 0));
});

test("a block that is higher than the window is not cut: one scrolls down", () => {
  const { part } = partOf(`for $x in $list\n${Array.from({ length: 300 }, (_, at) => `  log ${at}`).join("\n")}\nendfor`);
  const picture = farBars(farSections(part, [], "Long"), window, plainMeasure);
  check(picture, part);
  assert.ok(picture.h > window.h && picture.w <= window.w);
});

test("up to 60 steps have their sentences, also with ways beside each other and on a narrow page", () => {
  const { part, ctx } = partOf(long(60));
  for (const w of [1240, 700, 380]) {
    const picture = farRows(farSections(part, [], "Month"), ctx, { w, h: 900 }, plainMeasure);
    check(picture, part);
    assert.ok(picture.rows.every((row) => row.text && row.icon));
    assert.deepEqual([...new Set(picture.labels.map((label) => label.text))], ["Then", "Otherwise"]);
  }
});

test("an empty part, an empty section and a deeply nested block can be drawn", () => {
  const deep = `${Array.from({ length: 12 }, (_, at) => `${"  ".repeat(at)}if $a\n`).join("")}log "in"\n${"endif\n".repeat(12)}`;
  for (const text of ["", "# A\n\n# B\n\n# C\n", deep]) {
    const { part, ctx } = partOf(text);
    const sections = farSections(part, [], "Empty");
    check(farRows(sections, ctx, window, plainMeasure), part);
    check(farBars(sections, window, plainMeasure), part);
  }
});
