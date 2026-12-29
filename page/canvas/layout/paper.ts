/**
 * What the parts of the layout share: the sizes, what a thing knows of itself before it has a place, and
 * how lines and places come on the paper.
 */
import type { Ctx } from "../model/sentence.ts";
import type { Part } from "../model/types.ts";
import type { Keep } from "./memory.ts";
import type { Look } from "./order.ts";
import type { Box, Gap, Line, Measure } from "./types.ts";

/** A card; a card in a block with three or more ways; a folded way. */
export const CARD = 300, NARROW = 240, SLIM = 180;
/** Between two things on a line: room for an arrow and a "+". Around a heading less. */
export const GAP = 32, NEAR = 20;
/** Around what stands in a frame, and between two ways. */
export const PAD = 12, BETWEEN = 12;
/** From the last step of a way to the line where the ways meet. */
export const OUT = 40;
/** A frame grows with its head up to here. */
export const WIDEST = 480;
/** The dashed "+ Add a step", the card in which one writes, the label of a way. */
export const ADD = 34, WRITE = 38, LABEL = 26;
/** A longer line than this with nothing on it is drawn thinner. */
export const LONG = 80;

/** The size of something, and how it is put on the paper: its middle, and its upper edge. */
export interface Sized {
  w: number;
  h: number;
  draw(middle: number, top: number): void;
}

/** What the end of a column is next to: its place, unless that has its gap somewhere else. */
export interface Edge { id: string | null; at: number | null; before?: string }

export interface Column extends Sized {
  list: string;
  /** Nothing stands in it. */
  empty: boolean;
  /** Its line ends somewhere in it. */
  ended: boolean;
  top: Edge;
  bottom: Edge;
  /** It begins or ends with a heading: words need less room above and below them than a card. */
  topIsWord: boolean;
  bottomIsWord: boolean;
}

export interface Paper {
  ctx: Ctx;
  part: Part;
  measure: Measure;
  keep: Keep;
  folds: ReadonlySet<string>;
  chosen: ReadonlySet<string>;
  /** The structure of the script is not certain: nothing is offered. */
  locked: boolean;
  fixes: ReadonlyMap<string, string>;
  /** Blocks and lists in which something is left to do. */
  signs: ReadonlySet<string>;
  look: Look;
  boxes: Box[];
  lines: Line[];
  gaps: Gap[];
}

export const even = (width: number): number => 2 * Math.ceil(width / 2);

/** A line straight down. */
export function down(paper: Paper, x: number, from: number, to: number, arrow: boolean, look: Line["look"], gap: number | null): void {
  if (to - from < 2) return;
  paper.lines.push({ d: `M${x} ${from}V${arrow ? to - 5 : to}`, arrow: arrow ? { x, y: to } : null, look, top: from, bottom: to, gap: arrow ? gap : null });
}

export function path(paper: Paper, d: string, look: Line["look"], top: number, bottom: number): void {
  paper.lines.push({ d, arrow: null, look, top, bottom, gap: null });
}

/** What is between two things: the place, when it is one of its own, and the line. */
export function joint(paper: Paper, x: number, from: number, to: number, { list, above, below }: { list: string; above: Edge; below: Edge }, W: number, line: "arrow" | "line" | "none"): void {
  const gap = below.at === null ? null : paper.gaps.push({ list, at: below.at, ...(below.before === undefined ? {} : { before: below.before }), x: x - W / 2, y: from, w: W, h: to - from, above: above.id, below: below.id }) - 1;
  if (line !== "none") down(paper, x, from, to, line === "arrow", "line", gap);
}

/** The place behind the last step of a way. */
export function lastPlace({ gaps }: Paper, { list, bottom }: Column, x: number, from: number, to: number, W: number): void {
  if (bottom.at !== null) gaps.push({ list, at: bottom.at, x: x - W / 2, y: from, w: W, h: to - from, above: bottom.id, below: null });
}

export function addBox({ boxes }: Paper, list: string, at: number, middle: number, y: number, W: number, depth: number): void {
  boxes.push({ kind: "add", id: list, x: middle - W / 2, y, w: W, h: ADD, depth, place: { list, at }, text: "Add a step" });
}
