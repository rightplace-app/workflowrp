/**
 * Who is who after a change.
 *
 * The reader numbers the steps anew with every reading. Selection, folds and a value that is being
 * typed hold on to a step, though, and must never end up on another one. `follow` gives the steps of
 * the new script the ids they had. It gives back a new Script; `before` and `after` stay as they are.
 */
import { carrier } from "./edit-splices.ts";
import type { Found } from "./edit-splices.ts";
import { listsOf, textOf } from "./read.ts";
import type { Edit, Item, List, Part, Place, Script, Section, Span, Splice, Step, Way } from "./types.ts";

/* ------------------------------------------------------------------ things */

/** Everything that has a life of its own: a step, a heading, a function or an event. */
export interface Thing {
  type: "step" | "section" | "part";
  node: Step | Section | Part;
  id: string;
  /** The id of the item in its list. Only for a part another one than `id`. */
  own: string;
  /** Its first letter, without the note and the `@` lines above it. */
  at: number;
  lines: Span;
  /** The block or the part it stands in; `null` in main. */
  up: Thing | null;
  /** Which way of that block. */
  way: number;
  /** The id of its list. */
  list: string;
}

const things = new WeakMap<Script, Thing[]>();

/** All of them in the order of the text, a block before what is in it. */
export function thingsOf(script: Script): Thing[] {
  const known = things.get(script);
  if (known) return known;
  const found: Thing[] = [];
  const parts = new Map(script.parts.map((part) => [part.id, part]));
  const go = (list: List, up: Thing | null, way: number) => {
    for (const item of list.items) {
      const node = item.type === "definition" ? parts.get(item.part)! : item;
      const type = item.type === "definition" ? "part" : item.type;
      const at = item.type === "step" ? item.text.from : item.type === "definition" ? (node as Part).head!.from : firstLetter(script.text, item.lines.from);
      const thing: Thing = { type, node, id: node.id, own: item.id, at, lines: item.lines, up, way, list: list.id };
      found.push(thing);
      if (item.type === "step") item.ways.forEach((one, index) => go(one.list, thing, index));
      else if (item.type === "definition") go((node as Part).list, thing, 0);
    }
  };
  go(script.parts[0].list, null, 0);
  things.set(script, found);
  return found;
}

function firstLetter(text: string, at: number): number {
  while (text[at] === " " || text[at] === "\t" || text[at] === "\uFEFF") at++;
  return at;
}

/** Where the lines begin may change with the block around them; that is no other text. */
const flat = (text: string): string => text.replace(/\r?\n[ \t]*/g, "\n");

/** What a step itself says: a block without the steps in it, but with the heads of its ways. */
export function saidBy(script: Script, step: Step): string {
  if (step.ways.length === 0) return flat(textOf(script, step.text));
  const heads = step.ways.map((way) => [way.kind, textOf(script, way.head), way.note?.text ?? "", ...way.marks.map((mark) => `@${mark.name} ${mark.args}`)].join("\u0001"));
  // The head of an `if` on one line is all of it, also the steps in it.
  return flat([step.end === null ? "" : textOf(script, step.head), ...heads].join("\u0002"));
}

/** All that belongs to a step, a heading or a part itself. Two with the same words cannot be told apart. */
export function wordsOf(script: Script, node: Step | Section | Part): string {
  if ("type" in node && node.type === "section") return `section\u0000${node.text}`;
  const said = "type" in node ? `${node.form}\u0000${saidBy(script, node)}\u0000${node.tail ? textOf(script, node.tail) : ""}` : flat(textOf(script, node.head!));
  return [node.kind, said, node.note ? `# ${node.note.text}` : "", ...node.marks.map((mark) => `@${mark.name} ${mark.args}`)].join("\u0000");
}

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

/**
 * `after` with the ids of `before`. With the edit that led from one to the other this is exact. Without
 * it (somebody else changed the script) the two are compared. What is new gets an id that nothing had
 * before, and what is gone takes its id with it.
 */
export function follow(before: Script, after: Script, edit?: Edit): Script {
  const old = thingsOf(before);
  const now = thingsOf(after);
  const exact = edit?.ok ? edit : null;
  const pairs = exact ? byEdit(before, after, old, now, exact) : byLooks(before, after, old, now);
  const carry = exact ? carrier(exact.splices) : null;
  const was = new Map<string, Thing>();
  for (const [thing, one] of pairs) was.set(thing.id, one);

  const ids = new Map<string, string>();
  for (const thing of now) {
    const one = was.get(thing.id);
    const id = one ? one.id : fresh();
    ids.set(thing.id, id);
    if (thing.type === "part") ids.set(thing.own, one ? one.own : fresh());
    if (thing.type !== "step") continue;
    const step = thing.node as Step;
    const ways = one ? pairWays(before, one.node as Step, after, step, was, carry) : [];
    step.ways.forEach((way, index) => ids.set(way.id, ways[index]?.id ?? (one ? `${id}/${fresh()}` : `${id}/${index}`)));
  }
  return withIds(after, ids);
}

/** Which way of the old step each way of the new one is. */
function pairWays(before: Script, old: Step, after: Script, step: Step, was: ReadonlyMap<string, Thing>, carry: ((at: number) => Found | null) | null): (Way | undefined)[] {
  const free = new Set(old.ways);
  const found: (Way | undefined)[] = step.ways.map(() => undefined);
  const claim = (test: (one: Way, way: Way, index: number) => boolean) => {
    step.ways.forEach((way, index) => {
      if (found[index]) return;
      for (const one of free) {
        if (!test(one, way, index)) continue;
        found[index] = one;
        free.delete(one);
        return;
      }
    });
  };
  const condOf = (script: Script, way: Way): string | null => (way.cond ? textOf(script, way.cond.span) : null);
  const once = (script: Script, one: Step) => {
    const all = one.ways.map((way) => condOf(script, way));
    return (cond: string | null) => cond !== null && all.filter((other) => other === cond).length === 1;
  };
  const [onceOld, onceNow] = [once(before, old), once(after, step)];
  // A way that changed its place took its condition with it.
  claim((one, way) => condOf(before, one) === condOf(after, way) && onceOld(condOf(before, one)) && onceNow(condOf(after, way)));
  const kept = (one: Way): number | undefined => {
    const found = one.head.from < one.head.to ? carry?.(one.head.from) : null;
    return found?.sure ? found.at : undefined;
  };
  claim((one, way) => kept(one) === way.head.from);
  const from = (way: Way): string[] => way.list.items.flatMap((item) => was.get(item.type === "definition" ? item.part : item.id)?.list ?? []);
  claim((one, way) => one.kind === way.kind && from(way).filter((list) => list === one.list.id).length * 2 > way.list.items.length);
  claim((one, way) => one.kind === way.kind);
  claim((one, _way, index) => index === 0 && one === old.ways[0]);
  return found;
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

function byEdit(before: Script, after: Script, old: Thing[], now: Thing[], edit: Extract<Edit, { ok: true }>): Map<Thing, Thing> {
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
  return pairs;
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

/* ------------------------------------------------------------- by its looks */

type Pair = [old: number, now: number];

/**
 * Without an edit. First the same words in the same order; then words that are there once on both sides
 * but somewhere else, a step that was moved; then, between two that are known, a step of the same kind
 * that says nearly the same, a step that was changed.
 */
function byLooks(before: Script, after: Script, old: Thing[], now: Thing[]): Map<Thing, Thing> {
  const a = old.map((thing) => wordsOf(before, thing.node));
  const b = now.map((thing) => wordsOf(after, thing.node));
  const found = new Map<number, number>();
  const taken = new Set<number>();
  const inOrder: Pair[] = [];
  const pair = (i: number, j: number) => {
    found.set(i, j);
    taken.add(j);
  };
  let [x, y] = [0, 0];
  for (const [i, j] of [...onlyOnce(a, b), [a.length, b.length] as Pair]) {
    for (const one of align(a, b, x, i, y, j)) inOrder.push(one);
    if (i < a.length) inOrder.push([i, j]);
    [x, y] = [i + 1, j + 1];
  }
  for (const [i, j] of inOrder) pair(i, j);

  const left = (words: string[], used: (index: number) => boolean) => {
    const places = new Map<string, number>();
    words.forEach((word, index) => {
      if (!used(index)) places.set(word, places.has(word) ? -1 : index);
    });
    return places;
  };
  const others = left(b, (j) => taken.has(j));
  for (const [word, i] of left(a, (index) => found.has(index))) {
    const j = others.get(word) ?? -1;
    if (i >= 0 && j >= 0 && old[i].type === now[j].type) pair(i, j);
  }

  [x, y] = [0, 0];
  for (const [i, j] of [...inOrder, [a.length, b.length] as Pair]) {
    const olds = range(x, i).filter((index) => !found.has(index));
    const news = range(y, j).filter((index) => !taken.has(index));
    if (olds.length > 0 && news.length > 0 && olds.length * news.length <= 2500) {
      const sole = olds.length === 1 && news.length === 1;
      const letters = new Map<Thing, Map<string, number>>();
      const scores = olds.flatMap((one) => news.map((other) => ({ one, other, score: alike(before, old[one], after, now[other], letters) })));
      scores.sort((p, q) => q.score - p.score || Math.abs(p.one - x - (p.other - y)) - Math.abs(q.one - x - (q.other - y)));
      for (const { one, other, score } of scores) if (score >= (sole ? 0.4 : 0.55) && !found.has(one) && !taken.has(other)) pair(one, other);
    }
    [x, y] = [i + 1, j + 1];
  }
  return new Map([...found].map(([i, j]) => [now[j], old[i]]));
}

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(to - from, 0) }, (_, index) => from + index);

/** The words that are there once on both sides, the longest row of them that kept its order. */
function onlyOnce(a: string[], b: string[]): Pair[] {
  const places = (words: string[]) => {
    const found = new Map<string, number>();
    words.forEach((word, index) => found.set(word, found.has(word) ? -1 : index));
    return found;
  };
  const inB = places(b);
  const pairs: Pair[] = [];
  for (const [word, i] of places(a)) {
    const j = inB.get(word) ?? -1;
    if (i >= 0 && j >= 0) pairs.push([i, j]);
  }
  pairs.sort((p, q) => p[0] - q[0]);
  /** For each length the row that ends earliest, and for each pair the one before it. */
  const ends: number[] = [];
  const earlier: number[] = [];
  pairs.forEach(([, j], index) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[ends[middle]][1] < j) low = middle + 1;
      else high = middle;
    }
    earlier.push(low > 0 ? ends[low - 1] : -1);
    ends[low] = index;
  });
  const row: Pair[] = [];
  for (let index = ends.length > 0 ? ends[ends.length - 1] : -1; index >= 0; index = earlier[index]) row.push(pairs[index]);
  return row.reverse();
}

const SAME = 100;

/**
 * Pairs equal words of two stretches so that most are paired and the order stays. Of several equally
 * good answers it takes the one whose pairs touch each other or the known ones around the stretch:
 * when `log 1` and something else are put in above another `log 1`, the old one is the lower one.
 */
function align(a: string[], b: string[], fromA: number, toA: number, fromB: number, toB: number): Pair[] {
  const n = toA - fromA;
  const m = toB - fromB;
  if (n <= 0 || m <= 0) return [];
  if (n * m > 300_000) return roughly(a, b, fromA, toA, fromB, toB);
  const width = m + 1;
  const best = new Int32Array((n + 1) * width);
  /** The best with these two paired; -1 when they are not equal. */
  const here = new Int32Array((n + 1) * width).fill(-1);
  here[0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const at = i * width + j;
      if (a[fromA + i - 1] === b[fromB + j - 1]) {
        const above = at - width - 1;
        here[at] = SAME + Math.max(best[above], here[above] >= 0 ? here[above] + 1 : 0);
      }
      best[at] = Math.max(best[at - 1], best[at - width], here[at]);
    }
  }
  const pairs: Pair[] = [];
  let [i, j] = [n, m];
  let paired = here[n * width + m] >= 0 && here[n * width + m] + 1 >= best[n * width + m];
  while (i > 0 && j > 0) {
    const at = i * width + j;
    if (paired) {
      pairs.push([fromA + i - 1, fromB + j - 1]);
      const above = at - width - 1;
      paired = here[above] >= 0 && here[above] + 1 >= best[above];
      i--;
      j--;
    } else if (here[at] >= 0 && here[at] === best[at]) paired = true;
    else if (best[at - width] === best[at]) i--;
    else j--;
  }
  return pairs.reverse();
}

/** For stretches of thousands of steps: from the top, from the bottom, then the next equal one. */
function roughly(a: string[], b: string[], fromA: number, toA: number, fromB: number, toB: number): Pair[] {
  const top: Pair[] = [];
  const bottom: Pair[] = [];
  while (fromA < toA && fromB < toB && a[fromA] === b[fromB]) top.push([fromA++, fromB++]);
  while (fromA < toA && fromB < toB && a[toA - 1] === b[toB - 1]) bottom.push([--toA, --toB]);
  const places = new Map<string, number[]>();
  for (let j = toB - 1; j >= fromB; j--) {
    const same = places.get(b[j]);
    if (same) same.push(j);
    else places.set(b[j], [j]);
  }
  for (let i = fromA; i < toA; i++) {
    const open = places.get(a[i]);
    while (open && open.length > 0 && open[open.length - 1] < fromB) open.pop();
    const j = open?.pop();
    if (j === undefined) continue;
    top.push([i, j]);
    fromB = j + 1;
  }
  return [...top, ...bottom.reverse()];
}

/** From 0, another step, to 1, the same words. */
function alike(before: Script, old: Thing, after: Script, now: Thing, known: Map<Thing, Map<string, number>>): number {
  if (old.type !== now.type) return 0;
  const letters = (script: Script, thing: Thing) => {
    let found = known.get(thing);
    if (!found) {
      const { node } = thing;
      const said = !("type" in node) ? textOf(script, node.head!) : node.type === "section" ? node.text : saidBy(script, node);
      known.set(thing, (found = pairsOfLetters(said.slice(0, 400))));
    }
    return found;
  };
  const [a, b] = [letters(before, old), letters(after, now)];
  let common = 0;
  let all = 0;
  for (const [two, times] of a) {
    common += Math.min(times, b.get(two) ?? 0);
    all += times;
  }
  for (const times of b.values()) all += times;
  const same = all === 0 ? 1 : (2 * common) / all;
  if (old.type === "section") return same;
  const [one, other] = [old.node as Step | Part, now.node as Step | Part];
  if (one.kind !== other.kind) return 0;
  if (one.name === other.name) return 0.4 + 0.6 * same;
  return same >= 0.7 ? same : 0;
}

function pairsOfLetters(text: string): Map<string, number> {
  const found = new Map<string, number>();
  for (let at = 0; at + 1 < text.length; at++) {
    const two = text.slice(at, at + 2);
    found.set(two, (found.get(two) ?? 0) + 1);
  }
  return found;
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
 * both are gone, the nearest one that is still there counts. `null` when the list itself is gone.
 * `after` has to have its ids from `follow`.
 */
export function holdPlace(before: Script, place: Place, after: Script): Place | null {
  const old = listsOf(before).get(place.list)?.list;
  const now = listsOf(after).get(place.list)?.list;
  if (!old || !now) return null;
  const places = new Map(now.items.map((item, index) => [item.id, index]));
  const at = Math.min(Math.max(place.at, 0), old.items.length);
  for (let far = 0; far < old.items.length; far++) {
    const above = at - 1 - far >= 0 ? places.get(old.items[at - 1 - far].id) : undefined;
    if (above !== undefined) return { list: now.id, at: above + 1 };
    const below = at + far < old.items.length ? places.get(old.items[at + far].id) : undefined;
    if (below !== undefined) return { list: now.id, at: below };
  }
  return { list: now.id, at: Math.min(at, now.items.length) };
}
