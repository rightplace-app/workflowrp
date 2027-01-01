/**
 * Where a run went wrong, as the steps show it. The canvas, the step list and the code get this and not the
 * run itself: it changes when a run fails and when the script is changed, and not with a line of the log.
 */
import { findStep, placeOfStep } from "../../canvas/model/read.ts";
import type { Script } from "../../canvas/model/types.ts";
import { isOver } from "./types.ts";
import type { Run } from "./types.ts";
import { lineShown, stepAt } from "./where.ts";
import { problemWords } from "./words.ts";

export interface RunMarks {
  /** The step that failed; `null` when the place belongs to none. */
  step: string | null;
  /** The blocks and the ways around it, by their ids. */
  around: ReadonlySet<string>;
  line: number;
  /** What went wrong, in one sentence. */
  words: string;
}

/** Whether the script says something else by now than the one that ran. */
export const hasChanged = (run: Run, script: Script): boolean => run.script !== script.text;

/**
 * The step where it went wrong, in the script as it is now; `null` when nobody can say. In the text that ran
 * the place itself tells it. After a change only a step that is still known by its id is the same one:
 * at the old line there may stand another one now.
 */
export function failedStep(run: Run, script: Script, isOwn: boolean): string | null {
  const { problem } = run;
  if (!problem || problem.line < 1) return null;
  if (!hasChanged(run, script)) return stepAt(script, problem.line, problem.column);
  return isOwn && problem.step !== null && findStep(script, problem.step) ? problem.step : null;
}

/**
 * `null` when there is nothing to mark: no run, no error with a place, or a script that was changed since. A
 * script that was refused for its last line has its place, too, though no step ran.
 */
export function marksOf(run: Run | null, script: Script): RunMarks | null {
  if (!run?.problem || run.problem.line < 1 || hasChanged(run, script)) return null;
  const step = failedStep(run, script, false);
  return { step, around: aroundOf(script, step), line: lineShown(script, run.problem.line, run.problem.column), words: problemWords(run.problem).text };
}

/** Where the run is now. */
export interface RunPlace {
  step: string | null;
  around: ReadonlySet<string>;
  line: number;
  /** It waits there for an answer, and does not work. */
  isWaiting: boolean;
}

/** `null` when nothing runs, and when the script is another one by now: nobody can say where in it the run is. */
export function placeIn(run: Run | null, script: Script): RunPlace | null {
  if (!run?.at || hasChanged(run, script) || (isOver(run) && run.state !== "waiting")) return null;
  const { line, column } = run.at;
  // By its place and not by an id: the same text read anew has other ids.
  const step = stepAt(script, line, column);
  return { step, around: aroundOf(script, step), line: lineShown(script, line, column), isWaiting: run.state === "waiting" };
}

function aroundOf(script: Script, step: string | null): ReadonlySet<string> {
  const around = new Set<string>();
  for (let place = step === null ? null : placeOfStep(script, step); place?.up; place = placeOfStep(script, place.up.id)) {
    around.add(place.list.id);
    around.add(place.up.id);
  }
  return around;
}
