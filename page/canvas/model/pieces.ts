/**
 * One row of a list or an object: added, taken away, moved, or called something else.
 *
 * Every function takes the text of the whole value and gives the new text, or `null` when that can not
 * be. Only the row in question is touched: blanks, line breaks and comments between the rows stay as
 * they were written. Nothing here reaches the script by itself. The new text goes through `setValue`
 * of the editor, and the model decides whether it can stand there.
 */
import { asText, childrenOf, whyNot } from "./edit.ts";
import { readValue } from "./read.ts";
import type { Expr } from "./types.ts";

export type Path = readonly number[];
type Rows = Extract<Expr, { type: "list" | "object" }>;

/** The value at this place, or `null` when there is none. */
export function partAt(whole: string, path: Path): Expr | null {
  let expr: Expr | null | undefined = readValue(whole);
  for (const index of path) expr = expr ? childrenOf(expr)[index] : null;
  return expr ?? null;
}

export const textAt = (whole: string, expr: Pick<Expr, "span">): string => whole.slice(expr.span.from, expr.span.to);

const rowsAt = (whole: string, path: Path): Rows | null => {
  const expr = partAt(whole, path);
  return expr?.type === "list" || expr?.type === "object" ? expr : null;
};

/** Where each row begins and ends, an entry of an object with its name. */
const spansOf = (rows: Rows): { from: number; to: number }[] =>
  rows.type === "list" ? rows.items.map((item) => item.span) : rows.entries.map((entry) => ({ from: entry.keySpan.from, to: entry.value.span.to }));

const splice = (text: string, from: number, to: number, put: string): string => text.slice(0, from) + put + text.slice(to);

/** The new text, when it still can be read and has as many rows as it should have. */
function checked(text: string, path: Path, count: number): string | null {
  const rows = rowsAt(text, path);
  return rows && spansOf(rows).length === count ? text : null;
}

/** A row at the end, written like those before it: on a line of its own when they are. */
function add(whole: string, path: Path, row: string): string | null {
  const rows = rowsAt(whole, path);
  if (!rows) return null;
  const spans = spansOf(rows);
  const last = spans.at(-1);
  const inside = rows.span.from + 1;
  if (!last) {
    const empty = whole.slice(inside, rows.span.to - 1);
    // A comment may stand between the brackets.
    return checked(splice(whole, inside, /^\s*$/.test(empty) ? rows.span.to - 1 : inside, row), path, 1);
  }
  const before = spans.at(-2);
  const between = before ? whole.slice(before.to, last.from) : `,${/^\s*/.exec(whole.slice(inside, last.from))![0] || " "}`;
  return checked(splice(whole, last.to, last.to, (/^\s*,\s*$/.test(between) ? between : ", ") + row), path, spans.length + 1);
}

export const addItem = (whole: string, path: Path, value: string): string | null => (partAt(whole, path)?.type === "list" ? add(whole, path, value) : null);

/** The name of an entry as it is written: with quotes when it needs them. */
export const keyText = (key: string): string => (/^[A-Za-z_]\w*$/.test(key) && whyNot(`{${key}: 0}`) === null ? key : asText(key));

export const addEntry = (whole: string, path: Path, key: string, value: string): string | null =>
  partAt(whole, path)?.type === "object" ? add(whole, path, `${keyText(key)}: ${value}`) : null;

/** The object with this value under this name, new or in the place of the one that is there. "" is an object nobody has begun. */
export function putEntry(whole: string, path: Path, key: string, value: string): string | null {
  const text = whole.trim() === "" ? "{}" : whole;
  const rows = partAt(text, path);
  if (rows?.type !== "object") return null;
  const entry = rows.entries.find((one) => one.key === key);
  return entry ? checked(splice(text, entry.value.span.from, entry.value.span.to, value), path, rows.entries.length) : addEntry(text, path, key, value);
}

/** A name no entry has yet: "name", "name2". */
export function freeKey(rows: Expr): string {
  const used = new Set(rows.type === "object" ? rows.entries.map((entry) => entry.key) : []);
  let key = "name";
  for (let number = 2; used.has(key); number++) key = `name${number}`;
  return key;
}

export function removeRow(whole: string, path: Path, index: number): string | null {
  const rows = rowsAt(whole, path);
  if (!rows) return null;
  const spans = spansOf(rows);
  const [before, own, next] = [spans[index - 1], spans[index], spans[index + 1]];
  if (!own) return null;
  const isBare = (from: number, to: number) => /^[\s,]*$/.test(whole.slice(from, to));
  let [from, to] = [own.from, own.to];
  if (next && isBare(own.to, next.from)) to = next.from;
  else if (!next && before && isBare(before.to, own.from)) from = before.to;
  // A comment stands beside it, and it stays. Only the comma goes along.
  else to += /^\s*,?/.exec(whole.slice(own.to))![0].length;
  return checked(splice(whole, from, to, ""), path, spans.length - 1);
}

/** Puts the row at `from` where the one at `to` is. What stands between the rows stays where it is. */
export function moveRow(whole: string, path: Path, from: number, to: number): string | null {
  const rows = rowsAt(whole, path);
  const spans = rows ? spansOf(rows) : [];
  if (!spans[from] || !spans[to]) return null;
  const texts = spans.map((span) => whole.slice(span.from, span.to));
  texts.splice(to, 0, ...texts.splice(from, 1));
  let next = whole;
  for (let index = spans.length - 1; index >= 0; index--) next = splice(next, spans[index].from, spans[index].to, texts[index]);
  return checked(next, path, spans.length);
}

/** `object`: the text of the object alone. An entry without a name can not be read, and so it can not be saved. */
export function renameKey(object: string, index: number, key: string): string {
  const expr = readValue(object);
  const entry = expr?.type === "object" ? expr.entries[index] : undefined;
  return entry ? splice(object, entry.keySpan.from, entry.keySpan.to, key.trim() === "" ? "" : keyText(key)) : object;
}

/** What the entry is called; "" when the text can not be read just now. */
export function keyAt(object: string, index: number): string {
  const expr = readValue(object);
  return (expr?.type === "object" && expr.entries[index]?.key) || "";
}

/** `{[$name]: 1}`: this name is worked out when the workflow runs. */
export const isWorkedOut = (whole: string, entry: { keySpan: { from: number } }): boolean => whole[entry.keySpan.from] === "[";

/** What the field for a name shows: the blanks one has typed around it as well, as long as it is still that name. */
export const withBlanks = (key: string, typed: string): string => (typed.trim() === key ? typed : key);
