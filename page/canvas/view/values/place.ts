/** Where the list below a value goes: near its field, never over it, and never over the edge. */

export interface Box { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }

const EDGE = 8;
const GAP = 6;
const BESIDE = 12;
/** In the panel the list belongs closer: there is no card around the field. */
export const CLOSE = 3;
/** The highest a list gets. What is longer scrolls. */
export const TALLEST = 420;

const between = (value: number, low: number, high: number): number => Math.max(low, Math.min(value, high));

/**
 * `wanted`: as large as the list would like to be. Below the field when there is room, else above it,
 * else on the side with more room, and then it is less high. `beside`: right of the field, or left of it.
 */
export function placeList(anchor: Box, bounds: Size, wanted: Size, beside = false, gap = GAP): Box {
  const w = Math.min(wanted.w, Math.max(0, bounds.w - 2 * EDGE));
  const most = Math.min(TALLEST, wanted.h);
  const all = Math.max(0, bounds.h - 2 * EDGE);
  if (beside) {
    const right = anchor.x + anchor.w + BESIDE;
    const left = anchor.x - BESIDE - w;
    const h = Math.min(most, all);
    const fits = (x: number) => x >= EDGE && x + w <= bounds.w - EDGE;
    if (fits(right) || fits(left)) return { x: fits(right) ? right : left, y: between(anchor.y, EDGE, bounds.h - EDGE - h), w, h };
  }
  const x = between(anchor.x, EDGE, Math.max(EDGE, bounds.w - EDGE - w));
  const top = anchor.y + anchor.h + gap;
  const below = bounds.h - EDGE - top;
  const above = anchor.y - gap - EDGE;
  if (most <= below || (below >= above && below > 0)) return { x, y: Math.max(EDGE, top), w, h: Math.min(most, below, all) };
  const h = Math.min(most, Math.max(above, 0));
  // The field itself may be out of sight, above or below what is shown.
  return h > 0 ? { x, y: between(anchor.y - gap - h, EDGE, bounds.h - EDGE - h), w, h: Math.min(h, all) } : { x, y: EDGE, w, h: Math.min(most, all) };
}
