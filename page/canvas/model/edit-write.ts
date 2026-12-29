/**
 * One change of a statement, written in the first way that says what was asked for.
 *
 * What a statement says is compared, not how it looks: `math.add 1 2` and `math.add(1, 2)` say the same.
 * So whoever changes a value or a name gives several ways to write it, the nicest first, and does not
 * have to know which of them the language takes at this place.
 */
import { finish, refuse, trial } from "./edit-base.ts";
import type { Trial } from "./edit-base.ts";
import { readValue } from "./expr.ts";
import { textOf } from "./read.ts";
import type { Edit, NameRef, Script, Span, Splice, Step } from "./types.ts";

export const CANNOT = "This can not be written here in a way the language understands. Nothing was changed.";

/* ------------------------------------------------------------ what it says */

export type Said = [name: string, text: string];

/** Everything a statement says, so that two ways to write it can be compared. */
export interface Saying {
  values: Said[];
  result: string;
  makes: string[];
  /** Kind, condition, result, names, number of steps. */
  ways: string[][];
}

/** A value without the brackets around it. */
export function bare(text: string): string {
  let expr = readValue(text);
  while (expr?.type === "group") expr = expr.inner;
  return expr ? text.slice(expr.span.from, expr.span.to) : text.trim();
}

export const nameOf = (ref: NameRef | null): string => (ref ? ref.name + ref.path : "");
/** Values of a call are told apart by their order, all others by their key. */
export const labelOf = (key: string): string => (key.startsWith("arg:") ? "" : key.startsWith("named:") ? key.replace(/#\d+$/, "") : key);

function sayingOf(step: Step, say: (span: Span) => string): Saying {
  return {
    values: step.slots.map((slot) => [labelOf(slot.key), say(slot.span)]),
    result: nameOf(step.result),
    makes: step.makes.map(nameOf),
    ways: step.ways.map((way) => [way.kind, way.cond ? bare(say(way.cond.span)) : "", nameOf(way.result), way.makes.map(nameOf).join(" "), String(way.list.items.length)]),
  };
}

function isSame(a: Saying, b: Saying): boolean {
  const values = (saying: Saying) => saying.values.map(([name, text]): Said => [name, bare(text)]).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0));
  return JSON.stringify([values(a), a.result, a.makes, a.ways]) === JSON.stringify([values(b), b.result, b.makes, b.ways]);
}

/** Takes the first way to write it that says what is wanted, and that the runner can read. */
export function write(script: Script, step: Step, label: string, ways: readonly (readonly Splice[])[], change: (saying: Saying) => void, accept?: (now: Trial) => boolean): Edit {
  const wanted = sayingOf(step, (span) => textOf(script, span));
  change(wanted);
  let found: readonly Splice[] | null = null;
  for (const splices of ways) {
    const now = trial(script, step, splices);
    if (!now || now.step.kind === "code") continue;
    const fits = now.step.kind === step.kind && (step.kind === "set" || now.step.name === step.name) && isSame(sayingOf(now.step, now.say), wanted);
    if (!fits && !accept?.(now)) continue;
    const runs = now.runs();
    // When the runner takes none of them, `finish` says why, or that it was like that before.
    if (runs || !found) found = splices;
    if (runs) break;
  }
  return found ? finish(script, { label, splices: [...found], changed: [step.id] }) : refuse(CANNOT);
}

export const at = (position: number, text: string): Splice => ({ span: { from: position, to: position }, text });

/** The value as it is, and in brackets. */
export const both = (text: string): string[] => (readValue(text)?.type === "group" ? [text] : [text, `(${text})`]);

/** An empty place has no blank of its own beside it. */
export function fill(script: Script, span: Span, text: string): Splice {
  if (span.from < span.to) return { span, text };
  const [before, after] = [script.text[span.from - 1] ?? " ", script.text[span.to] ?? " "];
  return { span, text: `${/[\s(]/.test(before) ? "" : " "}${text}${/[\s)]/.test(after) ? "" : " "}` };
}
