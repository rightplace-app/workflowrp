import assert from "node:assert/strict";
import { test } from "node:test";
import { calmed } from "./calm.ts";
import type { Run, RunState } from "./types.ts";

/** A run that somebody else changes, and a clock that the test moves on. */
function world(late = 0) {
  let now = 1_000;
  let timers: { at: number; run: () => void }[] = [];
  let run: Run | null = null;
  const listeners = new Set<() => void>();
  const change = (state: RunState, count: number, id = "a-1") => {
    run = { id, workflow: "w", state, script: "", leftOut: { steps: 0, values: 0 }, startedAt: 0, endedAt: null, lines: [{ number: count, kind: "log", text: `${count}`, isCut: false }], hidden: 0, result: null, problem: null };
    for (const listener of [...listeners]) listener();
  };
  const pass = (ms: number) => {
    now += ms;
    const due = timers.filter((timer) => timer.at <= now);
    timers = timers.filter((timer) => timer.at > now);
    for (const timer of due) timer.run();
  };
  const desk = { get: () => run, subscribe: (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener)) };
  return { calm: calmed(desk, { now: () => now, after: (ms, go) => void timers.push({ at: now + ms + late, run: go }) }), change, pass, listeners };
}
const newest = (run: Run | null) => run?.lines.at(-1)?.number ?? null;

test("a flood of lines is told a few times a second, always the newest, and never not at all", () => {
  const { calm, change, pass } = world();
  const told: (number | null)[] = [];
  calm.subscribe(() => told.push(newest(calm.get())));
  change("running", 0);
  // A new line with each picture of the screen, for one second.
  for (let at = 1; at <= 60; at++) {
    pass(16);
    change("running", at);
  }
  assert.ok(told.length >= 8 && told.length <= 11, `${told.length} times`);
  assert.deepEqual(told, [...told].sort((a, b) => a! - b!));
  assert.ok(newest(calm.get())! >= 53);
  // The last one comes, too, when nothing follows it.
  pass(200);
  assert.equal(newest(calm.get()), 60);
});

test("when drawing takes long, the pauses get longer, within a limit", () => {
  const { calm, change, pass } = world();
  let told = 0;
  calm.subscribe(() => {
    told++;
    calm.drawn(5_000);
  });
  change("running", 0);
  for (let at = 1; at <= 125; at++) {
    pass(16);
    change("running", at);
  }
  assert.ok(told >= 5 && told <= 6, `${told} times`);
});

test("a clock that rings too late holds nothing back", () => {
  const { calm, change, pass } = world(3_000);
  let told = 0;
  calm.subscribe(() => told++);
  change("running", 0);
  for (let at = 1; at <= 60; at++) {
    pass(16);
    change("running", at);
  }
  assert.ok(told >= 8, `${told} times`);
});

test("another state and another run are told at once", () => {
  const { calm, change } = world();
  const told: string[] = [];
  calm.subscribe(() => told.push(`${calm.get()!.id} ${calm.get()!.state} ${newest(calm.get())}`));
  change("starting", 0);
  change("running", 1);
  change("running", 2);
  change("done", 3);
  change("starting", 4, "a-2");
  assert.deepEqual(told, ["a-1 starting 0", "a-1 running 1", "a-1 done 3", "a-2 starting 4"]);
});

test("whoever comes later sees the run as it is, and nobody is held who left", () => {
  const { calm, change, listeners } = world();
  change("running", 1);
  const off = calm.subscribe(() => undefined);
  assert.equal(newest(calm.get()), 1);
  off();
  off();
  assert.equal(listeners.size, 0);
  change("done", 2);
  calm.subscribe(() => undefined);
  assert.equal(newest(calm.get()), 2);
  assert.equal(listeners.size, 1);
});
