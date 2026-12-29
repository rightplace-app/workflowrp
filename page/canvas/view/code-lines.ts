/**
 * Between the code and the steps: which step a line belongs to, and which lines a step has. Lines count
 * from 1, as the code editor counts them.
 */
import { childrenOf } from "../model/edit-condition.ts";
import { thingsOf } from "../model/identity.ts";
import { findStep, lineAt } from "../model/read.ts";
import type { Expr, Script, Span } from "../model/types.ts";
import { between } from "../state/history.ts";

export interface Lines { from: number; to: number }
/** The first column is 1. */
export interface Spot { line: number; column: number }
export interface Range { from: Spot; to: Spot }

/** The innermost step, heading or part a line belongs to; null for an empty line between two steps. */
export function idAtLine(script: Script, line: number): string | null {
  let best: { id: string; size: number } | null = null;
  for (const { id, lines } of thingsOf(script)) {
    const { from, to } = linesOf(script, lines);
    if (line < from || line > to) continue;
    // Of a function that is one line long, and its only step, the step comes later and wins.
    if (best === null || to - from <= best.size) best = { id, size: to - from };
  }
  return best?.id ?? null;
}

/** The lines of a range. The line break at its end belongs to its last line. */
function linesOf(script: Script, span: Span): Lines {
  const last = script.text[span.to - 1] === "\n" ? span.to - 1 : span.to;
  return { from: lineAt(script, span.from), to: lineAt(script, Math.max(last, span.from)) };
}

/** The lines of these steps, headings and parts, in the order of the script. Of a function or an event only the first line. */
export function linesOfIds(script: Script, ids: readonly string[]): Lines[] {
  const wanted = new Set(ids);
  const found: Lines[] = [];
  for (const { id, type, lines, node } of thingsOf(script)) {
    if (!wanted.has(id)) continue;
    if (type === "part") {
      const head = (node as { head: Span | null }).head;
      if (head) found.push(linesOf(script, head));
    } else found.push(linesOf(script, lines));
  }
  return found.sort((a, b) => a.from - b.from);
}

export function spotOf(script: Script, position: number): Spot {
  return { line: lineAt(script, position), column: position - script.text.lastIndexOf("\n", position - 1) };
}

/** The code editor knows one kind of line break only. For it, and for what is compared with it, all are alike. */
export const flat = (text: string): string => text.replace(/\r\n?/g, "\n");

/**
 * The script after something was typed in the code, where all line breaks are alike. Only what was typed is
 * put into the script. The other lines keep the line breaks they have, so nobody changes a line by typing in another.
 */
export function typedInto(script: Pick<Script, "text" | "eol">, typed: string): string {
  const { text, eol } = script;
  const now = flat(typed);
  const before = flat(text);
  if (before === text && eol === "\n") return now;
  const { start, end } = between(before, now);
  const words = now.slice(start, now.length - end).replace(/\n/g, eol);
  /** Where a place of the text with equal line breaks is in the script. */
  const placeOf = (wanted: number): number => {
    let at = 0;
    for (let count = 0; count < wanted; count++) at += text[at] === "\r" && text[at + 1] === "\n" ? 2 : 1;
    return at;
  };
  return text.slice(0, placeOf(start)) + words + text.slice(placeOf(before.length - end));
}

/**
 * Where the cursor belongs after somebody else changed the script around it: with its line. A line that is
 * still there takes it along, also when lines like it were put above it. A line that was changed itself is
 * the same line of its step; in a block that got more steps, that is counted from the end it is closer to.
 * `null` when the step is gone.
 */
export function spotAfter(before: Script, after: Script, { line, column }: Spot): Spot | null {
  const [was, now] = [flat(before.text).split("\n"), flat(after.text).split("\n")];
  let above = 0;
  while (above < Math.min(was.length, now.length) && was[above] === now[above]) above++;
  if (line <= above) return { line, column };
  let below = 0;
  while (below < Math.min(was.length, now.length) - above && was[was.length - 1 - below] === now[now.length - 1 - below]) below++;
  if (line > was.length - below) return { line: line + now.length - was.length, column };
  const own = was[line - 1];
  const next = lineAfter(before, after, line) ?? (now.length === was.length ? line : null);
  if (next === null) return null;
  // The letters before the change stay where they are, those behind it move with it.
  const { start } = between(own, now[next - 1]);
  const at = column - 1 <= start ? column : column + now[next - 1].length - own.length;
  return { line: next, column: Math.max(1, Math.min(at, now[next - 1].length + 1)) };
}

/** The line of its step a line has become; `null` when it belongs to none, or the step is gone. */
function lineAfter(before: Script, after: Script, line: number): number | null {
  const id = idAtLine(before, line);
  if (id === null) return null;
  const [[was], [now]] = [linesOfIds(before, [id]), linesOfIds(after, [id])];
  if (!was || !now) return null;
  return line - was.from <= was.to - line ? Math.min(now.from + line - was.from, now.to) : Math.max(now.to - (was.to - line), now.from);
}

/**
 * Whether the code editor may put a second quote behind the one that is typed here. Not in a comment, and not
 * in a text that is begun before the cursor: there the next quote closes it. Between two quotes with nothing
 * in them it may: the second one can be its own, and Backspace takes both away only as long as it may.
 */
export function mayCloseQuotes(line: string, column: number): boolean {
  let from = -1;
  for (let at = 0; at < column - 1; at++) {
    if (from < 0) {
      if (line[at] === "#") return false;
      if (/["'`]/.test(line[at])) from = at;
    } else if (line[at] === "\\") at++;
    else if (line[at] === line[from]) from = -1;
  }
  return from < 0 || (from === column - 2 && line[column - 1] === line[from]);
}

/** Where a value stands, for a frame around it; `null` when it goes over several lines, where no frame can be. */
export function rangeOf(script: Script, span: Span): Range | null {
  const [from, to] = [spotOf(script, span.from), spotOf(script, span.to)];
  return from.line === to.line && span.from < span.to ? { from, to } : null;
}

function positionOf(script: Script, { line, column }: Spot): number {
  let start = 0;
  for (let at = 1; at < line; at++) start = script.text.indexOf("\n", start) + 1;
  return start + column - 1;
}

/** The value or name at this place of the code; in a condition or a list the one value in it, not all of it. */
export function valueAtSpot(script: Script, spot: Spot): Span | null {
  const id = idAtLine(script, spot.line);
  const step = id === null ? null : findStep(script, id);
  if (!step) return null;
  const position = positionOf(script, spot);
  const isIn = (span: Span) => span.from <= position && position <= span.to;
  const innermost = (expr: Expr, span: Span): Span => {
    const child = childrenOf(expr).find((one) => isIn(one.span));
    return child ? innermost(child, child.span) : span;
  };
  const values = [...step.slots, ...step.ways.flatMap((way) => (way.cond ? [way.cond] : []))];
  // Behind the last letter of one value the next one can begin: "[$a, 1]". Then it is the first.
  const value = values.find((slot) => isIn(slot.span));
  if (value) return innermost(value.expr, value.span);
  const names = [step.result, ...step.makes, ...step.ways.flatMap((way) => [way.result, ...way.makes])];
  return names.find((name) => name && isIn(name.span))?.span ?? null;
}
