/**
 * Columns and frames. A list is a column, a block is a frame with its ways side by side: each holds the
 * other, so they stand in one file.
 */
import type { CatalogStep } from "../model/catalog.ts";
import { countSteps } from "../model/read.ts";
import { blockWords, draftSentence, foldedSentence, sentence, waySentence } from "../model/sentence.ts";
import type { Atom } from "../model/sentence.ts";
import type { Step, Way } from "../model/types.ts";
import type { Unfinished } from "../state/types.ts";
import { MOST_VALUES, putCard, setCard, stateOf, stepCard } from "./cards.ts";
import { aboutOf, keyOf, noteOf, titleOf } from "./memory.ts";
import { endsLine, isEnded, runOf } from "./order.ts";
import type { Piece, Run } from "./order.ts";
import { ADD, addBox, BETWEEN, down, even, GAP, joint, LABEL, lastPlace, LONG, NARROW, NEAR, OUT, PAD, path, SLIM, WIDEST, WRITE } from "./paper.ts";
import type { Column, Edge, Paper, Sized } from "./paper.ts";
import { cardShape, headRoom, headSaid, headShape } from "./shapes.ts";
import type { HeadSaid } from "./shapes.ts";
import type { FootBox, FrameBox, Measure, Word } from "./types.ts";
import { cutText, cutTo, labelShape, LINE, widthOf, wordsOf, wrapText } from "./wrap.ts";

const firstId = (piece: Piece): string | null =>
  piece.kind === "step" ? piece.step.id : piece.kind === "set" ? piece.steps[0].id : piece.kind === "section" ? piece.section.id : piece.kind === "draft" ? piece.draft.id : null;
const lastId = (piece: Piece): string | null => (piece.kind === "set" ? piece.steps[piece.steps.length - 1].id : piece.kind === "stop" ? piece.after : firstId(piece));

const isWord = (piece: Piece): boolean => piece.kind === "section" || piece.kind === "stop";

/** The place above a piece. What is not in the script yet stands at the place of the step below it, so its own name says that this one is above it. */
const above = (piece: Piece): Edge => ({
  id: firstId(piece), at: piece.kind === "write" || piece.kind === "stop" ? null : piece.at,
  ...(piece.kind === "draft" && !piece.inside ? { before: piece.draft.id } : {}),
});

export function columnOf(paper: Paper, run: Run, W: number, depth: number): Column {
  const { pieces, list } = run;
  const sized = pieces.map((piece) => pieceOf(paper, piece, run, W, depth));
  const tops: number[] = [];
  let h = 0;
  let w = W;
  pieces.forEach((piece, index) => {
    if (index > 0) h += isWord(piece) || isWord(pieces[index - 1]) ? NEAR : GAP;
    tops.push(h);
    h += sized[index].h;
    w = Math.max(w, sized[index].w);
  });
  const first = pieces[0] as Piece | undefined;
  const last = pieces.at(-1);
  return {
    w, h, list, empty: pieces.length === 0, ended: isEnded(run),
    topIsWord: first !== undefined && isWord(first), bottomIsWord: last !== undefined && isWord(last),
    top: first && !run.part ? above(first) : { id: first ? firstId(first) : null, at: null },
    bottom: { id: last ? lastId(last) : null, at: run.part || last?.kind === "write" ? null : run.end },
    draw(middle, top) {
      pieces.forEach((piece, index) => {
        const y = top + tops[index];
        sized[index].draw(middle, y);
        const next = pieces[index + 1] as Piece | undefined;
        if (!next) return;
        const stops = (piece.kind === "step" && endsLine(piece.step)) || piece.kind === "stop" || next.kind === "stop";
        joint(
          paper, middle, y + sized[index].h, top + tops[index + 1],
          { list, above: { id: lastId(piece), at: null }, below: piece.kind === "write" ? { id: firstId(next), at: null } : above(next) },
          W, stops ? "none" : isWord(next) ? "line" : "arrow",
        );
      });
    },
  };
}

function pieceOf(paper: Paper, piece: Piece, run: Run, W: number, depth: number): Sized {
  const { boxes, measure } = paper;
  switch (piece.kind) {
    // "At the same time" with no lane yet is a card like any other.
    case "step": return piece.step.ways.length > 0 ? blockOf(paper, piece.step, W, depth, piece.never) : stepCard(paper, piece.step, W, depth, piece.never);
    case "set": return piece.steps.length > 1 ? setCard(paper, piece.steps, piece.at, run.list, W, depth, piece.never) : stepCard(paper, piece.steps[0], W, depth, piece.never);
    case "draft": return draftOf(paper, piece.draft, piece.inside, W, depth, piece.never);
    case "write": return { w: W, h: WRITE, draw: (middle, y) => void boxes.push({ kind: "write", id: "write", x: middle - W / 2, y, w: W, h: WRITE, depth, place: { list: run.list, at: piece.at } }) };
    case "section": case "stop": {
      const quiet = piece.kind === "stop";
      const all = quiet ? "Never reached" : piece.section.text.replace(/\s+/g, " ").trim();
      // In a way a heading is not wider than the steps: it would push the other ways aside.
      const most = depth === 0 ? WIDEST : W;
      const text = measure(all, !quiet) > most ? cutText(all, most, !quiet, measure) : all;
      const w = even(measure(text, !quiet));
      const id = quiet ? piece.after : piece.section.id;
      return { w, h: LINE, draw: (middle, y) => void boxes.push({ kind: "section", id, x: middle - w / 2, y, w, h: LINE, depth, text, ...(text === all ? {} : { full: all }), ...(quiet ? { quiet } : {}) }) };
    }
  }
}

/* ------------------------------------------------------------------- blocks */

/** What the frame of a block needs to know; the same for a block of the script and for one that is not finished. */
interface Block {
  id: string;
  step: Step | null;
  icon: string;
  state: FrameBox["state"];
  head: HeadSaid;
  fix: string | null;
  /** The steps in it, those deeper inside too. */
  count: number;
  sign: boolean;
  lanes: Lane[];
  /** "Next $order", in one line. */
  foot: Word[] | null;
  /** All ways run: a bar that splits, not a line. */
  bar: boolean;
  /** What a chosen block offers at the end of its split. */
  offer: "Way" | "Lane" | null;
  never: boolean;
}

interface Lane {
  id: string;
  way: Way | null;
  /** What stands on its line; empty for the only way of a block. */
  label: Atom[];
  run: Run;
  folded: boolean;
  /** Only if the first way fails. */
  dash: boolean;
}

/** What a block says, whatever is in it. */
interface BlockSaid { icon: string; head: HeadSaid; foot: Word[] | null; labels: Atom[][] }

/** A result has no line of its own on a frame. It is told as on the label of a lane: ", gives $total". */
const withResult = (atoms: Atom[], result: Atom | null): Atom[] => (result ? [...atoms, { t: "w", s: ", gives" }, result] : atoms);

function saidBy({ ctx, measure, keep }: Paper, step: Step): BlockSaid {
  return keep(`block\u0001${keyOf(ctx.script, step)}`, () => {
    const { atoms, icon, rows = [], foot, result } = sentence(step, ctx);
    return {
      icon, head: headSaid(withResult(atoms, result), titleOf(step), noteOf(ctx.script, step), rows, measure),
      foot: foot ? wordsOf(foot, measure) : null, labels: step.ways.map((way) => waySentence(step, way, ctx)),
    };
  });
}

function blockOf(paper: Paper, step: Step, W: number, depth: number, never: boolean): Sized {
  if (paper.folds.has(step.id)) return foldedBlock(paper, step, W, depth, never);
  const { icon, head, foot, labels } = saidBy(paper, step);
  const several = step.ways.length > 1;
  return frame(paper, {
    id: step.id, step, icon, head, foot, never, state: stateOf(step, never), fix: paper.fixes.get(step.id) ?? null,
    count: step.ways.reduce((sum, way) => sum + countSteps(way.list), 0), sign: paper.signs.has(step.id),
    lanes: step.ways.map((way, index) => ({ id: way.id, way, label: labels[index], run: runOf(way.list, paper.look, never), folded: several && paper.folds.has(way.id), dash: way.kind === "catch" && several })),
    bar: step.kind === "together", offer: step.kind === "if" ? "Way" : step.kind === "together" ? "Lane" : null,
  }, W, depth);
}

/** A step that is not in the script yet: a dashed card, or a dashed frame round what it will hold. */
function draftOf(paper: Paper, draft: Unfinished, inside: Run | null, W: number, depth: number, never: boolean): Sized {
  const { ctx, measure, look } = paper;
  const entry: CatalogStep | undefined = ctx.catalog.byId.get(draft.entry);
  const { atoms, icon, result, own }: ReturnType<typeof draftSentence> = entry ? draftSentence(entry, draft.values, draft.result) : { atoms: [{ t: "b", s: draft.entry }], icon: "Box", result: null };
  if (!entry?.block && !inside) {
    return putCard(paper, draft.id, null, cardShape({ icon, atoms, result, title: null, note: "", most: MOST_VALUES, shape: own ? "own" : "step" }, W, "unfinished", null, measure), "unfinished", W, depth);
  }
  const run = inside ?? runOf({ id: draft.id, items: [] }, look, never);
  return frame(paper, {
    id: draft.id, step: null, icon, head: headSaid(withResult([...atoms], result), null, "", [], measure), never, state: "unfinished", fix: null,
    count: stepsIn(run), sign: isLeft(paper, run), foot: footOf(draft, measure),
    lanes: [{ id: draft.id, way: null, label: [], run, folded: false, dash: false }], bar: false, offer: null,
  }, W, depth);
}

/** The words at the end of a loop that is not finished: its item may have no name yet. */
function footOf({ entry, values }: Unfinished, measure: Measure): Word[] | null {
  const item = (values.item ?? values.name ?? "").trim();
  const next: Atom[] = [{ t: "w", s: "Next" }, { t: "n", s: item }];
  const foot: Atom[] | null = entry === "for" || entry === "count" ? (item ? next : [{ t: "w", s: "Next one" }]) : entry === "repeat" ? [{ t: "w", s: "Next round" }] : entry === "while" ? [{ t: "w", s: "Check again" }] : null;
  return foot && wordsOf(foot, measure);
}

const inPieces = (run: Run): Step[] => run.pieces.flatMap((piece) => (piece.kind === "step" ? [piece.step] : piece.kind === "set" ? piece.steps : []));
const deeper = (run: Run): Run[] => run.pieces.flatMap((piece) => (piece.kind === "draft" && piece.inside ? [piece.inside] : []));

function stepsIn(run: Run): number {
  const own = inPieces(run).reduce((sum, step) => sum + 1 + step.ways.reduce((inner, way) => inner + countSteps(way.list), 0), 0);
  return deeper(run).reduce((sum, inner) => sum + stepsIn(inner), own);
}

const isLeft = (paper: Paper, run: Run): boolean => run.pieces.some((piece) => piece.kind === "draft") || inPieces(run).some((step) => paper.fixes.has(step.id) || paper.signs.has(step.id));

const nSteps = (count: number): string => (count === 0 ? "" : count === 1 ? "1 step" : `${count} steps`);

/** Kept free at the right of a head: the count, the menu, the arrow to fold, the sign that something is left to do. */
const FOLD = 44, DOTS = 26, SIGN = 20;

/** So many lines of what a folded block is for. The rest is in its tooltip and in the panel. */
const ABOUT = 5;

/** Each line the person wrote begins on a line of its own. "…" when not all of them have room. */
function linesOf(text: string, width: number, most: number, measure: Measure): string[] {
  const all: string[] = [];
  for (const line of text.split("\n").filter((one) => one.trim() !== "")) {
    if (all.length === most) {
      all[most - 1] = all[most - 1].endsWith("…") ? all[most - 1] : `${all[most - 1]} …`;
      break;
    }
    all.push(...wrapText(line, width, most - all.length, measure));
  }
  return all;
}

function foldedBlock(paper: Paper, step: Step, W: number, depth: number, never: boolean): Sized {
  const { ctx, measure, fixes, signs, keep } = paper;
  const state = stateOf(step, never);
  const fix = fixes.get(step.id) ?? null;
  const sign = signs.has(step.id);
  // Its words speak of all that is in it, so all of its text says whether they are still right.
  const said = aboutOf(step);
  const { shape, about, words, icon, h } = keep(["folded", W, sign, fix ?? "", said, keyOf(ctx.script, step), ctx.script.text.slice(step.lines.from, step.lines.to)].join("\u0001"), () => {
    const { icon, rows = [] } = sentence(step, ctx);
    const inside = foldedSentence(step, ctx);
    const shape = headShape(headSaid(inside.atoms, titleOf(step), "", rows, measure), W, 36 + DOTS + (sign ? SIGN : 0), fix, false, measure);
    const lines = wrapText(inside.words, W - 52, 2, measure);
    // What follows stands close to the sentence, where the head would have its lower edge.
    const end = shape.h - 7;
    const about = said === "" ? null : { y: end + 3, lines: linesOf(said, W - 52, ABOUT, measure), full: said };
    const y = about ? about.y + about.lines.length * 18 + 4 : end + 1;
    return { icon, shape, about, words: { x: 40, y, lines, full: inside.words }, h: y + lines.length * 18 + 9 };
  });
  return {
    // Two edges below it say that there is more.
    w: W, h: h + 8,
    draw: (middle, y) => void paper.boxes.push({ kind: "folded", id: step.id, step, way: null, icon, state, x: middle - W / 2, y, w: W, h, depth, lines: shape.lines, rails: shape.rails, about, words, fix: shape.fix, sign }),
  };
}

function foldedWay(paper: Paper, block: Block, way: Way, ended: boolean, W: number, depth: number): Column {
  const { ctx, measure, signs } = paper;
  const full = blockWords(way, ctx);
  const sign = signs.has(way.list.id);
  const lines = wrapText(full, W - 34 - (sign ? SIGN : 0), 2, measure);
  const h = lines.length * 18 + 16;
  return {
    w: W, h: h + 5, list: way.list.id, empty: false, ended, top: { id: null, at: null }, bottom: { id: null, at: null }, topIsWord: false, bottomIsWord: false,
    draw: (middle, y) => void paper.boxes.push({
      kind: "folded", id: way.id, step: block.step, way, icon: "", state: block.state === "unfinished" ? "" : block.state, x: middle - W / 2, y, w: W, h, depth,
      lines: [], rails: [], about: null, words: { x: 12, y: 7, lines, full }, fix: null, sign,
    }),
  };
}

function frame(paper: Paper, block: Block, W: number, depth: number): Sized {
  const { measure, boxes } = paper;
  const { id, step, head, lanes, bar, foot } = block;
  const cards = lanes.length > 2 ? NARROW : W;
  const slim = Math.min(cards, SLIM);
  const ways = lanes.map((lane) => {
    const column = lane.folded && lane.way ? foldedWay(paper, block, lane.way, isEnded(lane.run), slim, depth + 1) : columnOf(paper, lane.run, cards, depth + 1);
    // A way makes room for the tests on its label. Folded it says the same, in the same lines.
    const label = lane.label.length > 0 ? labelShape(lane.label, cards - 40, WIDEST - 40, 10, 1, measure) : null;
    const labelW = label ? even(label.w + 38) : 0;
    return { lane, column, label, w: Math.max(column.w, labelW), h: column.empty ? ADD : column.h, labelW, labelH: label ? label.h + 4 : 0 };
  });
  const split = lanes.length > 1 || ways.some((way) => way.label !== null);
  const count = nSteps(block.count);
  const right = (count ? measure(count, false) + 8 : 0) + FOLD + DOTS + (block.sign ? SIGN : 0);
  const inner = ways.reduce((sum, way) => sum + way.w, BETWEEN * (ways.length - 1));
  // A frame grows with its head, so that no test and no sentence is broken in two.
  const w = even(Math.max(inner + 2 * PAD, Math.min(WIDEST, headRoom(head, right, measure))));
  const shape = headShape(head, w, right, block.fix, true, measure);
  const hh = shape.h;
  const labelTop = hh + LINE;
  const top = split ? labelTop + Math.max(...ways.map((way) => way.labelH)) + GAP + 2 : hh + GAP;
  const ih = Math.max(...ways.map((way) => way.h));
  const ended = ways.every((way) => way.column.ended);
  const meet = top + ih + OUT;
  const h = split ? meet + PAD : foot ? top + ih + GAP + LABEL + PAD : top + ih + (ended ? 14 : ways[0].column.empty ? 16 : GAP);

  /** The box in an empty way, or the steps in it. */
  const fill = ({ column, lane }: (typeof ways)[number], x: number, y: number) => {
    if (column.empty) addBox(paper, column.list, lane.run.end, x, y, cards, depth + 1);
    else column.draw(x, y);
  };
  const before = (column: Column) => ({ list: column.list, above: { id: null, at: null }, below: column.top });

  /** One way: straight down through the frame. */
  const drawOne = (middle: number, y0: number) => {
    const [way] = ways;
    const { column } = way;
    joint(paper, middle, y0 + hh, y0 + top, before(column), cards, "arrow");
    fill(way, middle, y0 + top);
    const end = y0 + top + way.h;
    const until = foot ? end + GAP : y0 + h;
    if (!column.ended) down(paper, middle, end, until, foot !== null, "line", foot && !column.empty && column.bottom.at !== null ? paper.gaps.length : null);
    if (!column.empty) lastPlace(paper, column, middle, end, until, cards);
    if (foot) boxes.push(footBox(id, foot, middle, until, w - 2 * PAD, depth + 1, measure));
  };

  /** Several ways: a line or a bar that splits, and where they meet again. */
  const drawAll = (middle: number, y0: number) => {
    let left = middle - inner / 2;
    const at = ways.map((way) => {
      const x = left + way.w / 2;
      left += way.w + BETWEEN;
      return x;
    });
    const last = ways.length - 1;
    const forkY = y0 + hh + 10;
    const meetY = y0 + meet;
    down(paper, middle, y0 + hh, forkY, false, "line", null);
    if (bar) for (const y of [forkY, meetY]) path(paper, `M${at[0] - 14} ${y}H${at[last] + 14}`, "bar", y, y);
    ways.forEach((way, index) => {
      const { column, lane, label, labelW, labelH } = way;
      const x = at[index];
      const side = Math.sign(x - middle);
      const round = Math.min(8, Math.abs(x - middle));
      const straight = bar || side === 0;
      const look = lane.dash ? "dash" : "line";
      const labelY = y0 + labelTop;
      path(paper, straight ? `M${x} ${forkY}V${labelY}` : `M${middle} ${forkY}H${x - side * round}Q${x} ${forkY} ${x} ${forkY + round}V${labelY}`, look, forkY, labelY);
      if (label) {
        boxes.push({
          kind: "way", id: lane.id, step, way: lane.way, x: x - labelW / 2, y: labelY, w: labelW, h: labelH, depth: depth + 1, folded: lane.folded, room: way.w, note: lane.way?.note?.text ?? "",
          lines: label.lines, rails: label.rails, ...(label.full === undefined ? {} : { full: label.full }),
        });
      }
      const stepsY = y0 + top;
      const gap = column.top.at === null ? null : paper.gaps.push({ list: column.list, at: column.top.at, ...(column.top.before === undefined ? {} : { before: column.top.before }), x: x - cards / 2, y: labelY + labelH, w: cards, h: stepsY - labelY - labelH, above: null, below: column.top.id }) - 1;
      down(paper, x, labelY + labelH, stepsY, true, look, gap);
      fill(way, x, stepsY);
      const end = stepsY + way.h;
      // The "+" at the end of a way stands on the straight part, close to its last step.
      if (!column.empty) lastPlace(paper, column, x, end, end + GAP, cards);
      if (column.ended) return;
      const out = meetY - end > LONG ? (lane.dash ? "soft-dash" : "soft") : look;
      path(paper, straight ? `M${x} ${end}V${meetY}` : `M${x} ${end}V${meetY - round}Q${x} ${meetY} ${x - side * round} ${meetY}H${middle}`, out, end, meetY);
    });
    if (block.offer && step && !paper.locked && paper.chosen.has(id)) {
      const from = at[last] + ways[last].labelW / 2 + 10;
      const room = middle + w / 2 - 8 - from;
      const wide = room >= 66 ? 64 : room >= 30 ? 28 : 0;
      if (wide > 0) {
        const x = from + (wide > 30 ? Math.min(12, (room - wide) / 2) : 0);
        const to = x + wide / 2;
        const labelY = y0 + labelTop;
        path(paper, bar ? `M${at[last] + 14} ${forkY}H${to}V${labelY}` : `M${at[last] + 4} ${forkY}H${to - 8}Q${to} ${forkY} ${to} ${forkY + 8}V${labelY}`, "soft-dash", forkY, labelY);
        boxes.push({ kind: "more", id, step, x, y: labelY, w: wide, h: LABEL, depth: depth + 1, text: wide > 30 ? block.offer : "" });
      }
    }
    if (!ended) down(paper, middle, meetY, y0 + h, false, "line", null);
  };

  return {
    w, h,
    draw(middle, y) {
      boxes.push({ kind: "frame", id, step, icon: block.icon, state: block.state, x: middle - w / 2, y, w, h, depth, head: hh, lines: shape.lines, rails: shape.rails, note: shape.note, fix: shape.fix, count, sign: block.sign });
      if (split) drawAll(middle, y);
      else drawOne(middle, y);
    },
  };
}

/** The arrow that turns back stands before its words. */
function footBox(id: string, words: readonly Word[], middle: number, y: number, most: number, depth: number, measure: Measure): FootBox {
  const room = most - 46;
  const last = words[words.length - 1];
  const before = words.slice(0, -1);
  const shown = widthOf(words) <= room ? [...words] : [...before, cutTo(last, Math.max(20, room - widthOf(before) - 4), measure)];
  const w = even(widthOf(shown) + 46);
  return { kind: "foot", id, x: middle - w / 2, y, w, h: LABEL, depth, lines: [{ x: 34, y: 1, words: shown }] };
}
