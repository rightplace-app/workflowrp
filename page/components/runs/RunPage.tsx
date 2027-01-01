import { useMemo, useState, type CSSProperties } from "react";
import { Button } from "@rightplace/ui";
import type { WorkflowRow } from "../../api.js";
import { Icon } from "../../canvas/view/Icon.tsx";
import { Edge } from "../../canvas/view/Edge.tsx";
import { HISTORY_LEAST, OUTCOME } from "../../canvas/view/panel-width.ts";
import { stepOfRun, useRun } from "../../canvas/view/use-run.ts";
import { deskOf } from "../../lib/run/desk.ts";
import type { Ways } from "../../lib/run/program.ts";
import type { Runner } from "../../lib/run/runner.ts";
import { runKey, type RunValue, type SavedRun } from "../../lib/saved-runs.ts";
import { HistoryList, useHistory, useWhole } from "./HistoryList.js";
import { ChosenOutcome, LiveOutcome, type OnError } from "./RunOutcome.js";
import type { Resources } from "./use-resources.js";
import { usePress } from "./use-press.js";
import { newerOf, type Runs } from "./use-runs.js";
import { ValueChips } from "./ValueFields.js";

/** One saved run: its values, all that came of it here, and the run that goes on now. */
export function RunPage({ run, runs, runner, row, resources, agents, ways, width, onWidth, onError, onStart, onEdit, onOpen }: {
  run: SavedRun;
  runs: Runs;
  runner: Runner;
  /** Its workflow; none when that was deleted. */
  row: WorkflowRow | undefined;
  resources: Resources;
  agents: readonly string[];
  ways: Ways;
  /** How wide the outcome was pulled. */
  width?: number;
  onWidth(width: number): void;
  onError: OnError;
  /** `null`: with those that are saved. */
  onStart(values: readonly RunValue[] | null): void;
  onEdit(): void;
  onOpen(): void;
}) {
  const desk = useMemo(() => deskOf(runner, runKey(run.workflow, run.id)), [runner, run.workflow, run.id]);
  const last = runs.last.get(run.id);
  // What this page has of it, unless it ran once more in another one since.
  const live = useRun(desk.seen, (now) => (now && newerOf(now, last) === now ? now.id : null));
  const all = useHistory(runs, run.id);
  useRun(desk.seen, stepOfRun);
  // One that was chosen stays until a new run is shown.
  const [asked, setAsked] = useState<{ id: string; live: string | null } | null>(null);
  const chosen = (asked?.live === live ? asked.id : null) ?? live ?? all?.[0]?.id ?? null;
  const past = useWhole(runs, chosen !== null && chosen !== live ? chosen : null);
  const { isOn, press } = usePress(desk, () => onStart(null));
  return (
    <section className="comp-workflow-runs" aria-label={run.name} data-rp-id={run.id} data-rp-type="workflow.savedRun" data-rp-label={run.name}>
      <header className="comp-workflow-runs__head">
        <b className="comp-workflow-run-cut" title={run.name}>{run.name}</b>
        {row ? <button type="button" className="comp-workflow-runs__of" title={`Open ${row.name}`} onClick={onOpen}><span className="comp-workflow-run-cut">{row.name}</span><Icon name="ArrowRight" size={13} /></button>
          : <span className="comp-workflow-run-quiet">Its workflow was deleted</span>}
        <span className="comp-workflow-runs__space" />
        <Button variant="outline" size="sm" onClick={onEdit}><Icon name="Pencil" size={13} />Edit</Button>
        {isOn ? <Button variant="outline" size="sm" onClick={press}><Icon name="Square" size={13} />Stop</Button>
          : <Button size="sm" disabled={!row} onClick={press}><Icon name="Play" size={13} />Run</Button>}
      </header>
      <div className="comp-workflow-runs__two" style={{ "--wf-run-width": `${width ?? OUTCOME.usual}px` } as CSSProperties}>
        <div className="comp-workflow-runs__left">
          <ValueChips values={run.values} resources={resources} />
          <h3 className="comp-workflow-runs__title">History</h3>
          <HistoryList all={all} live={live === null ? null : desk.seen.get()} chosen={chosen} resources={resources} onChoose={(id) => setAsked({ id, live })} />
        </div>
        {chosen !== null && <Edge of="right" property="--wf-run-width" limits={OUTCOME} beside={HISTORY_LEAST} onWidth={onWidth} />}
        {chosen !== null && (
          <aside className="comp-workflow-runs__right">
            {chosen === live ? <LiveOutcome desk={desk} agents={agents} ways={ways} onError={onError} onAgain={() => onStart(desk.get()?.values ?? null)} />
              : past && (
                <ChosenOutcome chosen={past} onError={onError}>
                  {({ values }) => (
                    <div className="wf-panel__section">
                      <ValueChips values={values} resources={resources} />
                      <Button variant="outline" size="sm" className="comp-workflow-runs__again" disabled={isOn || !row} onClick={() => onStart(values)}><Icon name="Play" size={13} />Run again with these values</Button>
                    </div>
                  )}
                </ChosenOutcome>
              )}
          </aside>
        )}
      </div>
    </section>
  );
}
