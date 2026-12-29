/**
 * Who is who in two scripts when nobody says what was changed between them.
 *
 * It goes from the outside in. The steps of the main list are paired first, then, for each block that
 * was found again, its ways and the steps in each of them. So a step looks for itself in its own block
 * before it looks anywhere else, and equal steps in two functions are not mixed up when the functions
 * change places. What is left over then was moved to another list, or is new, or is gone.
 *
 * Three things speak for a pair, the first the most: the same words with the same steps inside; a block
 * that holds steps which were in the old one; words that are nearly the same.
 */
import { best, onlyOnce, placesOf, roughly } from "./looks-order.ts";
import type { Pair } from "./looks-order.ts";
import { textOf } from "./read.ts";
import { saidBy, thingsOf, wordsOf } from "./things.ts";
import type { Thing } from "./things.ts";
import type { Part, Script, Step, Way } from "./types.ts";

export interface Looks {
  /** For a thing of the new script the one it was. */
  pairs: Map<Thing, Thing>;
  /** For the id of a way in the new script the way it was. */
  ways: Map<string, Way>;
}

/** One of the two scripts. A thing is told by its place in `things`. */
interface Side {
  script: Script;
  things: Thing[];
  /** The things in each list. */
  lists: Map<string, number[]>;
  /** A number for its words: two with the same number say the same. */
  words: number[];
  /** A number for its words and all that is in it. */
  whole: number[];
  /** How many there are of it and what is in it. */
  size: number[];
  bags: (Map<number, number> | undefined)[];
  letters: (Letters | undefined)[];
}

const partOrStep = (thing: Thing): Step | Part | null => (thing.type === "section" ? null : (thing.node as Step | Part));
/** The lists of a thing: one for each way, or the one of a part. */
const listsIn = (thing: Thing): string[] => (thing.type === "step" ? (thing.node as Step).ways.map((way) => way.list.id) : thing.type === "part" ? [(thing.node as Part).list.id] : []);

function sideOf(script: Script, numbers: Map<string, number>): Side {
  const things = thingsOf(script);
  const numberOf = (text: string): number => {
    let number = numbers.get(text);
    if (number === undefined) numbers.set(text, (number = numbers.size));
    return number;
  };
  const lists = new Map<string, number[]>();
  things.forEach((thing, index) => {
    const list = lists.get(thing.list);
    if (list) list.push(index);
    else lists.set(thing.list, [index]);
  });
  const words = things.map((thing) => numberOf(wordsOf(script, thing.node)));
  const whole = [...words];
  const size = things.map(() => 1);
  for (let index = things.length - 1; index >= 0; index--) {
    const inside = listsIn(things[index]).map((list) => lists.get(list) ?? []);
    if (!inside.some((list) => list.length > 0)) continue;
    whole[index] = numberOf(`${words[index]}\u0000${inside.map((list) => list.map((one) => whole[one]).join(" ")).join("\u0000")}`);
    for (const list of inside) for (const one of list) size[index] += size[one];
  }
  return { script, things, lists, words, whole, size, bags: [], letters: [] };
}

/* ----------------------------------------------------------- how much alike */

const SIZE = 512;
/** Which two letters stand beside each other in a text, and how often. */
interface Letters { all: number; counts: Uint8Array; kinds: number[] }

function lettersOf(text: string): Letters {
  const counts = new Uint8Array(SIZE);
  const kinds: number[] = [];
  const all = Math.min(text.length, 400) - 1;
  for (let at = 0; at < all; at++) {
    const kind = (text.charCodeAt(at) * 31 + text.charCodeAt(at + 1) * 7) % SIZE;
    if (counts[kind]++ === 0) kinds.push(kind);
  }
  return { all: Math.max(all, 0), counts, kinds };
}

/** From 0, nothing in common, to 1, the same letters. */
function near(a: Letters, b: Letters): number {
  if (a.all + b.all === 0) return 1;
  const [few, many] = a.kinds.length <= b.kinds.length ? [a, b] : [b, a];
  let common = 0;
  for (const kind of few.kinds) common += Math.min(few.counts[kind], many.counts[kind]);
  return (2 * common) / (a.all + b.all);
}

const above = (thing: Thing): string => {
  const node = partOrStep(thing);
  return node ? [node.note?.text ?? "", ...node.marks.map((mark) => `${mark.name} ${mark.args}`)].join("\n") : "";
};
const ALSO: Record<string, string> = { try: "group", count: "for" };
const kindOf = (thing: Thing): string => {
  const kind = partOrStep(thing)?.kind ?? "section";
  return ALSO[kind] ?? kind;
};

class Match {
  readonly was = new Map<number, number>();
  readonly is = new Map<number, number>();
  readonly ways = new Map<string, Way>();
  /** What is there exactly once in both scripts, with all that is in it. */
  readonly sure = new Map<number, number>();
  private readonly sureNow = new Map<number, number>();
  private readonly old: Side;
  private readonly now: Side;

  constructor(old: Side, now: Side) {
    this.old = old;
    this.now = now;
    const all = (side: Side) => placesOf(side.whole, side.things.map((_, index) => index));
    const others = all(now);
    for (const [number, i] of all(old)) {
      const j = others.get(number) ?? -1;
      if (i < 0 || j < 0) continue;
      this.sure.set(i, j);
      this.sureNow.set(j, i);
    }
  }

  private letters(side: Side, index: number): Letters {
    const thing = side.things[index];
    const said = () => (thing.type === "section" ? (thing.node as { text: string }).text : thing.type === "part" ? textOf(side.script, (thing.node as Part).head!) : saidBy(side.script, thing.node as Step));
    return (side.letters[index] ??= lettersOf(said()));
  }

  /** The words of all steps in a block, each with how often it is there. */
  private bag(side: Side, index: number): Map<number, number> {
    let bag = side.bags[index];
    if (bag) return bag;
    side.bags[index] = bag = new Map();
    // What is in a thing follows it directly.
    for (let one = index + 1; one < index + side.size[index]; one++) bag.set(side.words[one], (bag.get(side.words[one]) ?? 0) + 1);
    return bag;
  }

  /** How many steps in the one are in the other, too. */
  private common(i: number, j: number): number {
    if (this.old.size[i] === 1 || this.now.size[j] === 1) return 0;
    if (this.old.whole[i] === this.now.whole[j]) return this.old.size[i] - 1;
    return inBoth(this.bag(this.old, i), this.bag(this.now, j));
  }

  /** The part of the steps in both that the two have in common. */
  private held(i: number, j: number, common: number): number {
    return common === 0 ? 0 : (2 * common) / (this.old.size[i] + this.now.size[j] - 2);
  }

  /** Whether the new block is one that was put around the old one, or the old one was around the new. */
  private holdsIt(i: number, j: number): boolean {
    return (this.now.size[j] > 1 && this.bag(this.now, j).has(this.old.words[i])) || (this.old.size[i] > 1 && this.bag(this.old, i).has(this.now.words[j]));
  }

  /** From 0, another step, to 1, nearly the same words. `raw` looks at the letters only. */
  private alike(i: number, j: number, raw = false): number {
    const [a, b] = [this.old.things[i], this.now.things[j]];
    if (a.type !== b.type || kindOf(a) !== kindOf(b)) return 0;
    const letters = near(this.letters(this.old, i), this.letters(this.now, j));
    if (raw || a.type === "section") return letters;
    const [one, other] = [partOrStep(a)!, partOrStep(b)!];
    const same = one.name === other.name ? 0.4 + 0.6 * letters : letters >= 0.7 ? letters : 0;
    // Of two equal steps the one with the same note is meant.
    const [noteA, noteB] = [above(a), above(b)];
    return noteA === noteB ? same : Math.max(same - 0.1 * (1 - near(lettersOf(noteA), lettersOf(noteB))), 0);
  }

  /** What speaks for this pair; 0 when it is none. With `far` nearly the same words are not enough. */
  private score(i: number, j: number, least: number, far = false): number {
    if ((this.sure.get(i) ?? j) !== j || (this.sureNow.get(j) ?? i) !== i) return 0;
    const common = this.common(i, j);
    const inside = 300 * Math.min(common, 20);
    if (this.old.whole[i] === this.now.whole[j]) return 1000 + inside;
    const held = this.held(i, j, common);
    if (this.old.words[i] === this.now.words[j]) return 500 + Math.round(480 * held) + inside;
    if (this.holdsIt(i, j)) return 0;
    const alike = far ? 0 : this.alike(i, j);
    const holds = held >= 0.5 && kindOf(this.old.things[i]) === kindOf(this.now.things[j]);
    return alike >= least || holds ? Math.round(360 * Math.max(alike, holds ? held : 0)) + inside : 0;
  }

  /** These two are the same one. Then their insides are compared. */
  pair(i: number, j: number): void {
    this.was.set(j, i);
    this.is.set(i, j);
    const [a, b] = [this.old.things[i], this.now.things[j]];
    if (a.type === "part") this.lists((a.node as Part).list.id, (b.node as Part).list.id);
    if (a.type !== "step") return;
    const insideOf = (side: Side, way: Way) => {
      const bag = new Map<number, number>();
      for (const index of side.lists.get(way.list.id) ?? []) for (let one = index; one < index + side.size[index]; one++) bag.set(side.words[one], (bag.get(side.words[one]) ?? 0) + 1);
      return bag;
    };
    const [olds, news] = [(a.node as Step).ways, (b.node as Step).ways];
    const only = olds.length <= 1 && news.length <= 1;
    const bags = only ? null : new Map([...olds.map((way) => [way, insideOf(this.old, way)] as const), ...news.map((way) => [way, insideOf(this.now, way)] as const)]);
    for (const [way, one] of pairWays(this.old.script, olds, this.now.script, news, (p, q) => (bags ? inBoth(bags.get(p)!, bags.get(q)!) : 0))) {
      this.ways.set(way.id, one);
      this.lists(one.list.id, way.list.id);
    }
  }

  /** Two lists that are the same one: what is in them, in order. */
  lists(old: string, now: string): void {
    const olds = (this.old.lists.get(old) ?? []).filter((index) => !this.is.has(index));
    const news = (this.now.lists.get(now) ?? []).filter((index) => !this.was.has(index));
    if (olds.length === 0 || news.length === 0) return;
    const pairs: Pair[] = [];
    let [x, y] = [0, 0];
    for (const [i, j] of [...onlyOnce(olds.map((index) => this.old.whole[index]), news.map((index) => this.now.whole[index])), [olds.length, news.length] as Pair]) {
      this.stretch(olds.slice(x, i), news.slice(y, j), pairs);
      if (i < olds.length) pairs.push([olds[i], news[j]]);
      [x, y] = [i + 1, j + 1];
    }
    for (const [i, j] of pairs) this.pair(i, j);
  }

  /** The steps between two that are known. */
  private stretch(olds: number[], news: number[], pairs: Pair[]): void {
    const [n, m] = [olds.length, news.length];
    if (n === 0 || m === 0) return;
    if (n * m <= 25_000) {
      const least = n === 1 && m === 1 ? 0.4 : 0.55;
      // A step that was changed where it stands is not many places away from where it was.
      const reach = 10 + Math.abs(n - m);
      for (const [i, j] of best(n, m, (p, q) => this.score(olds[p], news[q], least, Math.abs(p - q) > reach))) pairs.push([olds[i], news[j]]);
      return;
    }
    const [a, b] = [olds.map((index) => this.old.whole[index]), news.map((index) => this.now.whole[index])];
    const same = n * m <= 300_000 ? best(n, m, (p, q) => (a[p] === b[q] ? 1000 : 0)) : roughly(a, b);
    if (same.length === 0) return this.along(olds, news, pairs);
    let [x, y] = [0, 0];
    for (const [i, j] of [...same, [n, m] as Pair]) {
      this.stretch(olds.slice(x, i), news.slice(y, j), pairs);
      if (i < n) pairs.push([olds[i], news[j]]);
      [x, y] = [i + 1, j + 1];
    }
  }

  /** Hundreds of steps that were all changed: one after the other, each with the next one that is like it. */
  private along(olds: number[], news: number[], pairs: Pair[]): void {
    const least = olds.length === news.length ? 0.4 : 0.55;
    let next = 0;
    for (const i of olds) {
      for (let j = next; j < Math.min(next + 16, news.length); j++) {
        if (this.score(i, news[j], least) === 0) continue;
        pairs.push([i, news[j]]);
        next = j + 1;
        break;
      }
    }
  }

  /** What was moved to another list. */
  moved(): void {
    const free = (i: number, j: number) => !this.is.has(i) && !this.was.has(j);
    // The largest first: a block takes its steps along.
    for (const [i, j] of [...this.sure].sort(([p], [q]) => this.old.size[q] - this.old.size[p])) if (free(i, j)) this.pair(i, j);

    // Equal ones that are there several times: in the block they were in, else in their order.
    const open = new Map<number, number[]>();
    this.now.things.forEach((_, j) => {
      if (this.was.has(j)) return;
      const same = open.get(this.now.whole[j]);
      if (same) same.push(j);
      else open.set(this.now.whole[j], [j]);
    });
    const places = new Map(this.now.things.map((thing, index) => [thing, index]));
    const upWas = (j: number): Thing | null => {
      const { up } = this.now.things[j];
      const i = up ? this.was.get(places.get(up)!) : undefined;
      return i === undefined ? null : this.old.things[i];
    };
    for (const home of [true, false]) {
      this.old.things.forEach(({ up }, i) => {
        if (this.is.has(i)) return;
        const j = open.get(this.old.whole[i])?.find((one) => free(i, one) && (!home || upWas(one) === up));
        if (j !== undefined) this.pair(i, j);
      });
    }

    // Moved and changed at the same time. Only when there is no other one that it could be: of ten
    // steps that are nearly the same, one that is gone and one that is new have nothing to do with each other.
    const olds = this.old.things.flatMap((_, i) => (this.is.has(i) || this.sure.has(i) ? [] : [i]));
    const news = this.now.things.flatMap((_, j) => (this.was.has(j) || this.sureNow.has(j) ? [] : [j]));
    if (olds.length * news.length > 40_000) return;
    const likely = olds.flatMap((i) => news.flatMap((j) => {
      const letters = this.alike(i, j, true);
      const held = letters > 0 && !this.holdsIt(i, j) ? this.held(i, j, this.common(i, j)) : 0;
      const score = this.old.words[i] === this.now.words[j] ? 1 : Math.max(held >= 0.5 ? 0.8 : 0, held, letters);
      return score >= 0.8 ? [{ i, j, score, held }] : [];
    }));
    if (likely.length > 400) return;
    likely.sort((p, q) => q.score - p.score);
    const others = [new Map<number, typeof likely>(), new Map<number, typeof likely>()];
    for (const one of likely) [one.i, one.j].forEach((index, side) => others[side].set(index, [...(others[side].get(index) ?? []), one]));
    for (const one of likely) {
      const { i, j, score, held } = one;
      if (held < 0.5 && (this.old.things.some((_, k) => k !== i && this.alike(k, j, true) > score - 0.05) || this.now.things.some((_, k) => k !== j && this.alike(i, k, true) > score - 0.05))) continue;
      if (free(i, j) && ![...others[0].get(i)!, ...others[1].get(j)!].some((other) => other !== one && free(other.i, other.j) && other.score > score - 0.05)) this.pair(i, j);
    }
  }
}

function inBoth(a: ReadonlyMap<number, number>, b: ReadonlyMap<number, number>): number {
  if (a.size > b.size) return inBoth(b, a);
  let common = 0;
  for (const [number, times] of a) common += Math.min(times, b.get(number) ?? 0);
  return common;
}

export function byLooks(before: Script, after: Script): Looks {
  const numbers = new Map<string, number>();
  const [old, now] = [sideOf(before, numbers), sideOf(after, numbers)];
  const match = new Match(old, now);
  match.lists(before.parts[0].list.id, after.parts[0].list.id);
  match.moved();
  return { pairs: new Map([...match.was].map(([j, i]) => [now.things[j], old.things[i]])), ways: match.ways };
}

/* -------------------------------------------------------------------- ways */

/**
 * Which old way each way of the same block is. `shared` counts the steps that were in the one and are
 * in the other; `stays`, when the edit is known, whether the line that opens it is the same letters.
 */
export function pairWays(before: Script, olds: readonly Way[], after: Script, news: readonly Way[], shared: (one: Way, way: Way) => number, stays: (one: Way, way: Way) => boolean = () => false): Map<Way, Way> {
  const found = new Map<number, number>();
  const taken = new Set<number>();
  const claim = (test: (one: Way, way: Way, p: number, q: number) => boolean) => {
    news.forEach((way, q) => {
      if (found.has(q)) return;
      const p = olds.findIndex((one, index) => !taken.has(index) && test(one, way, index, q));
      if (p < 0) return;
      found.set(q, p);
      taken.add(p);
    });
  };
  const condOf = (script: Script, way: Way): string | null => (way.cond ? textOf(script, way.cond.span) : null);
  const once = (script: Script, ways: readonly Way[]) => {
    const all = ways.map((way) => condOf(script, way));
    return (cond: string | null) => cond !== null && all.filter((other) => other === cond).length === 1;
  };
  const [onceOld, onceNow] = [once(before, olds), once(after, news)];
  // A way that changed its place took its condition with it.
  claim((one, way) => condOf(before, one) === condOf(after, way) && onceOld(condOf(before, one)) && onceNow(condOf(after, way)));
  claim(stays);
  // A way that holds steps of an old one is that one, whatever else came into it.
  const counts = news.flatMap((way, q) => (found.has(q) ? [] : olds.flatMap((one, p) => (taken.has(p) ? [] : [{ p, q, count: shared(one, way), far: Math.abs(p - q) }])))).filter(({ count }) => count > 0);
  counts.sort((a, b) => b.count - a.count || a.far - b.far);
  for (const { p, q } of counts) {
    if (found.has(q) || taken.has(p)) continue;
    found.set(q, p);
    taken.add(p);
  }
  // The others by their kind, as long as none has to jump over one that is known.
  const inOrder = (p: number, q: number) => [...found].every(([other, one]) => (one - p) * (other - q) > 0);
  claim((one, way, p, q) => one.kind === way.kind && inOrder(p, q));
  claim((_one, _way, p, q) => p === 0 && q === 0);
  return new Map([...found].map(([q, p]) => [news[q], olds[p]]));
}
