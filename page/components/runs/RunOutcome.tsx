import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { readScript } from "../../canvas/model/read.ts";
import { Get } from "../../canvas/view/panel/Get.tsx";
import { RunBody, Wrong } from "../../canvas/view/panel/Run.tsx";
import { useClock } from "../../canvas/view/use-run.ts";
import { calmed } from "../../lib/run/calm.ts";
import type { RunDesk } from "../../lib/run/desk.ts";
import type { PastWhole } from "../../lib/run/history.ts";
import type { Ways } from "../../lib/run/program.ts";
import type { Spot } from "../../lib/run/spot.ts";
import type { Run, RunState } from "../../lib/run/types.ts";
import { clockWords, isToGet, stateWords, tookWords } from "../../lib/run/words.ts";
import { CircleCheck, CircleX, LoaderCircle, Square, UserCheck, Circle } from "lucide-react";

const PICTURES = { done: CircleCheck, failed: CircleX, refused: CircleX, stopped: Square, waiting: UserCheck, starting: LoaderCircle, running: LoaderCircle, stopping: LoaderCircle } as const;
const NAMES: Record<RunState, string> = { done: "Done", failed: "Failed", refused: "Not run", stopped: "Stopped", waiting: "Waiting for an answer", starting: "Running", running: "Running", stopping: "Stopping" };

export function StateIcon({ state }: { state: RunState | null }) {
  const Picture = state ? PICTURES[state] : Circle;
  const name = state ? NAMES[state] : "Not run yet";
  return <span className={`comp-workflow-run-state comp-workflow-run-state--${state ?? "none"}`} role="img" aria-label={name} title={name}><Picture size={15} strokeWidth={1.75} /></span>;
}

const DAY = 86_400_000;
/** `14:20`, `Yesterday 17:12`, `Mon 09:00`, `3 Dec 09:00`. `isShort`: without the time when it was not today. */
export function whenWords(at: number, now = Date.now(), isShort = false): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const ago = Math.round((day(now) - day(at)) / DAY);
  if (ago <= 0) return clockWords(at);
  const date = new Date(at);
  const name = ago === 1 ? "Yesterday" : ago < 7 ? date.toLocaleDateString("en-GB", { weekday: "short" }) : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return isShort ? name : `${name} ${clockWords(at)}`;
}

const NO_SCRIPT = readScript("");

/** The run that goes on now, or the last one of this page: its questions, its result and its log. */
export interface OnError {
  /** Opens the workflow where it went wrong. Not there when it was deleted. */
  onSpot?(spot: Spot): void;
  /** Hands the error to an agent. */
  onCopy?(run: Run): void;
}

export function LiveOutcome({ desk, agents, ways, onAgain, onError }: { desk: RunDesk; agents?: readonly string[]; ways?: Ways; onAgain(): void; onError?: OnError }) {
  const calm = useMemo(() => calmed(desk.seen), [desk]);
  const run = useSyncExternalStore(calm.subscribe, calm.get);
  const now = useClock(run);
  if (!run) return null;
  const get = ways && run.problem && isToGet(run.problem) && <Get key={run.id} ways={ways} isComing={run.problem.code === "downloading"} endedAt={run.endedAt} onReady={onAgain} />;
  return <Outcome run={run} words={stateWords(run, now)} desk={desk} agents={agents} get={get} onError={onError} />;
}

/** One from the history, as `useWhole` has it. */
export function ChosenOutcome({ chosen: { whole, isOld }, onError, children }: { chosen: { whole: PastWhole | null; isOld: boolean }; onError?: OnError; children?(past: PastWhole): ReactNode }) {
  if (!whole) return <p className="comp-workflow-run-widget__note" role="alert">This run could not be read.</p>;
  return <div className="comp-workflow-run-chosen" inert={isOld}><PastOutcome past={whole} onError={onError}>{children?.(whole)}</PastOutcome></div>;
}

/** One from the history. */
function PastOutcome({ past, onError, children }: { past: PastWhole; onError?: OnError; children?: ReactNode }) {
  const run = useMemo((): Run => ({ ...past, workflow: "", script: "", leftOut: { steps: 0, values: 0 } }), [past]);
  return <Outcome run={run} words={`${NAMES[run.state]}, ${whenWords(run.startedAt)}, ${tookWords(run.endedAt! - run.startedAt)}`} onError={onError}>{children}</Outcome>;
}

function Outcome({ run, words, desk, agents, get, onError, children }: { run: Run; words: string; desk?: RunDesk; agents?: readonly string[]; get?: ReactNode; onError?: OnError; children?: ReactNode }) {
  const isOfScript = run.problem !== null && run.problem.line > 0;
  return (
    <div className="comp-workflow-run-outcome" aria-label="Run">
      <div className="comp-workflow-run-outcome__head"><StateIcon state={run.state} /><b>{words}</b></div>
      <div className="wf-panel__body wf-panel__body--run">
        <RunBody run={run} desk={desk} agents={agents}>
          {run.problem && <Wrong run={run} script={NO_SCRIPT} isOwn={false} get={get} onSpot={isOfScript ? onError?.onSpot : undefined} onCopy={onError?.onCopy && !get ? () => onError.onCopy!(run) : undefined} />}
          {children}
        </RunBody>
      </div>
    </div>
  );
}
