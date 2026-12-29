import assert from "node:assert/strict";
import { test } from "node:test";
import { isFromTab, willSave } from "./saved-here.ts";

test("what another tab wrote is known, what this one wrote itself is not another tab's", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const [here, there] = [{}, {}];
  willSave("r/orders", "log 1", there);
  assert.equal(isFromTab("r/orders", "log 1", here), true);
  assert.equal(isFromTab("r/orders", "log 1", there), false);
  assert.equal(isFromTab("r/orders", "log 2", here), false);
  assert.equal(isFromTab("r/invoices", "log 1", here), false);
  // An agent that goes back to that text later is an agent.
  t.mock.timers.tick(61_000);
  assert.equal(isFromTab("r/orders", "log 1", here), false);
});
