/**
 * Where everything stands on the canvas. A list is a column, a block is a frame with its ways side by
 * side, and all of it is worked out from the inside to the outside: so nothing can lie over something else.
 * It is a plain function. It asks for the width of texts and for nothing else of the page.
 *
 * The sizes and the lines are those of the approved pictures (docs/node-editor-upgrade/mockup, the
 * functions `column`, `card`, `setCard` and `blockAt` of its script).
 */
import { listsOf, placeOfStep } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Unfinished } from "../state/types.ts";
import { columnOf } from "./blocks.ts";
import { rowOf, startCard } from "./cards.ts";
import { fixesOf } from "./fixes.ts";
import { keepIn, newMemory } from "./memory.ts";
import type { Memory } from "./memory.ts";
import { hiddenIn, runOf } from "./order.ts";
import { ADD, addBox, CARD, down, even, GAP, joint, NEAR } from "./paper.ts";
import type { Column, Paper } from "./paper.ts";
import type { Box, Layout, LayoutInput, Measure } from "./types.ts";

export { fixesOf } from "./fixes.ts";
export { boxesIn, nearestGap, spotOf } from "./find.ts";
export type { Spot } from "./find.ts";
export { measureInPage, plainMeasure, watchFont } from "./measure.ts";
export { readingOrder } from "./order.ts";

/** What was measured with a font is good as long as that font is used. */
const memories = new WeakMap<Measure, Memory>();

export function layoutPart(input: LayoutInput): Layout {
  const { ctx, measure } = input;
  const { script } = ctx;
  const part = script.parts.find((one) => one.id === input.part) ?? script.parts[0];
  let memory = memories.get(measure);
  if (!memory) memories.set(measure, (memory = newMemory()));
  const keep = keepIn(memory, ctx);
  const fixes = input.fixes ?? fixesOf(ctx);
  const unfinished = input.unfinished ?? [];
  const paper: Paper = {
    ctx, part, measure, keep, fixes, folds: input.folds ?? new Set(), chosen: new Set(input.chosen),
    locked: script.problems.some((problem) => problem.locks), signs: signsOf(ctx, fixes, unfinished),
    look: { hidden: hiddenIn(part), unfinished, adding: input.adding?.place ?? null, joins: (step) => rowOf(paper, step) !== null },
    boxes: [], lines: [], gaps: [],
  };

  const start = startCard(paper);
  const column = columnOf(paper, runOf(part.list, paper.look), CARD, 0);
  const width = even(Math.max(start.w, column.w));
  const middle = width / 2;
  start.draw(middle, 0);
  let y = start.h;
  if (!column.empty) {
    const top = y + (column.topIsWord ? NEAR : GAP);
    joint(paper, middle, y, top, { list: column.list, above: { id: part.id, at: null }, below: column.top }, CARD, column.topIsWord ? "line" : "arrow");
    column.draw(middle, top);
    y = top + column.h;
  }
  y = under(paper, column, middle, y);

  const { boxes, lines, gaps } = paper;
  let byId: Map<string, Box> | null = null;
  return { width, height: y, boxes, lines, gaps, boxOf: (id) => (byId ??= boxesById(boxes)).get(id) ?? null };
}

/** What stands under the last step of a part: the box to add one more. Behind a `return` there is only the place. */
function under(paper: Paper, column: Column, middle: number, y: number): number {
  const { bottom, list, ended } = column;
  if (bottom.at === null) return y;
  if (ended) {
    paper.gaps.push({ list, at: bottom.at, x: middle - CARD / 2, y, w: CARD, h: GAP, above: bottom.id, below: null });
    return y + GAP;
  }
  const top = y + (column.bottomIsWord ? NEAR : GAP);
  down(paper, middle, y, top, true, "line", null);
  addBox(paper, list, bottom.at, middle, top, CARD, 0);
  return top + ADD;
}

function boxesById(boxes: readonly Box[]): Map<string, Box> {
  const byId = new Map<string, Box>();
  for (const box of boxes) {
    if (box.kind === "set") for (const row of box.rows) byId.set(row.id, box);
    else if (box.kind === "section" ? !box.quiet : box.kind === "folded" ? !box.way : ["card", "frame", "way"].includes(box.kind)) byId.set(box.id, box);
  }
  return byId;
}

/** The blocks and lists around everything that is left to do. */
function signsOf({ script }: Ctx, fixes: ReadonlyMap<string, string>, unfinished: readonly Unfinished[]): Set<string> {
  const signs = new Set<string>();
  const goUp = (list: string | undefined) => {
    while (list !== undefined && !signs.has(list)) {
      signs.add(list);
      const up = listsOf(script).get(list)?.up;
      if (!up) return;
      signs.add(up.id);
      list = placeOfStep(script, up.id)?.list.id;
    }
  };
  for (const id of fixes.keys()) goUp(placeOfStep(script, id)?.list.id);
  for (const { place } of unfinished) goUp(place.list);
  return signs;
}
