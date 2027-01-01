/** The runs of one workflow, as its editor needs them. */
import type { Script } from "../../canvas/model/types.ts";
import type { RunValue } from "../saved-runs.ts";
import type { Asked, Runner } from "./runner.ts";
import { seenOf } from "./seen.ts";
import type { LeftOut, Run } from "./types.ts";

export interface RunDesk {
  /** The last run. The same object while nothing changed. */
  get(): Run | null;
  subscribe(listener: () => void): () => void;
  /** What is drawn: a run that is over in a moment does not flash (`seen.ts`). */
  seen: Pick<RunDesk, "get" | "subscribe">;
  /** False while it still runs. */
  start(script: Script, leftOut: LeftOut, from?: string, values?: readonly RunValue[]): boolean;
  /** A run can begin with a step in the middle: the last one has what the steps before it gave. */
  canBegin(): boolean;
  stop(): void;
  /** The person's answer to the question it waits with. */
  answer(asked: Asked, answer: unknown): Promise<boolean>;
  /** Puts the question to another agent. */
  askOther(asked: Asked, agent: string): void;
  /**
   * Whether this run began in this very editor. Only then a step has the id it had when it ran: a workflow
   * that was left and opened again is read anew, and "s5" may be another step.
   */
  isOwn(run: Run): boolean;
}

export function deskOf(runner: Runner, workflow: string): RunDesk {
  const own = new Set<string>();
  const get = () => runner.get(workflow);
  return {
    get,
    subscribe: runner.subscribe,
    seen: { get: () => seenOf(runner).get(workflow), subscribe: seenOf(runner).subscribe },
    canBegin: () => runner.hasLast(workflow),
    start(script, leftOut, from, values) {
      if (!runner.start(workflow, script, leftOut, { ...(from === undefined ? {} : { from }), ...(values ? { values } : {}) })) return false;
      // The run before is still shown for a moment.
      const [last] = [...own].slice(-1);
      own.clear();
      if (last) own.add(last);
      own.add(get()!.id);
      return true;
    },
    stop: () => runner.stop(workflow),
    answer: (asked, answer) => runner.answer(workflow, asked, answer),
    askOther: (asked, agent) => void runner.askOther(workflow, asked, agent),
    isOwn: (run) => own.has(run.id),
  };
}
