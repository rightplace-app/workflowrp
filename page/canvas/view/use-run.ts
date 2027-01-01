/** The run in React. */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Script } from "../model/types.ts";
import { placeIn } from "../../lib/run/marks.ts";
import type { RunPlace } from "../../lib/run/marks.ts";
import type { RunDesk } from "../../lib/run/desk.ts";
import { isOver } from "../../lib/run/types.ts";
import type { Run } from "../../lib/run/types.ts";

const never = () => () => undefined;

/**
 * One thing of the last run. A run changes with every line of its log, up to once for each picture of the
 * screen, so whatever does not show the log asks for something that stays the same meanwhile.
 */
export function useRun<T>(desk: Pick<RunDesk, "get" | "subscribe"> | undefined, pick: (run: Run | null) => T): T {
  const read = () => pick(desk?.get() ?? null);
  return useSyncExternalStore(desk?.subscribe ?? never, read, read);
}

/** What a step takes so long for is worth going there. */
export const LASTS_MS = 500;

const idOf = (run: Run | null) => run?.id ?? null;
const placeOfRun = (run: Run | null) => run?.at ?? null;
/** Where the run is in this script; `null` when it does not run. Whoever asks is drawn again with each step. */
export function useRunPlace(desk: RunDesk | undefined, script: Script): RunPlace | null {
  const at = useRun(desk, placeOfRun);
  const told = useRun(desk, stepOfRun);
  // Not before the run itself is shown.
  const isSeen = useRun(desk?.seen, idOf) === idOf(desk?.get() ?? null);
  return useMemo(() => (at && desk && isSeen ? placeIn(desk.get(), script) : null), [at, told, script, isSeen]);
}

/** It works: nothing can be changed. One that waits for an answer may take days, and does not hold anybody up. */
export const isWorking = (run: Run | null): boolean => run !== null && !isOver(run);

/** What changes only when a run begins, goes over into another state, or ends. */
export const stepOfRun = (run: Run | null): string => (run ? `${run.id} ${run.state}` : "");

/** The time now. While the run goes on, whoever asks is drawn again with each of its seconds. */
export function useClock(run: Run | null): number {
  const [, tick] = useState(0);
  const from = run && !isOver(run) ? run.startedAt : null;
  useEffect(() => {
    if (from === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const gone = (((Date.now() - from) % 1_000) + 1_000) % 1_000;
      // A little later than the second, or it would still be the old one.
      timer = setTimeout(() => {
        tick((count) => count + 1);
        next();
      }, 1_005 - gone);
    };
    next();
    return () => clearTimeout(timer);
  }, [from]);
  return Date.now();
}
