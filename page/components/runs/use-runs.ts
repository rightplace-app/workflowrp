// The saved runs of a Resource, what came of each last, and how one is started. The page and the widget use it alike.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Api } from "../../api.js";
import { readScript } from "../../canvas/model/read.ts";
import type { Script } from "../../canvas/model/types.ts";
import { isGoing } from "../../canvas/view/run-press.ts";
import { createHistory, type History, type Past } from "../../lib/run/history.ts";
import type { Runner } from "../../lib/run/runner.ts";
import type { Run } from "../../lib/run/types.ts";
import type { Resources } from "./use-resources.js";
import { readyOf, runKey, titled, type RunValue, type SavedRun } from "../../lib/saved-runs.ts";

/** Another window, an agent or another computer may have written since. */
const LOOK_MS = 15_000;

export interface Runs {
  /** `undefined` until they are read, the newest first. */
  all: readonly SavedRun[] | undefined;
  last: ReadonlyMap<string, Past>;
  history: History;
  /** Goes up when a run came to its end here. */
  ended: number;
  error: unknown;
  again(): Promise<void>;
  /** For the runner: a run is over. */
  onEnd(run: Run): void;
}

export function useRuns(methods: Api): Runs {
  const history = useMemo(() => createHistory(methods.kept()), [methods]);
  const [all, setAll] = useState<readonly SavedRun[] | undefined>(undefined);
  const [last, setLast] = useState<ReadonlyMap<string, Past>>(new Map());
  const [ended, setEnded] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const was = useRef("");
  const again = useCallback(async () => {
    try {
      const [runs, newest] = await Promise.all([methods.runs(), history.last()]);
      const text = JSON.stringify([runs, [...newest.values()].map((one) => one.id)]);
      setError(null);
      if (text === was.current) return;
      was.current = text;
      setAll(runs);
      setLast(newest);
    } catch (failed) {
      setError(failed);
    }
  }, [methods, history]);
  useEffect(() => {
    const look = () => void (document.visibilityState === "hidden" || again());
    look();
    const timer = setInterval(look, LOOK_MS);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [again]);
  const onEnd = useCallback((run: Run) => {
    void history.add(run).catch((failed: unknown) => console.warn("[workflow] the run was not kept:", failed)).then(async () => {
      await again();
      setEnded((count) => count + 1);
    });
  }, [history, again]);
  return { all, last, history, ended, error, again, onEnd };
}

export const CANNOT_BE_READ = "The script of the workflow cannot be read. Open the workflow and repair it first.";

export async function readWorkflow(methods: Api, id: string): Promise<Script> {
  const script = readScript((await methods.get(id)).script);
  if (script.problems.some((problem) => problem.locks)) throw new Error(CANNOT_BE_READ);
  return script;
}

/** What there is now, for a runner that has met a run it does not know. `runs`: the list of the page comes up to it. */
export async function lookAnew(methods: Api, runs: Runs): Promise<(workflow: string, saved: string | null) => boolean> {
  const [workflows, saved] = await Promise.all([methods.list(), methods.runs(), runs.again()]);
  return (workflow, id) => workflows.some((one) => one.id === workflow) && (id === null || saved.some((one) => one.id === id));
}

/** Which of the two a saved run shows: the one this page has, or a newer one that ran in another. */
export function newerOf(live: Run | null, last: Past | undefined): Pick<Run, "id" | "state"> | null {
  return live && (isGoing(live) || !last || live.startedAt >= last.startedAt) ? live : (last ?? null);
}

/** The workflow asks for something that this run does not have. */
export class ValuesWanted extends Error {
  constructor(labels: readonly string[]) {
    super(`The workflow asks for ${labels.length > 1 ? `${labels.slice(0, -1).join(", ")} and ` : ""}${labels[labels.length - 1]}. Fill that in first.`);
  }
}

/** Runs it with the script as it is now. Without `values` with those that are saved now: a list can be older than the last change. */
export async function startRun(methods: Api, runner: Runner, run: Pick<SavedRun, "id" | "workflow">, values: readonly RunValue[] | null, resources: Resources, by: "page" | "widget"): Promise<void> {
  const saved = values ? null : (await methods.runs()).find((one) => one.id === run.id);
  if (saved === undefined) throw new Error("This saved run was deleted.");
  const { workflow } = saved ?? run;
  const script = await readWorkflow(methods, workflow);
  const ready = readyOf(values ?? saved!.values, script.asks);
  if (ready.wrong.length > 0) throw new ValuesWanted(ready.wrong.map((ask) => ask.label));
  runner.start(runKey(workflow, run.id), script, undefined, { values: titled(ready.values, (id) => (resources.all ? resources.nameOf(id) : null)), by });
}
