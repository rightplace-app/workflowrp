/**
 * Whether a log that grows keeps showing its newest line, or stays where somebody reads.
 *
 * Two things make that hard. The end moves on while one scrolls to it: at a hundred lines a second it is out
 * of reach before the scrolling is even told, so the end counts that was there a moment ago. And a browser
 * scrolls in many small steps, and gives up when the place is set by somebody else meanwhile. So nothing is
 * put anywhere until the scrolling is over.
 */
export interface Follow {
  /** The log got longer, or was put to this place by us. `end`: how far it can be scrolled now. */
  placed(top: number, end: number, now: number): void;
  /** The wheel or a key was used. The first small steps of the scrolling are not told, or can not be seen. */
  touched(now: number): void;
  /** Somebody scrolled, or we did. Tells whether the newest line is to stay in sight from now on. */
  scrolled(top: number, end: number, now: number): boolean;
  isMoving(top: number, now: number): boolean;
}

/** So near to the end counts as at the end. */
const NEAR = 12;
/** An end of so long ago still counts. */
const MOMENT_MS = 400;
/** After so long without a word the scrolling is over. */
export const STILL_MS = 120;

export function createFollow(): Follow {
  let last = 0;
  let movedAt = -Infinity;
  let ends: { end: number; at: number }[] = [];
  return {
    placed(top, end, now) {
      last = top;
      // One from before the moment stays: it was the end when the moment began.
      const from = ends.findLastIndex(({ at }) => at <= now - MOMENT_MS);
      ends = [...ends.slice(Math.max(0, from)), { end, at: now }];
    },
    touched: (now) => void (movedAt = now),
    scrolled(top, end, now) {
      const isUp = top < last;
      // What we did ourselves is told, too, but it leads to where we know it already.
      if (Math.abs(top - last) > 1) movedAt = now;
      last = top;
      return top >= end - NEAR || (!isUp && ends.some((one) => top >= one.end - NEAR));
    },
    isMoving: (top, now) => Math.abs(top - last) > 1 || now - movedAt < STILL_MS,
  };
}
