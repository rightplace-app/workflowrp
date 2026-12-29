/** The cards: a step, some "Set" steps together, and the start of a part. */
import { usersOf } from "../model/names.ts";
import { partSentence, sentence } from "../model/sentence.ts";
import type { Ctx, Row } from "../model/sentence.ts";
import type { Step } from "../model/types.ts";
import { keyOf, noteOf, titleOf } from "./memory.ts";
import { isOff } from "../model/off.ts";
import { CARD } from "./paper.ts";
import type { Paper, Sized } from "./paper.ts";
import { cardShape, RIGHT, setShape, TEXT } from "./shapes.ts";
import type { CardShape, Said } from "./shapes.ts";
import type { CardBox, Word } from "./types.ts";
import { cutTo, wordsOf } from "./wrap.ts";

/** More values than this get "+4 more". An object may be longer, a start card shows all it has. */
export const MOST_VALUES = 4, MOST_ENTRIES = 8;

export function putCard(paper: Paper, id: string, step: Step | null, shape: CardShape, state: CardBox["state"], W: number, depth: number): Sized {
  return {
    w: W, h: shape.h,
    draw(middle, y) {
      const used = shape.result && step && paper.chosen.has(id) ? usedBy(paper.ctx, step) : "";
      const room = W - TEXT - RIGHT - (used ? paper.measure(used, false) + 8 : 0);
      const result = shape.result && { ...shape.result, word: cutTo(shape.result.word, room, paper.measure), used };
      paper.boxes.push({ ...shape, kind: "card", id, step, x: middle - W / 2, y, w: W, depth, state, result });
    },
  };
}

function usedBy({ script }: Ctx, step: Step): string {
  const count = new Set(usersOf(script, step.id).map((user) => user.id)).size;
  return count === 0 ? "not used yet" : `used by ${count === 1 ? "1 step" : `${count} steps`}`;
}

export const stateOf = (step: Step, never: boolean): "off" | "never" | "" => (isOff(step) ? "off" : never ? "never" : "");

const isEnd = ({ kind }: Step): boolean => kind === "return" || kind === "break" || kind === "continue";

export function stepCard(paper: Paper, step: Step, W: number, depth: number, never: boolean): Sized {
  const { ctx, measure, fixes } = paper;
  const state = stateOf(step, never);
  const fix = fixes.get(step.id) ?? null;
  const make = (): CardShape => {
    const { atoms, icon, result, body, more, rows, own } = sentence(step, ctx);
    const said: Said = {
      icon, atoms, result, body, more, rows, title: titleOf(step), note: noteOf(ctx.script, step), most: step.kind === "set" ? MOST_ENTRIES : MOST_VALUES,
      shape: isEnd(step) ? "end" : own ? "own" : "step",
    };
    return cardShape(said, W, state, fix, measure);
  };
  // `return` alone ends the workflow in one place and a function in another, so its text does not say all.
  const shape = step.kind === "return" && step.slots.length === 0 ? make() : paper.keep(["card", W, state, fix ?? "", keyOf(ctx.script, step)].join("\u0001"), make);
  return putCard(paper, step.id, step, shape, state, W, depth);
}

const ASKED = "Say in one line what it is for.";

/** The first card of a part. It stands at the top and cannot be moved. */
export function startCard(paper: Paper): Sized {
  const { ctx, part, measure } = paper;
  const { script } = ctx;
  const { icon, atoms, rows, note, more } = partSentence(part, ctx);
  const withIcons = rows.map((row): Row & { icon?: string } => {
    const to = row.to === undefined || row.step !== undefined ? undefined : script.parts.find((one) => one.id === row.to);
    return to ? { ...row, icon: to.kind === "on" ? "Zap" : "SquareFunction" } : row;
  });
  // An empty workflow asks for the first thing one can say about it. That is only shown, it is not in the script.
  const isBlank = script.parts.length === 1 && part.list.items.length === 0 && !note;
  const said: Said = { icon, atoms, title: titleOf(part), note: note?.text ?? (isBlank ? ASKED : ""), more, rows: withIcons, most: Infinity, result: null, shape: "start" };
  return putCard(paper, part.id, null, cardShape(said, CARD, "", paper.fixes.get(part.id) ?? null, measure), "", CARD, 0);
}

interface SetRow { name: Word; value: Word }
const NO_ROW = "none";

/** "Set $a to 1" as a row; `null` when the step has more to say than that. */
export function rowOf({ ctx, measure, keep }: Paper, step: Step): SetRow | null {
  if (step.note || step.tail || step.marks.length > 0) return null;
  const row = keep(`row\u0001${keyOf(ctx.script, step)}`, (): SetRow | typeof NO_ROW => {
    const { atoms, rows, body, more } = sentence(step, ctx);
    if (atoms.length !== 4 || rows || body !== undefined || more !== undefined || atoms[0].s !== "Set" || atoms[2].t !== "w" || atoms[2].s !== "to") return NO_ROW;
    const [, name, , value] = wordsOf(atoms, measure);
    return { name, value };
  });
  return row === NO_ROW ? null : row;
}

export function setCard(paper: Paper, steps: Step[], at: number, list: string, W: number, depth: number, never: boolean): Sized {
  const { h, rows } = setShape(steps.map((step) => ({ ...rowOf(paper, step)!, fix: paper.fixes.get(step.id) ?? null })), W, paper.measure);
  return {
    w: W, h,
    draw(middle, y) {
      const x = middle - W / 2;
      paper.boxes.push({ kind: "set", id: steps[0].id, x, y, w: W, h, depth, title: `Set ${steps.length} values`, state: never ? "never" : "", rows: rows.map((row, index) => ({ ...row, id: steps[index].id, step: steps[index] })) });
      for (let index = 1; index < steps.length; index++) {
        paper.gaps.push({ list, at: at + index, x, y: y + rows[index].y - 3, w: W, h: 8, above: steps[index - 1].id, below: steps[index].id, row: true });
      }
    },
  };
}
