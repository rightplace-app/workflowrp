import assert from "node:assert/strict";
import { test } from "node:test";
import { firstMode, readView } from "./editor-view.ts";

test("what the editor before this one kept is still understood", () => {
  const old = readView({ mode: "node-code", settings: { nodeViewStyle: "normal", navigatorWidth: 300 } });
  assert.deepEqual(old, { mode: "both" });
  assert.equal(firstMode(old), "both");
  assert.equal(firstMode(readView({ mode: "node" })), "edit");
});

test("a workflow opens with its steps, not with the code alone, and nothing kept is no failure", () => {
  assert.equal(firstMode(readView({ mode: "code", list: true, panel: false })), "edit");
  assert.deepEqual(readView({ mode: "code", list: true, panel: false }), { mode: "code", list: true, panel: false });
  assert.deepEqual(readView({ panelWidth: 520, listWidth: 300, notes: true }), { panelWidth: 520, listWidth: 300, notes: true });
  for (const bad of [null, undefined, "both", 3, [], { mode: 4, list: "yes" }, { panelWidth: "9" }, { panelWidth: 3 }, { panelWidth: Number.NaN }]) assert.deepEqual(readView(bad), {});
});
