/**
 * Between the code and the steps: which step a line belongs to, and which lines a step has. Lines count
 * from 1, as the code editor counts them.
 */
import { childrenOf } from "../model/edit-condition.ts";
import { thingsOf } from "../model/identity.ts";
import { findStep, lineAt } from "../model/read.ts";
import type { Expr, Script, Span } from "../model/types.ts";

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

/**
 * Where the cursor belongs after somebody else changed the script around it: with its step, on the same line
 * of it. In a block that got more steps, that is counted from the end it is closer to. `null` when the step is gone.
 */
export function spotAfter(before: Script, after: Script, { line, column }: Spot): Spot | null {
  const id = idAtLine(before, line);
  if (id === null) return null;
  const [[was], [now]] = [linesOfIds(before, [id]), linesOfIds(after, [id])];
  if (!was || !now) return null;
  const next = line - was.from <= was.to - line ? Math.min(now.from + line - was.from, now.to) : Math.max(now.to - (was.to - line), now.from);
  return { line: next, column: Math.min(column, after.text.split("\n")[next - 1].length + 1) };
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
