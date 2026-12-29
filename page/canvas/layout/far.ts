/**
 * A whole part at once: its sections side by side, in the order in which one reads. Up to 60 steps every
 * step has its sentence (`far-rows.ts`), above that it is a bar (`far-bars.ts`). Here is what both share:
 * the sections with their steps, and how the sections stand in columns.
 *
 * Folded blocks are open here. This is the picture in which nothing is hidden.
 */
import type { Part, Step, Way } from "../model/types.ts";
import type { Unfinished } from "../state/types.ts";
import { hiddenIn, runOf } from "./order.ts";
import type { Look, Run } from "./order.ts";

/** With more steps than this there is no room for words. */
export const MOST_SENTENCES = 60;

export interface FarStep {
  id: string;
  /** One of the two is there. */
  step: Step | null;
  draft: Unfinished | null;
  ways: { way: Way | null; steps: FarStep[] }[];
}

export interface FarSection {
  /** The heading; `null` for the steps before the first one. */
  id: string | null;
  title: string;
  /** How many steps, those in blocks too. */
  count: number;
  steps: FarStep[];
}

const countOf = (steps: readonly FarStep[]): number => steps.reduce((sum, one) => sum + 1 + one.ways.reduce((inside, way) => inside + countOf(way.steps), 0), 0);

/** `name`: what the part is called. It stands above the steps when there is no heading at all. */
export function farSections(part: Part, unfinished: readonly Unfinished[], name: string): FarSection[] {
  const look: Look = { hidden: hiddenIn(part), unfinished, adding: null, joins: () => false };
  const stepsOf = ({ pieces }: Run): FarStep[] => pieces.flatMap((piece): FarStep[] => {
    if (piece.kind === "draft") return [{ id: piece.draft.id, step: null, draft: piece.draft, ways: piece.inside ? [{ way: null, steps: stepsOf(piece.inside) }] : [] }];
    if (piece.kind !== "step") return [];
    return [{ id: piece.step.id, step: piece.step, draft: null, ways: piece.step.ways.map((way) => ({ way, steps: stepsOf(runOf(way.list, look)) })) }];
  });
  const run = runOf(part.list, look);
  const sections: FarSection[] = [{ id: null, title: "", count: 0, steps: [] }];
  let from = 0;
  const close = (to: number) => {
    const last = sections[sections.length - 1];
    last.steps = stepsOf({ ...run, pieces: run.pieces.slice(from, to) });
    last.count = countOf(last.steps);
  };
  run.pieces.forEach((piece, index) => {
    if (piece.kind !== "section") return;
    close(index);
    from = index + 1;
    sections.push({ id: piece.section.id, title: piece.section.text, count: 0, steps: [] });
  });
  close(run.pieces.length);
  sections[0].title = sections.length > 1 ? "First steps" : name;
  return sections[0].steps.length > 0 || sections.length === 1 ? sections : sections.slice(1);
}

/* -------------------------------------------------------------- the picture */

export interface Area { x: number; y: number; w: number; h: number }

export interface FarRow extends Area {
  id: string;
  /** The head of a block. */
  head: boolean;
  /** In the picture with sentences. */
  text?: string;
  icon?: string;
}

export interface FarBox extends Area {
  section: FarSection;
  /** The section did not fit into one column. This is not its first piece. */
  goesOn: boolean;
  /** The first step in it. */
  first: string | null;
}

export interface FarPicture {
  kind: "rows" | "bars";
  w: number;
  h: number;
  boxes: FarBox[];
  rows: FarRow[];
  frames: (Area & { depth: number })[];
  /** "Then", "Otherwise", above the ways of a block. */
  labels: { x: number; y: number; w: number; text: string }[];
  /** From section to section. */
  lines: string;
  tips: string;
}

/** Some steps with a size. `put` draws them with their corner here, so wide. */
export interface Drawn {
  w: number;
  h: number;
  first: string | null;
  put(x: number, y: number, w: number): void;
}

/** One below the other. */
export function column(all: readonly Drawn[], gap: number): Drawn {
  const h = all.reduce((sum, one) => sum + one.h + gap, all.length > 0 ? -gap : 0);
  return {
    w: all.reduce((most, one) => Math.max(most, one.w), 0), h, first: all[0]?.first ?? null,
    put(x, y, w) {
      let top = y;
      for (const one of all) {
        one.put(x, top, w);
        top += one.h + gap;
      }
    },
  };
}

/** What a section is made of, before it has a place. */
export interface Draft { section: FarSection; steps: Drawn[] }

export interface Sizes {
  /** Between two steps, two sections, two columns. */
  step: number;
  section: number;
  column: number;
  /** Around the steps of a section: left and right together, above, below. */
  side: number;
  head: number;
  foot: number;
  /** How wide the title of a section makes it, at least. */
  title(section: FarSection): number;
}

export interface Standing { section: FarSection; goesOn: boolean; steps: Drawn; column: number; x: number; y: number; w: number; h: number }

/**
 * The sections in columns that are so high. One that is higher than a column goes on in the next one: it
 * is cut between two steps, never in a block. `same`: all sections of a column are as wide as the widest.
 */
export function columnsOf(drafts: readonly Draft[], high: number, sizes: Sizes, same: boolean): { standing: Standing[]; w: number; h: number } {
  const standing: Standing[] = [];
  let [at, y] = [0, 0];
  const place = (section: FarSection, steps: Drawn[], goesOn: boolean) => {
    const drawn = column(steps, sizes.step);
    const h = drawn.h + sizes.head + sizes.foot;
    standing.push({ section, goesOn, steps: drawn, column: at, x: 0, y, w: Math.max(drawn.w + sizes.side, sizes.title(section)), h });
    y += h + sizes.section;
  };
  const next = () => {
    if (y > 0) at++;
    y = 0;
  };
  for (const { section, steps } of drafts) {
    const whole = column(steps, sizes.step).h + sizes.head + sizes.foot;
    if (y > 0 && y + whole > high) {
      // A section that needs more than one column in any case begins where there is still room for some of it.
      if (whole <= high || high - y < sizes.head + sizes.foot + (steps[0]?.h ?? 0) * 3) next();
    }
    let rest = steps;
    let goesOn = false;
    for (;;) {
      let count = 0;
      let h = sizes.head + sizes.foot - sizes.step;
      while (count < rest.length && (count === 0 || y + h + sizes.step + rest[count].h <= high)) h += sizes.step + rest[count++].h;
      place(section, rest.slice(0, count), goesOn);
      rest = rest.slice(count);
      if (rest.length === 0) break;
      goesOn = true;
      next();
    }
  }
  let x = 0;
  for (let column = 0; column <= at; column++) {
    const here = standing.filter((one) => one.column === column);
    const w = here.reduce((most, one) => Math.max(most, one.w), 0);
    for (const one of here) {
      one.x = x;
      if (same) one.w = w;
    }
    x += w + sizes.column;
  }
  return { standing, w: Math.max(0, x - sizes.column), h: standing.reduce((most, one) => Math.max(most, one.y + one.h), 0) };
}

/** Lines with an arrow from each section to the next: straight down, or around into the next column. `from`: how far from the left edge they begin, `into`: how far below the upper one they arrive. */
export function linesOf(boxes: readonly Area[], gap: number, from: number, into: number): { lines: string; tips: string } {
  let [lines, tips] = ["", ""];
  boxes.forEach((box, index) => {
    const next = boxes[index + 1] as Area | undefined;
    if (!next) return;
    const [x, y] = [box.x + from, box.y + box.h];
    if (next.x === box.x) {
      lines += `M${x} ${y}V${next.y - 5}`;
      tips += `M${x - 4} ${next.y - 6}h8l-4 6z`;
      return;
    }
    const [middle, end] = [next.x - gap / 2, next.y + into];
    lines += `M${x} ${y}v4q0 8 8 8H${middle - 6}q6 0 6 -6V${end + 6}q0 -6 6 -6H${next.x - 5}`;
    tips += `M${next.x - 6} ${end - 4}v8l6 -4z`;
  });
  return { lines, tips };
}

/** The step at this place, as near as a finger or a pointer can tell. The inside of a block that is no step belongs to the block. */
export function farStepAt({ rows, frames }: FarPicture, x: number, y: number): string | null {
  const near = 2;
  const isIn = (area: Area, more: number) => x >= area.x - more && x <= area.x + area.w + more && y >= area.y - more && y <= area.y + area.h + more;
  const hit = rows.find((row) => isIn(row, 0)) ?? rows.find((row) => isIn(row, near));
  if (hit) return hit.id;
  const frame = frames.findLast((one) => isIn(one, 0));
  return (frame && rows.find((row) => row.head && row.x <= frame.x + 1 && row.y <= frame.y + 1 && row.x >= frame.x && row.y >= frame.y)?.id) ?? null;
}
