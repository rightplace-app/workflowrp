/**
 * Breaks sentences and texts into lines. It is done here and not by the page, so that the height of a
 * card is known before it is drawn.
 */
import type { Atom } from "../model/sentence.ts";
import type { Measure, TextLine, Word } from "./types.ts";

/** Between two words of a sentence. */
const SPACE = 4;
/** What a pill has around its text: 5 at each side, and its border. */
const PILL = 12;
/** One line of a sentence. */
export const LINE = 22;

const isWords = (atom: Atom): boolean => atom.t === "b" || atom.t === "w";

/** The words and pills of a sentence with their widths. */
export function wordsOf(atoms: readonly Atom[], measure: Measure): Word[] {
  const words: Word[] = [];
  for (const atom of atoms) {
    if (!isWords(atom)) {
      const open = words.at(-1);
      words.push({ ...atom, w: measure(atom.s, false) + PILL, ...(open && isSign(open, "(") ? { tight: true as const } : {}) });
      continue;
    }
    for (const s of atom.s.split(" ")) {
      if (s === "") continue;
      const before = words.at(-1);
      const tight = before !== undefined && ((atom.t === "w" && /^[,:)]/.test(s)) || isSign(before, "("));
      words.push({ ...atom, s, w: measure(s, atom.t === "b"), ...(tight ? { tight: true as const } : {}) });
    }
  }
  return words;
}

export const widthOf = (words: readonly Word[]): number => words.reduce((sum, word, index) => sum + (index === 0 || word.tight ? 0 : SPACE) + word.w, 0);

/* ----------------------------------------------------------------- cutting */

/** The first letters, without half a sign at the end. */
const firstOf = (text: string, count: number): string => text.slice(0, count).replace(/[\ud800-\udbff]$/, "").trimEnd();

/** As many letters as fit, then "…". The quote at the end stays, so that a text still looks like one. */
export function cutText(text: string, width: number, bold: boolean, measure: Measure): string {
  const quote = /.["`]$/.test(text) ? text.slice(-1) : "";
  const inner = quote ? text.slice(0, -1) : text;
  let low = 1;
  // No letter is narrower than one pixel, so what is longer than that need not be measured.
  let high = Math.min(inner.length, Math.ceil(width));
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (measure(`${firstOf(inner, middle)}…${quote}`, bold) <= width) low = middle;
    else high = middle - 1;
  }
  return `${firstOf(inner, low)}…${quote}`;
}

export function cutTo(word: Word, width: number, measure: Measure): Word {
  if (word.w <= width) return word;
  const bold = word.t === "b";
  const pad = isWords(word) ? 0 : PILL;
  const s = cutText(word.s, width - pad, bold, measure);
  return { ...word, s, full: word.full ?? word.s, w: measure(s, bold) + pad };
}

/* ---------------------------------------------------------------- breaking */

/** The first line can be shorter than the others: at its right end the menu of the step has its place. */
export function wrapWords(words: readonly Word[], first: number, rest: number, measure: Measure): Word[][] {
  const lines: Word[][] = [[]];
  let x = 0;
  let width = first;
  for (const word of words) {
    let line = lines[lines.length - 1];
    // A comma stays with the word before it, also when it hangs over by a pixel or two.
    if (line.length > 0 && !word.tight && x + SPACE + word.w > width) {
      lines.push((line = []));
      x = 0;
      width = rest;
    }
    const fitting = word.tight && line.length > 0 ? word : cutTo(word, width, measure);
    x += (line.length === 0 || word.tight ? 0 : SPACE) + fitting.w;
    line.push(fitting);
  }
  return lines;
}

/** A text in at most so many lines; the last one ends with "…" when there is more. */
export function wrapText(text: string, width: number, most: number, measure: Measure, bold = false): string[] {
  const words = text.replace(/\s+/g, " ").trim().slice(0, Math.ceil(most * width) + 1).split(" ");
  const lines: string[] = [];
  let line = "";
  for (let at = 0; at < words.length; at++) {
    const word = words[at];
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer, bold) <= width) {
      line = longer;
      continue;
    }
    if (lines.length === most - 1) return [...lines, cutText([...(line ? [line] : []), ...words.slice(at)].join(" "), width, bold, measure)];
    if (line) lines.push(line);
    else {
      // One word that is longer than the line: an address, or a script that writes without blanks.
      const part = cutText(word, width, bold, measure).replace(/…["`]?$/, "") || word.slice(0, 2);
      lines.push(part);
      words[at] = word.slice(part.length);
      if (words[at] === "") continue;
    }
    line = "";
    at--;
  }
  return line ? [...lines, line] : lines;
}

/* -------------------------------------------------------------- conditions */

const isSign = (atom: Atom, sign: string): boolean => atom.t === "w" && atom.key === undefined && atom.s === sign;
const isJoin = (atom: Atom): boolean => isSign(atom, "and") || isSign(atom, "or");
/** "and 2 other ways" behind the condition of a folded choice. It is no test. */
const isRest = (atom: Atom): boolean => atom.t === "w" && /^and \d+ other ways?$/.test(atom.s);

/** One test of a condition, with "and" or "or" before it. */
export interface Test {
  /** Where it begins: further in for each bracket it stands in. */
  x: number;
  /** What stands before a bracket that opens here: "If". */
  before: { x: number; words: Word[] }[];
  words: Word[];
  /** The brackets it stands in, by their number and their place. */
  inside: { id: number; x: number }[];
  /** Not a test, but what is said behind the last one. */
  rest: boolean;
}

/** A sentence with its tests apart. A sentence without "and", "or" and brackets is one. */
export function testsOf(atoms: readonly Atom[], measure: Measure): Test[] {
  const tests: Test[] = [{ x: 0, before: [], words: [], inside: [], rest: false }];
  const open: { id: number; x: number }[] = [];
  let count = 0;
  let closed = false;
  let plain: Atom[] = [];
  const flush = () => {
    if (plain.length > 0) tests[tests.length - 1].words.push(...wordsOf(plain, measure));
    plain = [];
  };
  const next = (rest: boolean) => {
    flush();
    tests.push({ x: open.at(-1)?.x ?? 0, before: [], words: [], inside: [...open], rest });
  };
  for (const atom of atoms) {
    if (isSign(atom, "(")) {
      flush();
      const test = tests[tests.length - 1];
      if (test.words.length > 0) test.before.push({ x: test.x, words: test.words });
      // A whole number, so that the rail is sharp.
      test.x += Math.ceil(test.words.length > 0 ? widthOf(test.words) + SPACE : 0) + 10;
      test.words = [];
      open.push({ id: count++, x: test.x });
      test.inside = [...open];
      closed = false;
      continue;
    }
    if (isSign(atom, ")")) {
      flush();
      open.pop();
      closed = true;
      continue;
    }
    if (isJoin(atom) || isRest(atom) || closed) next(isRest(atom));
    closed = false;
    plain.push(atom);
  }
  flush();
  return tests;
}

/** After this many tests a card only says how many more there are. */
const TESTS = 3;

/** How wide a head has to be so that no test in it is broken; `first` and `rest` are what the first line and the others need besides. */
export function roomFor(tests: readonly Test[], first: number, rest: number): number {
  const shown = tests.filter((test) => !test.rest).slice(0, TESTS);
  return Math.max(...shown.map((test, index) => test.x + widthOf(test.words) + (index === 0 ? first : rest)));
}

export interface Arranged { lines: TextLine[]; rails: { x: number; y: number; h: number }[]; h: number }

const below = (lines: readonly Word[][], x: number, y: number): TextLine[] => lines.map((words, index) => ({ x, y: y + index * LINE, words }));

/**
 * A condition in lines. On one line when it fits; else one test for each line, "and" and "or" first. What
 * stands in brackets is set in, with a rail at its left, so that no bracket can get lost.
 */
export function arrange(tests: readonly Test[], first: number, rest: number, x: number, y: number, measure: Measure): Arranged {
  const brackets = tests.some((test) => test.inside.length > 0);
  if (!brackets) {
    const words = tests.flatMap((test) => test.words);
    if (tests.length === 1 || widthOf(words) <= first) {
      const lines = below(wrapWords(words, first, rest, measure), x, y);
      return { lines, rails: [], h: lines.length * LINE };
    }
  }
  const real = tests.filter((test) => !test.rest);
  const shown = [...real.slice(0, TESTS), ...tests.filter((test) => test.rest)];
  const lines: TextLine[] = [];
  const rails = new Map<number, { x: number; y: number; h: number }>();
  let top = y;
  const more = () => {
    const count = real.length - TESTS;
    if (count <= 0) return;
    const s = `+${count} more ${count === 1 ? "test" : "tests"}`;
    lines.push({ x, y: top, words: [{ t: "w", s, w: measure(s, false) }], quiet: true });
    top += LINE;
  };
  shown.forEach((test, index) => {
    if (index === TESTS) more();
    for (const { x: from, words } of test.before) lines.push({ x: x + from, y: top, words });
    // However deep the brackets go, something of the test can be read.
    const room = (width: number) => Math.max(60, width - test.x);
    const broken = wrapWords(test.words, room(index === 0 ? first : rest), room(rest - 14), measure);
    broken.forEach((words, at) => lines.push({ x: x + test.x + (at === 0 ? 0 : 14), y: top + at * LINE, words }));
    const last = top + (broken.length - 1) * LINE;
    for (const { id, x: from } of test.inside) {
      const rail = rails.get(id) ?? { x: x + from - 8, y: top + 3, h: 0 };
      rail.h = last - rail.y + 3 + 16;
      rails.set(id, rail);
    }
    top = last + LINE;
  });
  if (shown.length <= TESTS) more();
  return { lines, rails: [...rails.values()], h: top - y };
}

/** All of a sentence, as one reads it. */
const textOf = (words: readonly Word[]): string => words.map((word, index) => (index === 0 || word.tight ? "" : " ") + (word.full ?? word.s)).join("");

/** The label on the line of a way. `w`: how far its longest line goes. `full` when it does not say all. */
export interface LabelShape extends Arranged { w: number; full?: string }

/**
 * It says its tests as the head of a frame does. When `width` is too narrow for them it may grow up to
 * `most`, so that no test is broken in two.
 */
export function labelShape(atoms: readonly Atom[], width: number, most: number, x: number, y: number, measure: Measure): LabelShape {
  const tests = testsOf(atoms, measure);
  const room = Math.min(most, Math.max(width, roomFor(tests, 0, 0)));
  const shape = arrange(tests, room, room, x, y, measure);
  const w = Math.max(...shape.lines.map((line) => line.x - x + widthOf(line.words)));
  const isWhole = tests.filter((test) => !test.rest).length <= TESTS || shape.lines.length === 1;
  return { ...shape, w, ...(isWhole && shape.lines.every((line) => line.words.every((word) => word.full === undefined)) ? {} : { full: textOf(wordsOf(atoms, measure)) }) };
}
