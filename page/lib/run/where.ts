/** Brings a place to its step, and a step to its place, with the script as it was read when the run began. */
import { findStep, isAsks, lineAt, placeOfStep, stepsOf, walk } from "../../canvas/model/read.ts";
import type { Script, Step } from "../../canvas/model/types.ts";

const bytes = (letter: string): number => {
  const code = letter.codePointAt(0)!;
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
};

/** The position in the text. The program counts lines and columns from 1, and columns in bytes: "é" is two of them. */
export function positionOf(text: string, line: number, column: number): number | null {
  let from = 0;
  for (let now = 1; now < line; now++) {
    from = text.indexOf("\n", from) + 1;
    if (from === 0) return null;
  }
  if (line < 1) return null;
  const end = text.indexOf("\n", from);
  let left = column - 1;
  let at = from;
  for (const letter of text.slice(from, end < 0 ? text.length : end)) {
    if (left <= 0) break;
    left -= bytes(letter);
    at += letter.length;
  }
  return at;
}

/**
 * The innermost step at this place; `null` when there is none, as for an error between two steps. A step with
 * lines that begin with "@" above it fails at the first of them: there it begins for the language.
 */
export function stepAt(script: Script, line: number, column: number): string | null {
  let at = positionOf(script.text, line, column);
  if (at === null) return null;
  // The program may know the line alone (column 0). Before its first letter there is only the block around it.
  if (column < 1) while (script.text[at] === " " || script.text[at] === "\t") at++;
  let found: Step | null = null;
  // Blocks come before the steps inside them, so the last one that fits is the innermost.
  for (const part of script.parts) walk(part, (step) => {
    if ([step.text, ...step.marks.map((mark) => mark.span)].some(({ from, to }) => from <= at && at <= to)) found = step;
  });
  // For the language a step begins with the `@` lines above it, also with those that say what the workflow asks for.
  const first = found as Step | null;
  if (first === null || !isAsks(first)) return first?.id ?? null;
  const steps = stepsOf(placeOfStep(script, first.id)!.list);
  return steps.slice(steps.indexOf(first)).find((step) => !isAsks(step))?.id ?? null;
}

/** The line a person looks for: that of the step itself, and not of the "@" lines above it, where it begins for the language. */
export function lineShown(script: Script, line: number, column: number): number {
  const step = findStep(script, stepAt(script, line, column) ?? "");
  return step ? Math.max(line, lineAt(script, step.text.from)) : line;
}

/** Where the step begins for the program, as it counts: the other way round than `stepAt`. */
export function placeOf(script: Script, id: string): { line: number; column: number } | null {
  const step = findStep(script, id);
  if (!step) return null;
  // Its "@" lines count, but only those with nothing but space between them and it: a note cuts off what is above it.
  let from = step.text.from;
  const marks = step.marks.map(({ span }) => span);
  const above = stepsOf(placeOfStep(script, id)!.list);
  for (let index = above.indexOf(step) - 1; index >= 0 && isAsks(above[index]); index--) marks.unshift(above[index].text);
  for (const span of marks.reverse()) {
    // A comment at the end of such a line cuts nothing off.
    if (script.text.slice(span.to, from).replace(/^[ \t]*#.*/, "").trim() !== "") break;
    from = span.from;
  }
  const before = script.text.slice(0, from).split("\n");
  return { line: before.length, column: 1 + [...before[before.length - 1]].reduce((sum, letter) => sum + bytes(letter), 0) };
}
