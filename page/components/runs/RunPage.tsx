import { useMemo, useState } from "react";
import { Button } from "@rightplace/ui";
import type { WorkflowRow } from "../../api.js";
import { Icon } from "../../canvas/view/Icon.tsx";
import { isGoing } from "../../canvas/view/run-press.ts";
import { useRun } from "../../canvas/view/use-run.ts";
import { deskOf } from "../../lib/run/desk.ts";
import type { Ways } from "../../lib/run/program.ts";
import type { Runner } from "../../lib/run/runner.ts";
import { runKey, type RunValue, type SavedRun } from "../../lib/saved-runs.ts";
import { HistoryList, useHistory, useWhole } from "./HistoryList.js";
import { LiveOutcome, PastOutcome } from "./RunOutcome.js";
import type { Resources } from "./use-resources.js";
import type { Runs } from "./use-runs.js";
import { ValueChips } from "./ValueFields.js";

/** One saved run: its values, all that came of it here, and the run that goes on now. */
export function RunPage({ run, runs, runner, row, resources, agents, ways, onStart, onEdit, onOpen }: {
  run: SavedRun;
  runs: Runs;
  runner: Runner;
  /** Its workflow; none when that was deleted. */
  row: WorkflowRow | undefined;
  resources: Resources;
  agents: readonly string[];
  ways: Ways;
  onStart(values: readonly RunValue[]): void;
  onEdit(): void;
  onOpen(): void;
}) {
  const desk = useMemo(() => deskOf(runner, runKey(run.workflow, run.id)), [runner, run.workflow, run.id]);
  const live = useRun(desk, (now) => now?.id ?? null);
  const isOn = useRun(desk, isGoing);
  const all = useHistory(runs, run.id);
  const [asked, setAsked] = useState<string | null>(null);
  // What goes on now is shown until somebody chooses another one; then the newest.
  const chosen = asked ?? live ?? all?.[0]?.id ?? null;
  const past = useWhole(runs, chosen !== null && chosen !== live ? chosen : null);
  const start = (values: readonly RunValue[]) => {
    setAsked(null);
    onStart(values);
  };
  return (
    <section className="comp-workflow-runs" aria-label={run.name} data-rp-id={run.id} data-rp-type="workflow.savedRun" data-rp-label={run.name}>
      <header className="comp-workflow-runs__head">
        <b className="comp-workflow-run-cut" title={run.name}>{run.name}</b>
        {row ? <button type="button" className="comp-workflow-runs__of" title={`Open ${row.name}`} onClick={onOpen}><span className="comp-workflow-run-cut">{row.name}</span><Icon name="ArrowRight" size={13} /></button>
          : <span className="comp-workflow-run-quiet">Its workflow was deleted</span>}
        <span className="comp-workflow-runs__space" />
        <Button variant="outline" size="sm" onClick={onEdit}><Icon name="Pencil" size={13} />Edit</Button>
        {isOn ? <Button variant="outline" size="sm" onClick={() => desk.stop()}><Icon name="Square" size={13} />Stop</Button>
          : <Button size="sm" disabled={!row} onClick={() => start(run.values)}><Icon name="Play" size={13} />Run</Button>}
      </header>
      <div className="comp-workflow-runs__two">
        <div className="comp-workflow-runs__left">
          <ValueChips values={run.values} resources={resources} />
          <h3 className="comp-workflow-runs__title">History</h3>
          <HistoryList all={all} chosen={chosen} resources={resources} onChoose={setAsked} />
        </div>
        {chosen !== null && (
          <aside className="comp-workflow-runs__right">
            {chosen === live ? <LiveOutcome desk={desk} agents={agents} ways={ways} onAgain={() => start(run.values)} />
              : past && (
                <PastOutcome past={past}>
                  <div className="wf-panel__section">
                    <ValueChips values={past.values} resources={resources} />
                    <Button variant="outline" size="sm" className="comp-workflow-runs__again" disabled={isOn || !row} onClick={() => start(past.values)}><Icon name="Play" size={13} />Run again with these values</Button>
                  </div>
                </PastOutcome>
              )}
          </aside>
        )}
      </div>
    </section>
  );
}
