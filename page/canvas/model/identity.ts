/**
 * Who is who after a change.
 *
 * The reader numbers the steps anew with every reading. Selection, folds and a value that is being
 * typed hold on to a step, though, and must never end up on another one. `follow` gives the steps of
 * the new script the ids they had. It gives back a new Script; `before` and `after` stay as they are.
 */
import { carrier } from "./edit-splices.ts";
import type { Found } from "./edit-splices.ts";
import { byLooks, pairWays } from "./looks.ts";
import { listsOf } from "./read.ts";
import { thingsOf } from "./things.ts";
import type { Thing } from "./things.ts";
import type { Edit, Item, List, Place, Script, Splice, Step, Way } from "./types.ts";

export { saidBy, thingsOf, wordsOf } from "./things.ts";
export type { Thing } from "./things.ts";

/* --------------------------------------------------------------------- ids */

let last = 0;
/** The reader calls its steps s1, s2, …; so these never meet one of them, nor each other. */
const fresh = (): string => `n${++last}`;

/** The same script with other ids. What the map does not name keeps its own. */
export function withIds(script: Script, ids: ReadonlyMap<string, string>): Script {
  const id = (old: string): string => ids.get(old) ?? old;
  const listOf = (list: List): List => ({ ...list, id: id(list.id), items: list.items.map(named) });
  const named = (item: Item): Item => {
    if (item.type === "step") return { ...item, id: id(item.id), ways: item.ways.map((way) => ({ ...way, id: id(way.id), list: listOf(way.list) })) };
    return item.type === "definition" ? { ...item, id: id(item.id), part: id(item.part) } : { ...item, id: id(item.id) };
  };
  return { ...script, parts: script.parts.map((part) => ({ ...part, id: id(part.id), list: listOf(part.list) })) };
}

/** A script that could not be read, or was empty, and the last one before it that was in order. */
const intact = new WeakMap<Script, Script>();
const isWhole = (script: Script): boolean => thingsOf(script).length > 0 && !script.problems.some((problem) => problem.locks);

/**
 * `after` with the ids of `before`. With the edit that led from one to the other this is exact. Without
 * it (somebody else changed the script) the two are compared. What is new gets an id that nothing had
 * before, and what is gone takes its id with it.
 *
 * While somebody types in the code, or a file is written, the script is broken for a moment: a quote or
 * an end is missing, or half of the lines. Then `before` says little about who is who. So the script
 * that `follow` gives back remembers the last one that was in order, and the next one is compared with
 * that. For this, `before` has to be what `follow` gave back the last time.
 */
export function follow(before: Script, after: Script, edit?: Edit): Script {
  if (before.text === after.text) return before;
  /** Of each new thing, the old one, and of its ways the old ways. */
  const was = new Map<Thing, Thing>();
  const ways = new Map<string, Way>();
  const taken = new Set<string>();
  const add = (looks: { pairs: ReadonlyMap<Thing, Thing>; ways: ReadonlyMap<string, Way> }) => {
    for (const [thing, one] of looks.pairs) {
      if (was.has(thing) || taken.has(one.id)) continue;
      was.set(thing, one);
      taken.add(one.id);
      if (thing.type === "step") for (const { id } of (thing.node as Step).ways) if (looks.ways.has(id)) ways.set(id, looks.ways.get(id)!);
    }
  };
  const base = intact.get(before);
  const exact = edit?.ok ? edit : null;
  if (exact) add(byEdit(before, after, exact));
  if (base) add(byLooks(base, after));
  if (!exact) add(byLooks(before, after));

  const ids = new Map<string, string>();
  for (const thing of thingsOf(after)) {
    const one = was.get(thing);
    const id = one ? one.id : fresh();
    ids.set(thing.id, id);
    if (thing.type === "part") ids.set(thing.own, one ? one.own : fresh());
    if (thing.type !== "step") continue;
    (thing.node as Step).ways.forEach((way, index) => ids.set(way.id, ways.get(way.id)?.id ?? (one ? `${id}/${fresh()}` : `${id}/${index}`)));
  }
  const now = withIds(after, ids);
  const last = isWhole(before) ? before : base;
  if (last && !isWhole(after)) intact.set(now, last);
  return now;
}

/* ------------------------------------------------------------- by the edit */

/** Lines that were cut out and put back somewhere else. */
interface Frame { from: number; end: number; to: number }

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

function lineIndex(starts: number[], at: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Behind the last letter of a line, before its line break. */
function lineStop(text: string, at: number): number {
  const line = text.indexOf("\n", at);
  if (line < 0) return text.length;
  return line > at && text[line - 1] === "\r" ? line - 1 : line;
}

/**
 * Finds a letter of the old text in the new one. In lines that moved, the white space in front may be
 * another, so the letter is found by its line and by what follows it there.
 */
function tracer(before: string, after: string, splices: readonly Splice[]): (at: number, frame: Frame | null) => Found | null {
  const carry = carrier(splices);
  let starts: [number[], number[]] | null = null;
  return (at, frame) => {
    if (!frame) return carry(at);
    starts ??= [lineStarts(before), lineStarts(after)];
    const line = lineIndex(starts[0], at) - lineIndex(starts[0], frame.from);
    const start = line === 0 ? frame.to : starts[1][lineIndex(starts[1], frame.to) + line];
    if (start === undefined) return null;
    const to = lineStop(after, start) - (Math.min(lineStop(before, at), frame.end) - at);
    return to >= start ? { at: to, sure: true } : null;
  };
}

function byEdit(before: Script, after: Script, edit: Extract<Edit, { ok: true }>): { pairs: Map<Thing, Thing>; ways: Map<string, Way> } {
  const [old, now] = [thingsOf(before), thingsOf(after)];
  const places = new Map(now.map((thing) => [thing.at, thing]));
  const made = new Set(edit.made);
  const moved = new Map(edit.moved.map(({ from, to }) => [from, to]));
  const trace = tracer(before.text, after.text, edit.splices);
  const frames = new Map<Thing, Frame | null>();
  /** First what was moved on purpose, then what was not touched, then what was written anew. */
  const ranks: { thing: Thing; at: number }[][] = [[], [], []];
  for (const thing of old) {
    const to = moved.get(thing.lines.from);
    const frame = to !== undefined ? { from: thing.lines.from, end: thing.lines.to, to } : thing.up ? frames.get(thing.up)! : null;
    frames.set(thing, frame);
    const found = trace(thing.at, frame);
    if (found) ranks[frame ? 0 : found.sure ? 1 : 2].push({ thing, at: found.at });
  }
  const pairs = new Map<Thing, Thing>();
  ranks.forEach((rank, order) => {
    for (const { thing, at } of rank) {
      const next = places.get(at);
      if (next && !pairs.has(next) && next.type === thing.type && (order === 0 || !made.has(next.lines.from))) pairs.set(next, thing);
    }
  });

  const ways = new Map<string, Way>();
  const carry = carrier(edit.splices);
  const byId = new Map(now.map((thing) => [thing.own, thing]));
  const stays = (one: Way, way: Way): boolean => {
    const found = one.head.from < one.head.to ? carry(one.head.from) : null;
    return found?.sure === true && found.at === way.head.from;
  };
  const shared = (one: Way, way: Way): number => way.list.items.filter((item) => pairs.get(byId.get(item.id)!)?.list === one.list.id).length;
  for (const [thing, one] of pairs) if (thing.type === "step") for (const [way, old] of pairWays(before, (one.node as Step).ways, after, (thing.node as Step).ways, shared, stays)) ways.set(way.id, old);
  return { pairs, ways };
}

/** What `Edit.moved` has to say so that `follow` finds everything again. `after` has the right ids already. */
export function movedIn(before: Script, after: Script, splices: readonly Splice[]): { from: number; to: number }[] {
  const now = new Map(thingsOf(after).map((thing) => [thing.id, thing]));
  const trace = tracer(before.text, after.text, splices);
  const frames = new Map<Thing, Frame | null>();
  const moved: { from: number; to: number }[] = [];
  for (const thing of thingsOf(before)) {
    const next = now.get(thing.id);
    let frame = thing.up ? frames.get(thing.up)! : null;
    if (next && trace(thing.at, frame)?.at !== next.at) {
      frame = { from: thing.lines.from, end: thing.lines.to, to: next.lines.from };
      moved.push({ from: frame.from, to: frame.to });
    }
    frames.set(thing, frame);
  }
  return moved;
}

/* ------------------------------------------------------------------ places */

/** A step, a heading or the place of a part in its list. */
export function itemOf(script: Script, id: string): { item: Item; list: List; index: number } | null {
  for (const { list } of listsOf(script).values()) {
    const index = list.items.findIndex((item) => item.id === id || (item.type === "definition" && item.part === id));
    if (index >= 0) return { item: list.items[index], list, index };
  }
  return null;
}

export function placeAfter(script: Script, id: string): Place | null {
  const found = itemOf(script, id);
  return found && { list: found.list.id, at: found.index + 1 };
}

export function placeBefore(script: Script, id: string): Place | null {
  const found = itemOf(script, id);
  return found && { list: found.list.id, at: found.index };
}

/**
 * The same place after a change: behind the step it was behind, or before the step it was before. When
 * both are gone, the nearest one that is still there counts. When they stand in another block now, or
 * their block is gone, the place goes with them. `null` when nothing of it is left. `after` has to have
 * its ids from `follow`.
 */
export function holdPlace(before: Script, place: Place, after: Script): Place | null {
  const old = listsOf(before).get(place.list)?.list;
  if (!old) return null;
  const places = new Map<string, Place>();
  for (const { list } of listsOf(after).values()) list.items.forEach((item, index) => places.set(item.id, { list: list.id, at: index }));
  const at = Math.min(Math.max(place.at, 0), old.items.length);
  const behind = (index: number): Place | undefined => {
    const found = index >= 0 ? places.get(old.items[index].id) : undefined;
    return found && { list: found.list, at: found.at + 1 };
  };
  const near = old.items.map((_, far): [Place | undefined, Place | undefined] => [behind(at - 1 - far), at + far < old.items.length ? places.get(old.items[at + far].id) : undefined]);
  const now = listsOf(after).get(place.list)?.list;
  /** How many of the others are still on the side on which they were. One that was moved is not a reason to go with it. */
  const kept = (to: Place): number => old.items.filter((item, index) => {
    const is = places.get(item.id);
    return is?.list === to.list && (index < at ? is.at < to.at : is.at >= to.at);
  }).length;
  for (const [above, below] of near) {
    if (above && above.list === below?.list) return kept(below) > kept(above) ? below : above;
    const here = [above, below].find((one) => one?.list === old.id);
    if (here) return here;
  }
  // All that stood beside it went away, and its block is empty now.
  if (now?.items.length === 0) return { list: now.id, at: 0 };
  for (const [above, below] of near) if (above || below) return above ?? below!;
  return now ? { list: now.id, at: Math.min(at, now.items.length) } : null;
}
