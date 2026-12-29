/**
 * A run for whoever draws its log.
 *
 * A run can change with every picture of the screen, and to draw 2,000 new lines takes longer than one
 * picture. If each change was drawn, the page would do nothing else, and if each waited for a quiet moment,
 * none would ever be drawn. So the log is told a few times a second, with pauses that leave time for keys
 * and presses. That a run begins, goes over into another state or ends is told at once.
 */
import type { Clock } from "./runner.ts";
import type { RunDesk } from "./desk.ts";
import type { Run } from "./types.ts";

/** Nobody reads faster than that. */
export const PAUSE_MS = 100;
/** The pause is so many times as long as the last drawing took, but never longer than this. */
const REST = 2;
const LONGEST_MS = 400;

export interface CalmRun extends Pick<RunDesk, "get" | "subscribe"> {
  /** How long it took to draw what `get` gave. */
  drawn(ms: number): void;
}

const time: Clock = { now: () => performance.now(), after: (ms, run) => void setTimeout(run, ms) };

export function calmed(desk: Pick<RunDesk, "get" | "subscribe"> | undefined, clock: Clock = time): CalmRun {
  const listeners = new Set<() => void>();
  let shown: Run | null = desk?.get() ?? null;
  let shownAt = -Infinity;
  let pause = PAUSE_MS;
  let isWaiting = false;
  let leave: () => void = () => undefined;

  const show = () => {
    const now = desk?.get() ?? null;
    if (now === shown) return;
    shown = now;
    shownAt = clock.now();
    for (const listener of [...listeners]) listener();
  };
  const heard = () => {
    const now = desk?.get() ?? null;
    if (now?.id !== shown?.id || now?.state !== shown?.state) return show();
    if (now === shown) return;
    const left = shownAt + pause - clock.now();
    // Asked also while the clock runs: in a flood of lines it can ring much too late.
    if (left <= 0) return show();
    if (isWaiting) return;
    isWaiting = true;
    clock.after(left, () => {
      isWaiting = false;
      show();
    });
  };
  return {
    get: () => shown,
    subscribe(listener) {
      if (listeners.size === 0) {
        shown = desk?.get() ?? null;
        leave = desk?.subscribe(heard) ?? leave;
      }
      listeners.add(listener);
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) leave();
      };
    },
    drawn: (ms) => void (pause = Math.min(LONGEST_MS, Math.max(PAUSE_MS, ms * REST))),
  };
}
