import assert from "node:assert/strict";
import { test } from "node:test";
import { besideList, besidePanel, isWidth, LIST, PANEL, widthIn } from "./panel-width.ts";

test("the panel is as wide as it was pulled, and the others keep their room", () => {
  const alone = besidePanel({ list: 0, panel: 360, both: false });
  assert.equal(widthIn(500, 1_200, alone, PANEL), 500);
  assert.equal(widthIn(5_000, 1_200, alone, PANEL), 920);
  assert.equal(widthIn(5_000, 1_200, besidePanel({ list: 300, panel: 360, both: false }), PANEL), 620);
  assert.equal(widthIn(10, 1_200, alone, PANEL), PANEL.least);
  // Narrower than the two together: as before, the canvas gives way.
  assert.equal(widthIn(900, 500, alone, PANEL), PANEL.usual);
});

test("the step list is pulled in the same way, and both together never cover the canvas", () => {
  assert.equal(widthIn(400, 1_200, besideList({ list: 0, panel: 0, both: false }), LIST), 400);
  assert.equal(widthIn(10, 1_200, 0, LIST), LIST.least);
  const list = widthIn(5_000, 1_200, besideList({ list: 0, panel: 700, both: false }), LIST);
  assert.equal(list + widthIn(700, 1_200, besidePanel({ list, panel: 700, both: false }), PANEL), 920);
});

test("only a sensible kept width counts", () => {
  assert.deepEqual([300, 100, 9_999, "300", Number.NaN].map((value) => isWidth(value, LIST)), [true, false, false, false, false]);
});
