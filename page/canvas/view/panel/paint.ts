/**
 * The lines of a step as the panel shows them: with their numbers, in quiet colours, and with the value
 * marked in which the cursor is.
 */
import { childrenOf } from "../../model/edit.ts";
import { lineAt } from "../../model/read.ts";
import { KEYWORDS, tokensOf } from "../../model/tokens.ts";
import type { Token } from "../../model/tokens.ts";
import type { Script, Span, Splice, Step } from "../../model/types.ts";

/** `word`: one of the language. `value`: a text or a number. `quiet`: a comment. */
export interface Piece { text: string; kind: "" | "word" | "name" | "value" | "quiet"; marked: boolean }
export interface CodeLine { number: number; /** How many blanks it begins with. */ indent: number; pieces: Piece[] }

/** Pieces that stand side by side and are both marked, or both not. */
export function groups(pieces: readonly Piece[]): Piece[][] {
  const all: Piece[][] = [];
  for (const piece of pieces) {
    const last = all.at(-1);
    if (last && last[0].marked === piece.marked) last.push(piece);
    else all.push([piece]);
  }
  return all;
}

/** A place in the script, and what will stand there when it is taken now. */
export interface Mark { span: Span; text: string }

/** From the first to the last letter that an edit changes in this range: for a value that has no place of its own yet. */
export function markFrom({ text }: Pick<Script, "text">, { from, to }: Span, splices: readonly Splice[]): Mark | null {
  const own = splices.filter(({ span }) => span.from >= from && span.to <= to).sort((a, b) => a.span.from - b.span.from);
  if (own.length === 0) return null;
  let at = own[0].span.from;
  let put = "";
  for (const { span, text: next } of own) {
    put += text.slice(at, span.from) + next;
    at = span.to;
  }
  return { span: { from: own[0].span.from, to: at }, text: put };
}

function kindOf(tokens: readonly Token[], index: number): Piece["kind"] {
  const { kind, word } = tokens[index];
  if (kind === "name") return "name";
  if (kind === "number" || kind === "text") return "value";
  if (kind === "comment" || kind === "fence" || kind === "mark") return "quiet";
  if (kind !== "word") return "";
  if (word === "true" || word === "false" || word === "null") return "value";
  // `{key: 1}` and `math.from` only look like words of the language.
  const isPart = tokens[index - 1]?.word === "." || tokens[index + 1]?.word === "." || tokens[index + 1]?.word === ":";
  return KEYWORDS.has(word) && !isPart ? "word" : "";
}

const lineStart = (text: string, at: number): number => (at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1);
const lineEnd = (text: string, at: number): number => (text.indexOf("\n", at) < 0 ? text.length : text.indexOf("\n", at));

/** All lines a range touches, from their first letter to their last. */
export function paint(script: Script, { from, to }: Span, mark?: Mark | null): CodeLine[] {
  const start = lineStart(script.text, from);
  const end = lineEnd(script.text, to);
  let text = script.text.slice(start, end);
  let marked: Span | null = null;
  if (mark && mark.span.from >= start && mark.span.to <= end) {
    const at = mark.span.from - start;
    text = text.slice(0, at) + mark.text + text.slice(mark.span.to - start);
    marked = { from: at, to: at + mark.text.length };
  }

  const pieces: Piece[] = [];
  const add = (a: number, b: number, kind: Piece["kind"]) => {
    // A mark can begin or end inside of a piece, as in a formula.
    for (const cut of marked ? [marked.from, marked.to] : []) {
      if (a < cut && cut < b) {
        add(a, cut, kind);
        return add(cut, b, kind);
      }
    }
    if (a < b) pieces.push({ text: text.slice(a, b), kind, marked: marked !== null && a >= marked.from && b <= marked.to });
  };
  const tokens = tokensOf(text);
  let done = 0;
  tokens.forEach((token, index) => {
    add(done, token.from, "");
    add(token.from, token.to, kindOf(tokens, index));
    done = Math.max(done, token.to);
  });
  add(done, text.length, "");

  const lines: Piece[][] = [[]];
  for (const piece of pieces) {
    piece.text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      const words = part.replace(/\r$/, "");
      if (words !== "") lines.at(-1)!.push({ ...piece, text: words });
    });
  }
  const first = lineAt(script, start);
  return lines.map((line, index): CodeLine => {
    const white = /^[ \t]*/.exec(line[0]?.text ?? "")![0];
    // A blank at the very front only shows how deep the line stands.
    const rest = white === "" ? line : [{ ...line[0], text: line[0].text.slice(white.length) }, ...line.slice(1)].filter((piece) => piece.text !== "");
    return { number: first + index, indent: white.replace(/\t/g, "    ").length, pieces: rest };
  });
}

/** What the panel shows of a step: its statement. Of a block only its first line, the rest are steps of their own. */
export const ownLines = (step: Step): Span => (step.ways.some((way) => !way.inline) ? step.head : step.text);

/** The range with so many lines more above and below it. */
export function around({ text }: Script, { from, to }: Span, lines: number): Span {
  let start = lineStart(text, from);
  let end = lineEnd(text, to);
  for (let count = 0; count < lines; count++) {
    if (start > 0) start = lineStart(text, start - 1);
    // Behind the last line break stands no line.
    if (end + 1 < text.length) end = lineEnd(text, end + 1);
  }
  return { from: start, to: end };
}

/** Where a value stands, by the key of its field. `null` for one that is not written yet. */
export function spanOf(step: Step, key: string, path: readonly number[] = []): Span | null {
  const [, way, rest] = /^(\d+):(.+)$/.exec(key) ?? [];
  const own = way === undefined ? undefined : step.ways[Number(way)];
  const slot = own ? (rest === "cond" ? own.cond : null) : step.slots.find((one) => one.key === key);
  if (slot) {
    let expr = slot.expr;
    for (const index of path) {
      const next = childrenOf(expr)[index];
      if (!next) return slot.span;
      expr = next;
    }
    return path.length > 0 ? expr.span : slot.span;
  }
  if (own) return rest === "result" ? (own.result?.span ?? null) : (own.makes[Number(rest.split(":")[1])]?.span ?? null);
  if (key === "result" || (key === "name" && step.kind === "set")) return step.result?.span ?? null;
  if (key === "name") return step.makes[0]?.span ?? null;
  if (key === "key") return step.makes[1]?.span ?? null;
  if (key === "error") return (step.ways.find((one) => one.kind === "catch")?.makes[0] ?? step.makes[0])?.span ?? null;
  return null;
}
