/**
 * What stands in a card and where, and how high the card gets by it. Nothing here knows where the card is
 * on the canvas, whether it is chosen, pointed at or typed in: so none of that can change its size.
 *
 * The numbers are those of the approved pictures (docs/node-editor-upgrade/mockup).
 */
import type { Atom, Row } from "../model/sentence.ts";
import type { CardBox, Fix, Measure, QuietText, SetBox, TextLine, Word } from "./types.ts";
import { arrange, cutText, cutTo, LINE, roomFor, testsOf, widthOf, wrapText, wrapWords, wordsOf } from "./wrap.ts";
import type { Test } from "./wrap.ts";

/** Where the text begins: behind the icon. */
export const TEXT = 40;
/** Kept free at the right: 12 beside every text, 28 beside the first line, where the menu of the step is. */
export const RIGHT = 12;
const MENU = 28;
/** One line of quiet text. */
const SMALL = 18;
const ROW = 26;
/** The line of the result and the amber line. */
const FOOT = 30;
/** Nothing at the bottom edge counts the two pixels of the border. */
const BORDER = 2;

/** What a card has to say. */
export interface Said {
  icon: string;
  atoms: readonly Atom[];
  title: string | null;
  note: string;
  body?: string;
  more?: string;
  rows?: readonly (Row & { icon?: string })[];
  /** More rows than this: one row less than it, and "+4 more". */
  most: number;
  result: Atom | null;
  shape: CardBox["shape"];
}

export type CardShape = Pick<CardBox, "h" | "icon" | "shape" | "lines" | "body" | "note" | "rows" | "more" | "fix"> & { result: { y: number; word: Word } | null };

const quietOf = (atoms: readonly Atom[]): Atom[] => atoms.map((atom) => (atom.t === "b" ? { ...atom, t: "w" } : atom));

/** A title the person gave: it leads, and the sentence of the step stands quietly below it. */
function titleLines(title: string, width: number, y: number, measure: Measure): TextLine[] {
  const texts = wrapText(title, width, 3, measure, true);
  // A word that is longer than a line is broken without a blank, so only the letters tell whether all of it is there.
  const letters = (text: string) => text.replace(/\s+/g, "");
  const isCut = letters(texts.join("")) !== letters(title);
  return texts.map((s, index) => ({ x: TEXT, y: y + index * 20, words: [{ t: "b", s, key: "title", w: measure(s, true), ...(isCut ? { full: title } : {}) }] }));
}

/** At most three lines of what the person wrote about it. */
function noteText(note: string, width: number, y: number, measure: Measure): QuietText | null {
  return note.trim() === "" ? null : { y: y + 1, lines: wrapText(note, width, 3, measure), full: note };
}

/** An atom that is not broken: a pill, or words in one piece. */
const whole = (atom: Atom, width: number, measure: Measure): Word => cutTo({ ...atom, w: measure(atom.s, atom.t === "b") + (atom.t === "b" || atom.t === "w" ? 0 : 12) }, width, measure);

export function cardShape(said: Said, W: number, state: CardBox["state"], fix: string | null, measure: Measure): CardShape {
  const width = W - TEXT - RIGHT;
  const lines: TextLine[] = [];
  let y = 7;
  const put = (words: Word[][], quiet: boolean) => {
    for (const line of words) {
      lines.push({ x: TEXT, y, words: line, ...(quiet ? { quiet } : {}) });
      y += LINE;
    }
  };
  // "Off" stands at the right of the first line and is wider than the menu.
  const first = W - TEXT - (state === "off" ? 40 : MENU);
  if (said.title) {
    const title = titleLines(said.title, first, y, measure);
    lines.push(...title);
    y += title.length * 20;
    put(wrapWords(wordsOf(quietOf(said.atoms), measure), width, width, measure), true);
  } else put(wrapWords(wordsOf(said.atoms, measure), first, width, measure), false);

  let body: CardShape["body"] = null;
  if (said.body) {
    const text = wrapText(said.body, W - 68, 2, measure);
    body = { y: y + 2, h: text.length * SMALL + 6, lines: text, full: said.body };
    y += body.h + 4;
  }
  let more: CardShape["more"] = null;
  if (said.more && !said.rows?.length) {
    more = { y: y + 1, text: said.more };
    y += SMALL + 2;
  }
  const note = noteText(said.note, width, y, measure);
  if (note) y += note.lines.length * SMALL + 2;
  y += 7;

  const rows: CardShape["rows"] = [];
  if (said.rows?.length) {
    const all = said.rows;
    const shown = all.length > said.most ? all.slice(0, said.most - 1) : all;
    const labelW = Math.min(96, Math.ceil(Math.max(...all.map((row) => measure(row.label, false)))) + 12);
    y -= 3;
    for (const { label, atom, to, step, icon } of shown) {
      const isCut = measure(label, false) > labelW - 6;
      const text = isCut ? cutText(label, labelW - 6, false, measure) : label;
      const word = whole(atom, width - labelW - (icon ? 20 : 0), measure);
      rows.push({ y, label: text, ...(isCut ? { full: label } : {}), labelW, word, ...(to === undefined ? {} : { to }), ...(step === undefined ? {} : { step }), ...(icon === undefined ? {} : { icon }) });
      y += ROW;
    }
    const text = shown.length < all.length ? `+${all.length - shown.length} more` : said.more;
    if (text) {
      more = { y: y + 4, text };
      y += 24;
    }
    y += 5;
  }

  // A step that is turned off makes nothing.
  const result = said.result && state !== "off" ? whole(said.result, W - TEXT - RIGHT, measure) : null;
  if (result) y += FOOT;
  if (fix) y += FOOT;
  return {
    h: y, icon: said.icon, shape: said.shape, lines, body, note, rows, more,
    result: result && { y: y - BORDER - FOOT * (fix ? 2 : 1), word: result },
    fix: fix ? { y: y - BORDER - FOOT, text: fix } : null,
  };
}

/* ---------------------------------------------------- "Set" steps together */

/** A name on a card of "Set" steps gets at most this much. */
const NAME = 118;

export function setShape(rows: readonly { name: Word; value: Word; fix: string | null }[], W: number, measure: Measure): { h: number; rows: Pick<SetBox["rows"][number], "y" | "name" | "nameW" | "value" | "fix">[] } {
  const nameW = Math.ceil(Math.min(NAME, Math.max(...rows.map((row) => row.name.w))));
  return {
    h: 36 + rows.length * ROW + 6,
    rows: rows.map(({ name, value, fix }, index) => ({
      y: 34 + index * ROW, name: cutTo(name, nameW, measure), nameW, fix,
      value: cutTo(value, W - TEXT - nameW - 8 - RIGHT - (fix ? 22 : 0), measure),
    })),
  };
}

/* ------------------------------------------------------ the head of a frame */

/** What the head of a frame says, with everything measured that does not depend on how wide the frame gets. */
export interface HeadSaid {
  tests: Test[];
  title: string | null;
  /** Values that do not suit the sentence: a word, then the value. */
  rows: Word[][];
  note: string;
}

export function headSaid(atoms: readonly Atom[], title: string | null, note: string, rows: readonly Row[], measure: Measure): HeadSaid {
  return {
    tests: testsOf(title ? quietOf(atoms) : atoms, measure), title, note,
    rows: rows.map(({ label, atom }) => [...wordsOf([{ t: "w", s: label }], measure), whole(atom, Number.MAX_SAFE_INTEGER, measure)]),
  };
}

/** How wide the frame has to be for its head, so that no test and no sentence is broken in two. `right`: what is kept free beside the first line. */
export function headRoom({ tests, title }: HeadSaid, right: number, measure: Measure): number {
  const rest = TEXT + RIGHT;
  return title ? Math.max(measure(title, true) + TEXT + right, roomFor(tests, rest, rest)) : roomFor(tests, TEXT + right, rest);
}

export interface HeadShape { h: number; lines: TextLine[]; rails: { x: number; y: number; h: number }[]; note: QuietText | null; fix: Fix | null }

/** `withNote`: a folded block does without it. */
export function headShape(said: HeadSaid, W: number, right: number, fix: string | null, withNote: boolean, measure: Measure): HeadShape {
  const first = W - TEXT - right;
  const width = W - TEXT - RIGHT;
  const lines: TextLine[] = [];
  let y = 7;
  if (said.title) {
    lines.push(...titleLines(said.title, first, y, measure));
    y += lines.length * 20;
  }
  const sentence = arrange(said.tests, said.title ? width : first, width, TEXT, y, measure);
  lines.push(...(said.title ? sentence.lines.map((line) => ({ ...line, quiet: true })) : sentence.lines));
  y += sentence.h;
  for (const row of said.rows) {
    const value = row[row.length - 1];
    const label = row.slice(0, -1);
    lines.push({ x: TEXT, y, words: [...label, cutTo(value, Math.max(40, width - widthOf(label) - 4), measure)] });
    y += LINE;
  }
  const note = withNote ? noteText(said.note, width, y, measure) : null;
  if (note) y += note.lines.length * SMALL + 2;
  const amber = fix ? { y, text: fix } : null;
  if (amber) y += LINE;
  return { h: y + 7, lines, rails: sentence.rails, note, fix: amber };
}
