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

test("whoever goes through the steps in the list keeps it, and the panel waits", () => {
  const inList = (width: number, both = false) => fits(roomIn(width), { list: true, panel: true, both, inList: true });
  assert.deepEqual(inList(1070), { list: true, panel: false });
  assert.deepEqual(inList(1100), { list: true, panel: true });
  assert.deepEqual(inList(1050, true), { list: true, panel: false });
  assert.deepEqual(fits(roomIn(1070), { list: false, panel: true, both: false, inList: true }), { list: false, panel: true });
});
