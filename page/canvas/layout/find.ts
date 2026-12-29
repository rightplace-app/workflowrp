/** Finds things on the canvas: what is in sight, and the place that is nearest while something is dragged. */
import type { Place } from "../model/types.ts";
import type { AddBox, Box, Gap, Layout, Line } from "./types.ts";

/** The canvas in stripes of this height, each with the numbers of what touches it. */
const STRIPE = 400;

interface Stripes { boxes: number[][]; lines: number[][]; gaps: number[][] }

const known = new WeakMap<Layout, Stripes>();

/** The two edges below a folded block belong to it. */
const boxEnd = (box: Box): number => box.y + box.h + (box.kind === "folded" ? 8 : 0);

function stripesOf(layout: Layout): Stripes {
  let stripes = known.get(layout);
  if (!stripes) {
    const sorted = <T>(all: readonly T[], top: (one: T) => number, bottom: (one: T) => number): number[][] => {
      const found: number[][] = [];
      all.forEach((one, index) => {
        const last = Math.max(0, Math.floor(bottom(one) / STRIPE));
        for (let at = Math.max(0, Math.floor(top(one) / STRIPE)); at <= last; at++) (found[at] ??= []).push(index);
      });
      return found;
    };
    stripes = {
      boxes: sorted(layout.boxes, (box) => box.y, boxEnd),
      lines: sorted(layout.lines, (line) => line.top, (line) => line.bottom),
      gaps: sorted(layout.gaps, (gap) => gap.y, (gap) => gap.y + gap.h),
    };
    known.set(layout, stripes);
  }
  return stripes;
}

function touching<T>(stripes: readonly (number[] | undefined)[], all: readonly T[], top: number, bottom: number, from: (one: T) => number, to: (one: T) => number): T[] {
  const found = new Set<number>();
  const last = Math.min(stripes.length - 1, Math.floor(bottom / STRIPE));
  for (let at = Math.max(0, Math.floor(top / STRIPE)); at <= last; at++) {
    for (const index of stripes[at] ?? []) if (from(all[index]) <= bottom && to(all[index]) >= top) found.add(index);
  }
  return [...found].sort((a, b) => a - b).map((index) => all[index]);
}

/** What stands between these two heights, in the order of the layout. */
export function boxesIn(layout: Layout, top: number, bottom: number): { boxes: Box[]; lines: Line[]; gaps: Gap[] } {
  const stripes = stripesOf(layout);
  return {
    boxes: touching(stripes.boxes, layout.boxes, top, bottom, (box) => box.y, boxEnd),
    lines: touching(stripes.lines, layout.lines, top, bottom, (line) => line.top, (line) => line.bottom),
    gaps: touching(stripes.gaps, layout.gaps, top, bottom, (gap) => gap.y, (gap) => gap.y + gap.h),
  };
}

/** A place, and where it is on the canvas: a gap, or the box "+ Add a step". */
export interface Spot extends Place { x: number; y: number; w: number; h: number; gap: Gap | null; box: AddBox | null }

const ofGap = (gap: Gap): Spot => ({ list: gap.list, at: gap.at, ...(gap.before === undefined ? {} : { before: gap.before }), x: gap.x, y: gap.y, w: gap.w, h: gap.h, gap, box: null });
const ofBox = (box: AddBox): Spot => ({ ...box.place, x: box.x, y: box.y, w: box.w, h: box.h, gap: null, box });

/** The place that is nearest to this point, at most so far from it. Whether something may be put there is for the caller to say: with `may` a place that is out of the question is passed over. */
export function nearestGap(layout: Layout, x: number, y: number, max: number, may: (place: Place) => boolean = () => true): Spot | null {
  const { boxes, gaps } = boxesIn(layout, y - max, y + max);
  let best: Spot | null = null;
  let nearest = max;
  for (const spot of [...gaps.map(ofGap), ...boxes.flatMap((box) => (box.kind === "add" ? [ofBox(box)] : []))]) {
    if (!may(spot)) continue;
    const far = Math.hypot(Math.max(spot.x - x, 0, x - spot.x - spot.w), Math.max(spot.y - y, 0, y - spot.y - spot.h));
    if (far < nearest || (far === nearest && !best)) [best, nearest] = [spot, far];
  }
  return best;
}

/**
 * Where a place is on the canvas. A place in front of something that has no card, such as a function, is
 * the one behind it. `null` when its list is not in sight, or when a new step is being written there.
 */
export function spotOf(layout: Layout, { list, at }: Place): Spot | null {
  let best: Spot | null = null;
  let writing = Infinity;
  const look = (spot: Spot) => {
    if (spot.list === list && spot.at >= at && (!best || spot.at < best.at)) best = spot;
  };
  for (const gap of layout.gaps) if (gap.list === list) look(ofGap(gap));
  for (const box of layout.boxes) {
    if (box.kind === "add") look(ofBox(box));
    if (box.kind === "write" && box.place.list === list && box.place.at >= at) writing = box.place.at;
  }
  const found = best as Spot | null;
  return found && found.at < writing ? found : null;
}
