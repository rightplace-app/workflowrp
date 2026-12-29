import assert from "node:assert/strict";
import { test } from "node:test";
import { fits, roomIn } from "./room.ts";

const at = (width: number, both = false, panel = true) => {
  const { list, panel: hasPanel } = fits(roomIn(width), { list: true, panel, both });
  return [list && "list", hasPanel && "panel"].filter(Boolean).join(" ");
};

test("the step list steps aside while the panel is open on a narrow page, and comes back with the room or without the panel", () => {
  assert.equal(at(1100), "list panel");
  assert.equal(at(1099), "panel");
  assert.equal(at(1099, false, false), "list");
  assert.equal(at(500), "panel");
});

test("beside code and canvas there is always some canvas left", () => {
  assert.equal(at(1100, true), "list panel");
  assert.equal(at(1050, true), "panel");
  assert.equal(at(1000, true), "list");
  assert.equal(at(900, true), "");
});
