/**
 * Texts that are not in the script: the one that is being typed, and those that could not be saved.
 *
 * Each of them belongs to one value of one step. That value can get another place: a way moves up, the
 * value before it is deleted, two conditions are swapped. So a text remembers what stood beside its value,
 * and is looked up here after every change. It goes along with its value. When it is not certain which
 * value it was typed for, one is asked. It is never written somewhere only because the number is the same.
 */
import { childrenOf } from "../model/edit.ts";
import { fieldsOf } from "../model/fields.ts";
import { findStep, readValue, textOf } from "../model/read.ts";
import type { Expr } from "../model/types.ts";
import { exists } from "./places.ts";
import { sumOf } from "./sum.ts";
import type { StandsNow, Stood, Unsaved, ValueAt } from "./types.ts";
import { heldAt, statementOf } from "./values.ts";
import type { Desk } from "./values.ts";

/** What a text that is being typed and one that could not be saved have in common. */
export interface Waiting { at: ValueAt; was: string; statement: string; id?: string; stood?: Stood; now?: StandsNow }

let last = 0;
export const waitingId = (): string => `t${++last}`;

export const CHANGED = "The step was changed elsewhere while this was typed.";
export const GONE = "The step or the value it was typed for is gone.";
export const UNSURE = "The values of this step have changed. If this belongs here, press Enter.";
export const NOT_YET = "It was not written yet.";
/** True only as long as it is so: afterwards the text says that it can be written. */
export const LOCKED = "The script cannot be read right now. When it is repaired, press Enter here again.";
export const RAN_THEN = "It was not written while the workflow was running. Press Enter to write it.";
const CAN_NOW = "It was not written while the script could not be read. Press Enter to write it.";

/* ---------------------------------------------------- what an action moves */

/** The row a value stands in: the values of a call, the names a function gets, the ways of a block. */
type Row = "arg" | "param" | "way";

/**
 * What an action did to the places in one row of a step: from the old number to the new one, `null` for the
 * one that was deleted. `none`: no value has another place, though many may have another text (a new name).
 */
export type Moves = "none" | { step: string; row: Row; to(index: number): number | null };

export const movedTo = (step: string, row: Row, from: number, to: number): Moves => ({
  step, row, to: (index) => (index === from ? to : from < index && index <= to ? index - 1 : to <= index && index < from ? index + 1 : index),
});
export const takenOut = (step: string, row: Row, at: number): Moves => ({ step, row, to: (index) => (index === at ? null : index > at ? index - 1 : index) });
export const putBefore = (step: string, row: Row, at: number): Moves => ({ step, row, to: (index) => (index >= at ? index + 1 : index) });

/* ------------------------------------------------------- one row of values */

interface InRow { row: Row; index: number; rest: string }

function inRow(key: string): InRow | null {
  const [, row, number] = /^(arg|param):(\d+)$/.exec(key) ?? [];
  if (row !== undefined) return { row: row as Row, index: Number(number), rest: "" };
  const [, way, rest] = /^(\d+)(:.+)$/.exec(key) ?? [];
  return way === undefined ? null : { row: "way", index: Number(way), rest };
}

const keyIn = ({ row, rest }: InRow, index: number): string => (row === "way" ? `${index}${rest}` : `${row}:${index}`);

/** The key under which a value stands after such a change; `null` when it is gone. */
export function keyAfter(moves: Moves, key: string): string | null {
  const own = moves === "none" ? null : inRow(key);
  if (moves === "none" || own?.row !== moves.row) return key;
  const index = moves.to(own.index);
  return index === null ? null : keyIn(own, index);
}

/** What stands in a row, each in words that tell it from the others. */
function besideIn({ ctx: { script } }: Desk, id: string, row: Row): string[] {
  if (row === "param") return script.parts.find((part) => part.id === id)?.params.map((param) => param.name) ?? [];
  const step = findStep(script, id);
  if (!step) return [];
  if (row === "arg") return step.slots.filter((slot) => slot.key.startsWith("arg:")).map((slot) => textOf(script, slot.span));
  // A way without a condition is told by all that is in it. That can be long, so only its sum is kept.
  return step.ways.map((way) => (way.cond ? textOf(script, way.cond.span) : `${way.kind} ${sumOf(textOf(script, way.lines))}`));
}

export function stoodOf(desk: Desk, { step, key, path }: ValueAt): Stood {
  const place = inRow(key);
  const beside = place ? besideIn(desk, step, place.row) : [];
  const found = findStep(desk.ctx.script, step);
  // `log "a"` can have one more value. `string.replace "a"` has a second and a third with a meaning of their own.
  const isLast = place !== null && place.index === beside.length && (place.row === "param" || (place.row === "arg" && found !== null && !fieldsOf(found, desk.ctx).some((field) => field.key === key)));
  return { key, ...(path && path.length > 0 ? { path } : {}), text: heldAt(desk, { step, key })?.text ?? "", beside, ...(isLast ? { last: true } : {}) };
}

interface Spot { index: number; isSure: boolean }

/** Where one of these is now; `null` when it is gone. */
export function indexIn(olds: readonly string[], news: readonly string[], index: number): Spot | null {
  const name = olds[index];
  // The same number of them, and at most one says something else: nothing has moved.
  if (olds.length === news.length && olds.filter((one, at) => one !== news[at]).length <= 1) return { index, isSure: true };
  const isOnce = (one: string) => [olds, news].every((list) => list.indexOf(one) >= 0 && list.indexOf(one) === list.lastIndexOf(one));
  if (isOnce(name)) return { index: news.indexOf(name), isSure: true };
  const same = news.flatMap((one, at) => (one === name ? [at] : []));
  if (same.length > 0) return { index: same.reduce((best, at) => (Math.abs(at - index) < Math.abs(best - index) ? at : best)), isSure: false };
  // Nothing says it any more. Either it was changed where it stood, or nothing is left between its neighbours.
  const above = olds.slice(0, index).findLastIndex(isOnce);
  const below = olds.findIndex((one, at) => at > index && isOnce(one));
  const [from, to] = [above < 0 ? -1 : news.indexOf(olds[above]), below < 0 ? news.length : news.indexOf(olds[below])];
  if (news.length === 0 || to - from === 1) return null;
  return { index: Math.min(Math.max(from + index - above, 0), news.length - 1), isSure: false };
}

/* --------------------------------------------------------- inside of a value */

interface Tree { text: string; expr: Expr }
interface Branch { tree: Tree; path: number[]; name: string }

const said = ({ text, expr }: Tree): string => text.slice(expr.span.from, expr.span.to);
const opOf = (expr: Expr): string | null => (expr.type === "binary" && (expr.op === "and" || expr.op === "or") ? expr.op : null);
const alone = (tree: Tree, path: number[] = []): Branch => ({ tree, path, name: said(tree) });

/** What a value consists of. `a and b and c` are three, though the reader puts two of them into one first. */
function branchesOf({ text, expr }: Tree): Branch[] {
  const op = opOf(expr);
  const go = (one: Expr, path: number[]): Branch[] => (opOf(one) === op ? childrenOf(one).flatMap((child, index) => go(child, [...path, index])) : [alone({ text, expr: one }, path)]);
  if (op !== null) return go(expr, []);
  return childrenOf(expr).map((child, index) => ({ ...alone({ text, expr: child }, [index]), ...(expr.type === "object" ? { name: expr.entries[index].key } : {}) }));
}

const everywhere = (tree: Tree, path: number[] = []): Branch[] => [alone(tree, path), ...childrenOf(tree.expr).flatMap((expr, index) => everywhere({ text: tree.text, expr }, [...path, index]))];

interface Way { path: number[]; isSure: boolean }

/** The same value inside of another text; `null` when it is gone. */
function pathIn(was: Tree, now: Tree, path: number[]): Way | null {
  if (path.length === 0 || said(was) === said(now)) return { path, isSure: true };
  // All of it may have become a part of something larger.
  const same = everywhere(now).filter((one) => one.name === said(was) && said(one.tree) === said(was));
  if (same.length === 1) return { path: [...same[0].path, ...path], isSure: true };
  const isJoin = opOf(was.expr) !== null || opOf(now.expr) !== null;
  if (!isJoin && was.expr.type !== now.expr.type) return { path, isSure: false };
  const [olds, news] = [was, now].map((tree) => (isJoin && opOf(tree.expr) === null ? [alone(tree)] : branchesOf(tree)));
  const index = olds.findIndex((one) => one.path.every((step, at) => path[at] === step));
  if (index < 0) return { path, isSure: false };
  const next = indexIn(olds.map((one) => one.name), news.map((one) => one.name), index);
  if (!next) return null;
  const inner = pathIn(olds[index].tree, news[next.index].tree, path.slice(olds[index].path.length));
  return inner && { path: [...news[next.index].path, ...inner.path], isSure: next.isSure && inner.isSure };
}

const treeOf = (text: string): Tree | null => {
  const expr = readValue(text);
  return expr && { text, expr };
};

/* ------------------------------------------------------------ finding it */

/** Where the value stands now; `null` when it is gone. `moves` is what is known of the change; else what stands there has to tell. */
function locate(desk: Desk, step: string, stood: Stood, moves?: Moves): { key: string; path?: number[]; isSure: boolean } | null {
  let { key } = stood;
  let isSure = true;
  const place = inRow(key);
  if (place && moves !== "none") {
    const now = besideIn(desk, step, place.row);
    const known = moves && moves.step === step && moves.row === place.row ? moves : null;
    let next: Spot | null = { index: place.index, isSure: true };
    if (stood.last) next.index = now.length;
    else if (place.index < stood.beside.length) {
      const to = known?.to(place.index);
      next = to === undefined ? indexIn(stood.beside, now, place.index) : to === null ? null : { index: to, isSure: true };
    }
    if (!next) return null;
    key = keyIn(place, next.index);
    isSure = next.isSure;
  }
  const held = heldAt(desk, { step, key });
  if (!held) return null;
  if (!stood.path) return { key, isSure };
  const [was, now] = [treeOf(stood.text), treeOf(held.text)];
  const found = moves === "none" || !was || !now ? { path: stood.path, isSure: moves === "none" } : pathIn(was, now, stood.path);
  return found && heldAt(desk, { step, key, path: found.path }) ? { key, path: found.path, isSure: isSure && found.isSure } : null;
}

const standing = (one: Waiting): Stood => one.stood ?? { key: one.at.key, ...(one.at.path && one.at.path.length > 0 ? { path: one.at.path } : {}), text: one.was, beside: [] };

/** Whether it is certain which value a text was typed for. When it is not, one has to be asked. */
export const isCertain = ({ now }: Waiting): boolean => now?.guessed !== true;

/** The same text before and after a change of the script: by its own id, or by its place when it has none. */
export const nameOf = (one: Waiting): string => one.id ?? JSON.stringify([one.at.step, one.at.key, one.at.path ?? []]);

/** Whether a text has lost its step or its value. */
export const isGone = (desk: Desk, { at }: Waiting): boolean => statementOf(desk, at) === null || heldAt(desk, at) === null;

/** The key of a text whose value is gone, while its step is still there. No field has such a key. */
export const LOST = "gone:";

export interface Carried<T> {
  one: T;
  /** `changed`: the step says something else than when it was typed. `unsure`: only its place is not certain. */
  is: "right" | "changed" | "unsure" | "gone";
}

const isEqual = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const placeOf = (step: string, { key, path }: { key: string; path?: number[] }): ValueAt => ({ step, key, ...(path && path.length > 0 ? { path } : {}) });

/**
 * A text after a change of the script. `before` is what was there until then when the person made the change
 * here: then what the step says now is no surprise. Only a text that was still right before may be brought
 * up to date like this. One that somebody else had made doubtful stays doubtful, but goes along all the same.
 */
export function carried<T extends Waiting>(one: T, before: Desk | null, after: Desk, moves?: Moves): Carried<T> {
  const { step } = one.at;
  const { now: last, ...rest } = one;
  const { path: _path, ...others } = one.at;
  const atPlace = (place: { key: string; path?: number[] }): ValueAt => (isEqual(placeOf(step, place), placeOf(step, one.at)) ? one.at : { ...others, ...placeOf(step, place) });
  /** Right again: nothing has to be remembered of what was there in between. */
  const asRight = (at: ValueAt, more: Partial<Waiting>): T => ({ ...rest, at, ...more }) as T;
  const wasRight = before !== null && !isGone(before, one) && statementOf(before, one.at) === one.statement;
  const isStep = exists(after.ctx.script, after.unfinished, step);

  // The step says (again) what it said when this was typed: then the value is where it was then.
  const first = placeOf(step, standing(one));
  if (!wasRight && isStep && statementOf(after, first) === one.statement && heldAt(after, first) !== null) {
    const at = atPlace(first);
    return { one: last === undefined && at === one.at ? one : asRight(at, {}), is: "right" };
  }

  const from: StandsNow = last ?? standing(one);
  const wasGone = one.at.key.startsWith(LOST);
  const place = isStep ? locate(after, step, from, before && !wasGone ? moves : undefined) : null;
  // A value that comes to its old place later is another one, so the text gives the place up. Only the very same one brings it back.
  if (!place || (wasGone && !place.isSure)) return { one: !isStep || wasGone ? one : { ...one, at: { step, key: `${LOST}${nameOf(one)}` } }, is: "gone" };
  const at = atPlace(place);
  const stood = stoodOf(after, at);
  const statement = statementOf(after, at) ?? "";
  /** Every time on the way here it was clear which value it is. */
  const isFound = place.isSure && from.guessed !== true;
  if (wasRight || (statement === one.statement && isFound)) {
    const isSame = last === undefined && at === one.at && statement === one.statement && isEqual(stood, one.stood);
    return { one: isSame ? one : asRight(at, { statement, stood }), is: isFound ? "right" : "unsure" };
  }
  const now: StandsNow = { ...stood, ...(isFound ? {} : { guessed: true }) };
  return { one: at === one.at && isEqual(now, last) ? one : { ...one, at, now }, is: "changed" };
}

/** The reason that stands below the field, after such a change. */
export function told({ one, is }: Carried<Unsaved>): Unsaved {
  if (is === "unsure") return { ...one, why: UNSURE, ask: true };
  if (is === "gone") return one.why === GONE ? one : { ...one, why: GONE };
  if (one.why.startsWith(LOCKED)) return { ...one, why: is === "changed" ? CHANGED : CAN_NOW };
  return one.why === GONE ? { ...one, why: is === "changed" ? CHANGED : NOT_YET } : one;
}

/* ------------------------------------------------------------ in words */

/** For the footer, when texts go away with what was deleted here. "Undo" brings them back, too. */
export const lostWords = (texts: readonly string[]): string =>
  texts.length === 0 ? "" : texts.length === 1 ? `What was typed there and not saved went with it: ${texts[0]}` : `${texts.length} texts that were not saved went with it: ${texts.join(", ")}`;

/** The same when somebody else took the step or the value away. The texts are kept. */
export const goneWords = (gone: readonly { text: string; isStep: boolean }[]): string =>
  gone.length > 1 ? `${gone.length} values that were not saved have lost their step. They are kept: ${gone.map((one) => one.text).join(", ")}`
  : gone[0].isStep ? `A step with a value that was not saved is gone. The value was: ${gone[0].text}`
  : `A value that was not saved has lost its place in the step. It was: ${gone[0].text}`;
