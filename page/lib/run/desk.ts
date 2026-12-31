/** The runs of one workflow, as its editor needs them. */
import type { Script } from "../../canvas/model/types.ts";
import type { Asked, Runner } from "./runner.ts";
import type { LeftOut, Run } from "./types.ts";

export interface RunDesk {
  /** The last run. The same object while nothing changed. */
  get(): Run | null;
  subscribe(listener: () => void): () => void;
  /** False while it still runs. */
  start(script: Script, leftOut: LeftOut, from?: string): boolean;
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
    canBegin: () => runner.hasLast(workflow),
    start(script, leftOut, from) {
      if (!runner.start(workflow, script, leftOut, from === undefined ? {} : { from })) return false;
      own.clear();
      own.add(get()!.id);
      return true;
    },
    stop: () => runner.stop(workflow),
    answer: (asked, answer) => runner.answer(workflow, asked, answer),
    askOther: (asked, agent) => void runner.askOther(workflow, asked, agent),
    isOwn: (run) => own.has(run.id),
  };
}
