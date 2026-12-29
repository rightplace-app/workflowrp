/** More than 60 steps at once: each is a bar, a block a small frame. The largest drawing that fits side by side is taken. */
import { column, columnsOf, linesOf } from "./far.ts";
import type { Drawn, FarPicture, FarSection, FarStep } from "./far.ts";
import type { Measure } from "./types.ts";

/** Width and height of a bar, between two bars, between two columns. The last ones are for some thousand steps. */
const SIZES = [[104, 11, 5, 34], [94, 10, 5, 32], [86, 10, 4, 30], [78, 9, 4, 28], [70, 8, 4, 26], [62, 8, 3, 24], [54, 7, 3, 20], [46, 6, 3, 18], [40, 6, 3, 16], [34, 5, 3, 14], [28, 4, 2, 12], [24, 3, 2, 10]];

const TOP = 24, BOTTOM = 20, SIDE = 16;
/** The strip at the top of a block. */
const HEAD = 5;

function drawWith(sections: readonly FarSection[], window: { w: number; h: number }, measure: Measure, [least, high, gap, between]: readonly number[]): FarPicture {
  const most = least < 54 ? 112 : 220;
  const titleOf = ({ title, count }: FarSection) => Math.min(Math.ceil(measure(title, true)) + Math.ceil(measure(String(count), false)) + 34, most);
  // Where the titles are wider than the steps, the steps get their room: with two ways beside each other they are as wide as the title.
  const wide = Math.max(least, Math.round((Math.max(...sections.map(titleOf)) - 16) / 1.6) * Number(least < 54));
  const picture: FarPicture = { kind: "bars", w: 0, h: 0, boxes: [], rows: [], frames: [], labels: [], lines: "", tips: "" };
  const barOf = (id: string, w: number): Drawn => ({ w, h: high, first: id, put: (x, y) => void picture.rows.push({ id, x, y, w, h: high, head: false }) });
  const blockOf = (one: FarStep, room: number): Drawn => {
    const each = Math.max(8, one.ways.length < 2 ? room - 8 : Math.round(room * 0.72));
    const ways = one.ways.map((way) => column(way.steps.map((step) => drawnOf(step, each)), gap));
    const w = ways.reduce((sum, way) => sum + Math.max(way.w, each) + 4, 4);
    const h = high + ways.reduce((most, way) => Math.max(most, way.h), 0) + 9;
    return {
      w, h, first: one.id,
      put(x, y) {
        picture.frames.push({ x, y, w, h, depth: 1 });
        picture.rows.push({ id: one.id, x, y, w, h: HEAD, head: true });
        let left = x + 4;
        for (const way of ways) {
          way.put(left, y + high + 3, way.w);
          left += Math.max(way.w, each) + 4;
        }
      },
    };
  };
  const drawnOf = (one: FarStep, room: number): Drawn => (one.ways.length > 0 ? blockOf(one, room) : barOf(one.id, room));

  const drafts = sections.map((section) => ({ section, steps: section.steps.map((step) => drawnOf(step, wide)) }));
  const { standing, w, h } = columnsOf(drafts, window.h - TOP - BOTTOM, {
    step: gap, section: high < 5 ? 12 : 22, column: between, side: 16, head: 30, foot: 8,
    title: titleOf,
  }, false);
  const left = Math.max(SIDE, Math.round((window.w - w) / 2));
  for (const { section, goesOn, steps, x, y, w, h } of standing) {
    picture.boxes.push({ section, goesOn, first: steps.first, x: left + x, y: TOP + y, w, h });
    steps.put(left + x + 8, TOP + y + 30, steps.w);
  }
  return { ...picture, ...linesOf(picture.boxes, between, 24, 16), w: w + left + SIDE, h: h + TOP + BOTTOM };
}

export function farBars(sections: readonly FarSection[], window: { w: number; h: number }, measure: Measure): FarPicture {
  let narrow: FarPicture | null = null;
  let last: FarPicture | null = null;
  for (const size of SIZES) {
    last = drawWith(sections, window, measure, size);
    if (last.w > window.w) continue;
    if (last.h <= window.h) return last;
    // A single block can be higher than the window. Then one scrolls down, and not to the side.
    narrow ??= last;
  }
  return narrow ?? last!;
}
