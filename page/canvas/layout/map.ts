/**
 * The whole part in a strip at the right edge of the canvas: the boxes there are already, very small. Only
 * numbers and paths, so that 2,000 steps are a few elements on the page.
 */
import type { Layout } from "./types.ts";

/** How wide the strip is. */
export const MAP = 92;
const PAD = 8;
/** The frame that shows the window can always be seen and taken. */
const LEAST = 12;

export interface MapScale {
  sx: number;
  sy: number;
  left: number;
  /** How high the strip is. */
  height: number;
}

export function mapScale(paper: { w: number; h: number }, height: number): MapScale {
  const room = MAP - 2 * PAD;
  const sx = Math.min(0.13, room / Math.max(paper.w, 1));
  const sy = Math.min(sx * 1.2, Math.max(height - 2 * PAD, 1) / Math.max(paper.h, 1));
  return { sx, sy, left: PAD + (room - paper.w * sx) / 2, height };
}

const round = (value: number): number => Math.round(value * 10) / 10;

interface Area { x: number; y: number; w: number; h: number }

const rect = ({ x, y, w, h }: Area): string => `M${round(x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z`;

const onMap = ({ x, y, w, h }: Area, { sx, sy, left }: MapScale): Area => ({ x: left + x * sx, y: PAD + y * sy, w: w * sx, h: h * sy });

/** A card is never thinner than one can see. */
const card = (area: Area): Area => ({ ...area, y: area.y + 0.3, h: Math.max(1.4, area.h - 0.8) });

/** The frames and the cards, each as one path. Cards that would lie on the same line are drawn once. */
export function mapPaths(layout: Layout, scale: MapScale): { frames: string; cards: string } {
  let [frames, cards] = ["", ""];
  /** Where the last card of each width ends. */
  const ends = new Map<string, number>();
  for (const box of layout.boxes) {
    if (box.kind === "frame") frames += rect(onMap(box, scale));
    if (box.kind !== "card" && box.kind !== "set" && box.kind !== "folded") continue;
    const area = card(onMap(box, scale));
    const place = `${round(area.x)} ${round(area.w)}`;
    const end = area.y + area.h;
    if (end - (ends.get(place) ?? -1) < 1) continue;
    cards += rect(area);
    ends.set(place, end);
  }
  return { frames, cards };
}

/** These steps alone, as one path that lies over the others. A block is marked at its head, a row of a "Set" card at its place. */
export function mapMarks(layout: Layout, scale: MapScale, ids: Iterable<string>): string {
  let path = "";
  for (const id of ids) {
    const box = layout.boxOf(id);
    if (!box) continue;
    const row = box.kind === "set" ? box.rows.find((one) => one.id === id) : undefined;
    const area = onMap(row ? { ...box, y: box.y + row.y, h: 26 } : box.kind === "frame" ? { ...box, h: box.head } : box, scale);
    // What is marked has to be found among a thousand others.
    path += rect({ ...area, h: Math.max(2, area.h - 0.8) });
  }
  return path;
}

/** How wide the strip at the left edge is in which a mark stands for what somebody else changed. */
const TICK = 4;

/** A mark at the left edge for each of these, at its height. The card itself keeps its colour: a change by others is nothing that is wrong. */
export function mapTicks(layout: Layout, { sy }: MapScale, ids: Iterable<string>): string {
  let path = "";
  for (const id of ids) {
    const box = layout.boxOf(id);
    if (box) path += rect({ x: 1, y: PAD + (box.y + (box.kind === "set" ? box.rows.find((one) => one.id === id)?.y ?? 0 : 0)) * sy, w: TICK, h: 3 });
  }
  return path;
}

/** The boxes in which something is left to do. A folded block says it for what is in it. */
export const mapToDo = (layout: Layout): string[] => layout.boxes.flatMap((box) => {
  if (box.kind === "set") return box.rows.flatMap((row) => (row.fix ? [row.id] : []));
  if (box.kind === "card" || box.kind === "frame") return box.fix || box.state === "unfinished" ? [box.id] : [];
  return box.kind === "folded" && (box.fix || box.sign) ? [box.id] : [];
});

interface Looking { y: number; zoom: number }

/** Where the window is on the strip. */
export function mapWindow({ y, zoom }: Looking, height: number, { sy, height: strip }: MapScale): { top: number; height: number } {
  const real = (height / zoom) * sy;
  const shown = Math.min(Math.max(real, LEAST), strip - 4);
  const top = PAD + (-y / zoom) * sy - (shown - real) / 2;
  return { top: Math.min(Math.max(top, 2), strip - 2 - shown), height: shown };
}

/** How far down one looks when the middle of the window is at this place of the strip. */
export const mapGoTo = (at: number, zoom: number, height: number, { sy }: MapScale): number => height / 2 - ((at - PAD) / sy) * zoom;

/** From here on the canvas is so small that one sees only a pattern. */
export const MAP_ZOOM = 0.5;
/** Less than this must be left for the steps. */
const NARROW = 400;

/**
 * Whether the strip is there: far away, and for a part that is higher than three windows. `had`: it was
 * there a moment ago. It stays a little longer then, so that it does not come and go with one block.
 */
export function hasMap(paper: { h: number }, window: { w: number; h: number }, zoom: number, had: boolean): boolean {
  if (window.w - MAP < NARROW || window.h < 200) return false;
  return paper.h > window.h * (had ? 2.5 : 3) || zoom <= MAP_ZOOM + 0.001;
}
