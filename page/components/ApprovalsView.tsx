import { Button } from "@rightplace/ui";
import type { WorkflowRow } from "../api.js";
import { Asked } from "../canvas/view/panel/Run.tsx";
import type { Run } from "../lib/run/types.ts";
import { APPROVALS, clockWords, NOTHING_WAITS, STOP } from "../lib/run/words.ts";

/** Everything that waits for the person, from all workflows of this Applet: the oldest question first. */
export function ApprovalsView({ waiting, rows, resourceId, onAnswer, onOpen, onStop }: {
  waiting: readonly Run[];
  rows: readonly WorkflowRow[];
  resourceId?: string;
  onAnswer(workflow: string, asked: { run: string; askedAt: number }, yes: boolean): Promise<boolean>;
  /** Shows the workflow with its run. */
  onOpen(workflow: string): void;
  onStop(workflow: string): void;
}) {
  const around = waiting.map((run) => `${run.id} ${run.question!.askedAt}`).join();
  return (
    <section className="comp-workflow-approvals" aria-label={APPROVALS}>
      <h2 className="comp-workflow-approvals__title">{APPROVALS}</h2>
      {waiting.length === 0 && <p className="comp-workflow-approvals__none">{NOTHING_WAITS}</p>}
      {waiting.map((run) => {
        const name = rows.find((row) => row.id === run.workflow)?.name ?? "Workflow";
        return (
          <article key={run.id} className="comp-workflow-approvals__card" data-rp-id={run.id} data-rp-type="workflow.approval" data-rp-label={run.question!.text} data-rp-source={resourceId}>
            <div className="comp-workflow-approvals__head">
              <button type="button" className="wf-link" onClick={() => onOpen(run.workflow)}>{name}</button>
              <span>{askedWords(run.question!.askedAt)}</span>
              <Button variant="ghost" className="comp-workflow-approvals__stop" onClick={() => onStop(run.workflow)}>{STOP}</Button>
            </div>
            <Asked key={`${run.id} ${run.question!.askedAt}`} question={run.question!} around={around} onAnswer={(yes, askedAt) => onAnswer(run.workflow, { run: run.id, askedAt }, yes)} />
          </article>
        );
      })}
    </section>
  );
}

/** `10:42`, and with its day when that is not today. */
function askedWords(at: number): string {
  const day = new Date(at);
  return day.toDateString() === new Date().toDateString() ? clockWords(at) : `${day.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${clockWords(at)}`;
}
