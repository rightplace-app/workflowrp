/** The runs of one workflow, as its editor needs them. */
import type { Script } from "../../canvas/model/types.ts";
import type { Asked, Runner } from "./runner.ts";
import type { LeftOut, Run } from "./types.ts";

export interface RunDesk {
  /** The last run. The same object while nothing changed. */
  get(): Run | null;
  subscribe(listener: () => void): () => void;
  /** False while it still runs. */
  start(script: Script, leftOut: LeftOut): boolean;
  stop(): void;
  /** The person's answer to the question it waits with. */
  answer(asked: Asked, yes: boolean): Promise<boolean>;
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
    start(script, leftOut) {
      if (!runner.start(workflow, script, leftOut)) return false;
      own.clear();
      own.add(get()!.id);
      return true;
    },
    stop: () => runner.stop(workflow),
    answer: (asked, yes) => runner.answer(workflow, asked, yes),
    isOwn: (run) => own.has(run.id),
  };
}
