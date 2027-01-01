/** The line a run stopped at, as it was then: a run from the history does not keep its script. */
import { numbersOf, inPart } from "../../canvas/model/names.ts";
import { readScript } from "../../canvas/model/read.ts";
import type { Script } from "../../canvas/model/types.ts";
import type { Problem } from "./types.ts";
import { beginningOf } from "./result.ts";
import { lineShown, stepAt } from "./where.ts";

export interface Spot {
  line: number;
  /** 0 when only the line is known. */
  column: number;
  /** What the line said. */
  code: string;
  /** "2", or "2 in makeInvoice"; "" when it belongs to no step. */
  step: string;
}

const CODE_MAX = 300;

/** `text`: the script that ran. `null` when the error has no place. */
export function spotOf(text: string, problem: Problem | null): Spot | null {
  if (!problem || problem.line < 1) return null;
  const script = readScript(text);
  const at = lineShown(script, problem.line, problem.column);
  const line = text.split(/\r?\n/)[at - 1];
  if (line === undefined) return null;
  const step = stepAt(script, problem.line, problem.column);
  return { line: at, column: at === problem.line ? problem.column : 0, code: beginningOf(line.trim(), CODE_MAX), step: step === null ? "" : `${numbersOf(script).get(step)} ${inPart(script, step, "main")}`.trim() };
}

/** Where that line is in the script as it is now. `isSure`: it says the same as then. */
export function lineNow(script: Pick<Script, "text">, { line, code }: Pick<Spot, "line" | "code">): { line: number; isSure: boolean } {
  const lines = script.text.split(/\r?\n/);
  const isIt = (text: string | undefined) => text !== undefined && code !== "" && beginningOf(text.trim(), CODE_MAX) === code;
  if (isIt(lines[line - 1])) return { line, isSure: true };
  const same = lines.flatMap((text, at) => (isIt(text) ? [at + 1] : []));
  return same.length === 1 ? { line: same[0], isSure: true } : { line: Math.min(line, lines.length), isSure: false };
}
