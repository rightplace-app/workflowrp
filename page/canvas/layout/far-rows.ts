/** Up to 60 steps at once: every step with its sentence. */
import { waySentence, say } from "../model/sentence.ts";
import type { Ctx } from "../model/sentence.ts";
import { column, columnsOf, linesOf } from "./far.ts";
import type { Drawn, FarPicture, FarSection, FarStep } from "./far.ts";
import { shortDraft, shortWords } from "./far-short.ts";
import type { Measure } from "./types.ts";

const ROW = 22, GAP = 3;
/** How wide a line may be: whole sentences where there is room, shorter ones when all steps fit into the window that way. */
const WIDTHS = [360, 300, 240];
/** When they fit in no way, one scrolls down, and the lines are as wide as this. */
const USUAL = 300;
const HEAD = 25, LABEL = 22, BETWEEN = 8;
const COLUMNS = 38, SECTIONS = 26, TOP = 30, SIDE = 24;

const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);

export function farRows(sections: readonly FarSection[], ctx: Ctx, window: { w: number; h: number }, measure: Measure): FarPicture {
  const picture: FarPicture = { kind: "rows", w: 0, h: 0, boxes: [], rows: [], frames: [], labels: [], lines: "", tips: "" };
  const wordsOf = ({ step, draft }: FarStep) => (step ? shortWords(step, ctx) : shortDraft(draft!, ctx));
  const rowOf = (one: FarStep, most: number): Drawn => {
    const { text, icon } = wordsOf(one);
    return { w: Math.min(most, Math.ceil(measure(text, false)) + 40), h: ROW, first: one.id, put: (x, y, w) => void picture.rows.push({ id: one.id, x, y, w, h: ROW, head: false, text, icon }) };
  };
  const blockOf = (one: FarStep, depth: number, most: number): Drawn => {
    const { text, icon } = wordsOf(one);
    const ways = one.ways.map((way) => column(way.steps.map((step) => drawnOf(step, depth + 1, most)), GAP));
    const labels = one.ways.map(({ way }) => (way && one.step && one.ways.length > 1 ? say(waySentence(one.step, way, ctx)) : ""));
    const hasLabels = labels.some((label) => label !== "");
    // An empty way still has its label.
    const wides = ways.map((way, index) => Math.max(way.w, 60, labels[index] ? Math.min(140, Math.ceil(measure(labels[index], false)) + 10) : 0));
    const inner = wides.reduce((sum, w) => sum + w, 0) + BETWEEN * (ways.length - 1);
    const own = Math.max(inner, Math.min(most, Math.ceil(measure(text, true)) + 44)) + 16;
    const top = HEAD + (hasLabels ? LABEL : 4);
    const h = top + ways.reduce((high, way) => Math.max(high, way.h), 0) + 8;
    return {
      w: own, h, first: one.id,
      put(x, y, w) {
        picture.frames.push({ x, y, w, h, depth });
        picture.rows.push({ id: one.id, x: x + 1, y: y + 1, w: w - 2, h: ROW, head: true, text, icon });
        const more = (w - 16 - inner) / ways.length;
        let left = x + 8;
        ways.forEach((way, index) => {
          const wide = wides[index] + more;
          if (labels[index]) picture.labels.push({ x: left + 4, y: y + HEAD + 1, w: wide - 8, text: labels[index] });
          way.put(left, y + top, wide);
          left += wide + BETWEEN;
        });
      },
    };
  };
  const drawnOf = (one: FarStep, depth: number, most: number): Drawn => (one.ways.length > 0 ? blockOf(one, depth, most) : rowOf(one, most));

  const room = { w: window.w - 2 * SIDE, h: window.h - TOP - 60 };
  /** The lowest columns that still stand side by side. Only what is higher than the window is cut, or goes on below it. */
  const arranged = (most: number) => {
    const drafts = sections.map((section) => ({ section, steps: section.steps.map((step) => drawnOf(step, 2, most)) }));
    const sizes = {
      step: GAP, section: SECTIONS, column: COLUMNS, side: 20, head: 34, foot: 10,
      title: ({ title, count }: FarSection) => Math.min(most + 20, Math.ceil(measure(title, true) + measure(nSteps(count), false)) + 36),
    };
    const tallest = Math.max(...drafts.map(({ steps }) => column(steps, GAP).h + 44));
    let high = Math.min(tallest, Math.max(200, room.h));
    let all = columnsOf(drafts, high, sizes, true);
    while (all.w > room.w && all.standing.some((one) => one.column > 0)) all = columnsOf(drafts, (high += 20), sizes, true);
    return all;
  };
  const found = WIDTHS.map(arranged).find((all) => all.w <= room.w && all.h <= room.h) ?? arranged(USUAL);

  const left = Math.max(SIDE, Math.round((window.w - found.w) / 2));
  const top = Math.round(Math.max(TOP, Math.min(150, (window.h - found.h) * 0.3)));
  for (const { section, goesOn, steps, x, y, w, h } of found.standing) {
    picture.boxes.push({ section, goesOn, first: steps.first, x: left + x, y: top + y, w, h });
    steps.put(left + x + 10, top + y + 34, w - 20);
  }
  return { ...picture, ...linesOf(picture.boxes, COLUMNS, 26, 17), w: found.w + left + SIDE, h: found.h + top + 60 };
}
