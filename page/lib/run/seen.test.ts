import assert from "node:assert/strict";
import { test } from "node:test";
import { createSeen, SEEN_AFTER_MS } from "./seen.ts";
import type { Run, RunState } from "./types.ts";

function desk() {
  let now = 0;
  let run: Run | null = null;
  const due: { at: number; go(): void }[] = [];
  const listeners = new Set<() => void>();
  const seen = createSeen({ get: () => run, subscribe: (listener) => (listeners.add(listener), () => undefined) }, { now: () => now, after: (ms, go) => void due.push({ at: now + ms, go }) });
  let told = 0;
  seen.subscribe(() => told++);
  return {
    be: (id: string, state: RunState, lines = 0) => {
      run = { id, state, lines: { length: lines } } as unknown as Run;
      listeners.forEach((listener) => listener());
    },
    wait(ms: number) {
      now += ms;
      for (const one of due.filter(({ at }) => at <= now)) due.splice(due.indexOf(one), 1), one.go();
    },
    shown: () => {
      const is = seen.get("w");
      return is ? `${is.id} ${is.state}` : "";
    },
    told: () => told,
  };
}

test("a run that is over in a moment takes the place of the one before in one go", () => {
  const { be, wait, shown, told } = desk();
  be("a", "done");
  assert.equal(shown(), "a done");
  be("b", "starting");
  be("b", "running");
  wait(20);
  assert.equal(shown(), "a done");
  be("b", "done");
  assert.deepEqual([shown(), told()], ["b done", 1]);
  wait(SEEN_AFTER_MS);
  assert.deepEqual([shown(), told()], ["b done", 1]);
});

test("one that lasts is shown, and from then on at once", () => {
  const { be, wait, shown } = desk();
  be("a", "done");
  shown();
  be("b", "starting");
  wait(SEEN_AFTER_MS);
  assert.equal(shown(), "b starting");
  be("b", "running");
  assert.equal(shown(), "b running");
  be("b", "stopping");
  assert.equal(shown(), "b stopping");
});

test("what has something to say does not wait: a question, an error, a stop", () => {
  for (const state of ["waiting", "failed", "refused", "stopped", "stopping"] as const) {
    const { be, shown } = desk();
    be("a", "done");
    shown();
    be("b", "starting");
    be("b", state);
    assert.equal(shown(), `b ${state}`);
  }
});

test("the first run of all is held, too, and a third one counts from its own beginning", () => {
  const { be, wait, shown } = desk();
  assert.equal(shown(), "");
  be("a", "starting");
  assert.equal(shown(), "");
  wait(SEEN_AFTER_MS - 50);
  be("b", "starting");
  wait(100);
  assert.equal(shown(), "");
  wait(SEEN_AFTER_MS);
  assert.equal(shown(), "b starting");
});
