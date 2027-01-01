/**
 * A run as it is drawn.
 *
 * Most runs are over in a few milliseconds. Drawn as they are, the last result would go away, "Running" and an
 * empty log would flash, and the new result would come. So a run that has just begun is not shown yet: what was
 * there before stays until the new one has something to say, or has lasted long enough to be seen.
 */
import type { Clock, Runner } from "./runner.ts";
import { isOver } from "./types.ts";
import type { Run } from "./types.ts";

/** What takes longer than this is worth being told. */
export const SEEN_AFTER_MS = 300;

export interface Seen {
  get(key: string): Run | null;
  subscribe(listener: () => void): () => void;
}

interface Row {
  shown: Run | null;
  /** The run that is not shown yet. `isDue`: it has lasted long enough. */
  held: { id: string; isDue: boolean } | null;
}

const time: Pick<Clock, "after"> = { after: (ms, run) => void setTimeout(run, ms) };

export function createSeen(runner: Pick<Runner, "get" | "subscribe">, clock: Pick<Clock, "after"> = time): Seen {
  const rows = new Map<string, Row>();
  const listeners = new Set<() => void>();
  /** True when something else is shown now. */
  const look = (key: string, row: Row): boolean => {
    const now = runner.get(key);
    if (now === row.shown) return false;
    if (now && now.id !== row.shown?.id && !isOver(now) && now.state !== "stopping") {
      if (row.held?.id !== now.id) {
        const held = { id: now.id, isDue: false };
        row.held = held;
        // The clock is not read when it rings: it can ring a hair too early, and would not ring again.
        clock.after(SEEN_AFTER_MS, () => {
          held.isDue = true;
          tell();
        });
      }
      if (!row.held.isDue) return false;
    }
    row.held = null;
    row.shown = now;
    return true;
  };
  function tell(): void {
    let isOther = false;
    for (const [key, row] of rows) isOther = look(key, row) || isOther;
    if (isOther) for (const listener of [...listeners]) listener();
  }
  // For as long as the runner itself: it has one of these, and each run can be drawn in many places.
  runner.subscribe(tell);
  return {
    get(key) {
      let row = rows.get(key);
      if (!row) rows.set(key, (row = { shown: runner.get(key), held: null }));
      return row.shown;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const all = new WeakMap<Runner, Seen>();

export function seenOf(runner: Runner): Seen {
  let seen = all.get(runner);
  if (!seen) all.set(runner, (seen = createSeen(runner)));
  return seen;
}
