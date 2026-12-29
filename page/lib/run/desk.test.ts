import assert from "node:assert/strict";
import { test } from "node:test";
import { readScript } from "../../canvas/model/read.ts";
import { deskOf } from "./desk.ts";
import { createRunner } from "./runner.ts";

const NOTHING = { steps: 0, values: 0 };

test("a workflow that was left and opened again still has its run, but does not take its steps for its own", () => {
  // Nothing of RightPlace answers, so the run stays at its beginning.
  const runner = createRunner({ call: () => new Promise(() => undefined), listen: () => new Promise(() => undefined), clock: { now: () => 0, after: () => undefined } });
  const script = readScript("log 1\n");
  const before = deskOf(runner, "w");
  assert.equal(before.get(), null);
  assert.equal(before.start(script, NOTHING), true);
  assert.equal(before.start(script, NOTHING), false);
  const run = before.get()!;
  assert.equal(before.isOwn(run), true);

  const after = deskOf(runner, "w");
  assert.equal(after.get(), run);
  assert.equal(after.isOwn(run), false);
  assert.equal(deskOf(runner, "other").get(), null);

  after.stop();
  assert.equal(before.get()!.state, "stopped");
  assert.equal(after.start(script, NOTHING), true);
  assert.deepEqual([before.isOwn(after.get()!), after.isOwn(after.get()!)], [false, true]);
});
