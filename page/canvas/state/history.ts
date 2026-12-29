/**
 * What was done, so that it can be taken back.
 *
 * An entry is one thing a person did, with its name. It keeps the moment before and the moment after:
 * the text, what was chosen, and the steps that were not finished. The text and the ids alone are kept,
 * not the steps that were read from it: with 2,000 steps and 200 entries that would fill the memory.
 */
import { withIds } from "../model/identity.ts";
import { readScript } from "../model/read.ts";
import type { List, Script } from "../model/types.ts";
import type { Elsewhere } from "./outside.ts";
import type { Unfinished, Unsaved } from "./types.ts";

/** A script in short: its text, and the ids in the order in which the reader finds what they belong to. */
export interface Memo { text: string; ids: string[] }

export interface Moment {
  memo: Memo;
  part: string;
  chosen: string[];
  unfinished: readonly Unfinished[];
  unsaved: Unsaved[];
  /** Only while the script could not be read: the last one that could, to which all of this belongs. */
  waits?: { memo: Memo; part: string; at: number };
  /** What was still to be looked at of the changes of others. */
  elsewhere?: Elsewhere | null;
}

export interface Entry {
  label: string;
  /** `elsewhere`: somebody else changed the script. `code`: the person did, in the code view. */
  by: "canvas" | "code" | "elsewhere";
  before: Moment;
  after: Moment;
  /** One press did it in the code. It is no typing, and does not go together with the letters before it. */
  isAlone?: boolean;
}

export interface History { past: readonly Entry[]; future: readonly Entry[] }

export const EMPTY: History = { past: [], future: [] };
const MOST = 200;

/** Every id, a block before what is in it. Two readings of the same text give the same order. */
function idsOf(script: Script): string[] {
  const ids: string[] = [];
  const go = (list: List): void => {
    for (const item of list.items) {
      ids.push(item.id);
      if (item.type !== "step") continue;
      for (const way of item.ways) {
        ids.push(way.id);
        go(way.list);
      }
    }
  };
  for (const part of script.parts) {
    ids.push(part.id);
    go(part.list);
  }
  return ids;
}

const memos = new WeakMap<Script, Memo>();

export function memoOf(script: Script): Memo {
  let memo = memos.get(script);
  if (!memo) memos.set(script, (memo = { text: script.text, ids: idsOf(script) }));
  return memo;
}

/** The script again, with every step under the id it had. */
export function recall(memo: Memo): Script {
  const script = readScript(memo.text);
  const now = idsOf(script);
  const again = withIds(script, new Map(now.map((id, index) => [id, memo.ids[index] ?? id])));
  memos.set(again, memo);
  return again;
}

const isSameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((one, index) => Object.is(one, b[index]));
const isSameWaiting = (a: Moment, b: Moment): boolean => isSameList(a.unfinished, b.unfinished) && isSameList(a.unsaved, b.unsaved);

/** One more thing done. What was taken back before can not be done again after it. */
export function added({ past }: History, entry: Entry): History {
  const last = past.at(-1);
  // Typing in the code comes letter by letter, and an agent writes many times. As long as the one goes on
  // at one place, and nobody here did anything while the other was at work, it is one thing.
  if (last && last.by === entry.by && !last.isAlone && !entry.isAlone && isSameWaiting(last.after, entry.before) && (entry.by === "elsewhere" || (entry.by === "code" && last.after.memo.text === entry.before.memo.text && touches(last, entry)))) {
    const both = { ...entry, before: last.before };
    // Letters that were typed and taken away again: there is nothing to go back to.
    const isNothing = both.before.memo.text === both.after.memo.text && isSameWaiting(both.before, both.after);
    return { past: [...past.slice(0, -1), ...(isNothing ? [] : [both])], future: [] };
  }
  return { past: [...past.slice(-(MOST - 1)), entry], future: [] };
}

/** Where two texts are not the same: how many letters are the same before and behind it. */
export function between(before: string, after: string): { start: number; end: number } {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start++;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { start, end };
}

/** Whether letters go on where the ones before them were. A new line, or one that goes, begins something new: so a page of typing is not one single step back. */
function touches(last: Entry, entry: Entry): boolean {
  const [text, next] = [last.after.memo.text, entry.after.memo.text];
  const [a, b] = [between(last.before.memo.text, text), between(text, next)];
  if (text.slice(b.start, text.length - b.end).includes("\n") || next.slice(b.start, next.length - b.end).includes("\n")) return false;
  // Both are told in the text between the two: what the first one wrote, and what the second one took away.
  return b.start <= text.length - a.end && a.start <= text.length - b.end;
}

/**
 * What waits outside of the script, after an entry was taken back (or done again): `from` and `to` are its two
 * moments, `now` is what there is. An entry changes only what it is about. So what came since without an
 * entry, for example what was kept from the last time, stays; what is gone since does not come back.
 */
export function waitingAfter<T>(from: readonly T[], to: readonly T[], now: readonly T[], nameOf: (one: T) => string, carry: (one: T) => T): T[] {
  const names = ([from, to, now] as const).map((list) => new Set(list.map(nameOf)));
  const [inFrom, inTo, inNow] = names;
  return [
    ...to.filter((one) => !inFrom.has(nameOf(one)) || inNow.has(nameOf(one))),
    ...now.filter((one) => !inFrom.has(nameOf(one)) && !inTo.has(nameOf(one))).map(carry),
  ];
}

/** Texts that were put right are no part of what can be taken back any more. An entry that was only about them goes. */
export function forgotten({ past, future }: History, isIt: (one: Unsaved) => boolean): History {
  const clean = (moment: Moment): Moment => (moment.unsaved.some(isIt) ? { ...moment, unsaved: moment.unsaved.filter((one) => !isIt(one)) } : moment);
  const go = (entries: readonly Entry[]): Entry[] => entries.flatMap((entry) => {
    const next = { ...entry, before: clean(entry.before), after: clean(entry.after) };
    if (next.before === entry.before && next.after === entry.after) return [entry];
    return next.before.memo.text === next.after.memo.text && isSameWaiting(next.before, next.after) ? [] : [next];
  });
  return { past: go(past), future: go(future) };
}

/** One entry back. The caller goes to its `before`. */
export function back({ past, future }: History): { entry: Entry; history: History } | null {
  const entry = past.at(-1);
  return entry ? { entry, history: { past: past.slice(0, -1), future: [entry, ...future] } } : null;
}

/** One entry on. The caller goes to its `after`. */
export function on({ past, future }: History): { entry: Entry; history: History } | null {
  const [entry, ...rest] = future;
  return entry ? { entry, history: { past: [...past, entry], future: rest } } : null;
}
