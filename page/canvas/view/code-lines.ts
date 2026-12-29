/**
 * Between the code and the steps: which step a line belongs to, and which lines a step has. Lines count
 * from 1, as the code editor counts them.
 */
import { thingsOf } from "../model/identity.ts";
import { lineAt } from "../model/read.ts";
import type { Script, Span } from "../model/types.ts";

export interface Lines { from: number; to: number }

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
