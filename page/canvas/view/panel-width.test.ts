import assert from "node:assert/strict";
import { test } from "node:test";
import { PANEL, PANEL_LEAST, roomBeside, widthIn } from "./panel-width.ts";

test("the panel is as wide as it was pulled, and the others keep their room", () => {
  const alone = roomBeside({ list: false, both: false });
  assert.equal(widthIn(500, 1_200, alone), 500);
  assert.equal(widthIn(5_000, 1_200, alone), 920);
  assert.equal(widthIn(5_000, 1_200, roomBeside({ list: true, both: false })), 634);
  assert.equal(widthIn(10, 1_200, alone), PANEL_LEAST);
  // Narrower than the two together: as before, the canvas gives way.
  assert.equal(widthIn(900, 500, alone), PANEL);
});
