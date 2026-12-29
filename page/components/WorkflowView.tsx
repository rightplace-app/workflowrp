import { type RefObject } from "react";
import { Button } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { Api, WorkflowRow } from "../api.js";
import type { CanvasViews } from "../lib/canvas-views.js";
import type { ChosenSteps } from "../lib/copy-context.js";
import type { EditorView } from "../lib/editor-view.js";
import type { Runner } from "../lib/run/runner.ts";
import { useWorkflowDraft } from "../lib/use-workflow-draft.js";
import type { Part } from "../lib/workflow-parts.js";
import { WorkflowEditor, type NewPart } from "./WorkflowEditor.js";

export interface WorkflowViewProps {
  ctx: AppletCtx;
  methods: Api;
  id: string;
  /** All workflows of the Resource; an empty one can begin as a copy of another. */
  rows: readonly WorkflowRow[];
  view: EditorView;
  views: CanvasViews;
  onViewChange: (change: EditorView) => void;
  /** The part of the script that is shown: "main", a function or an event. */
  part: string;
  onPart: (part: string) => void;
  /** The script's own parts, whenever they were read; not `readable`: the last ones known. */
  onParts: (id: string, parts: Part[], readable: boolean) => void;
  /** Lets the page save what is typed here before it renames or deletes. */
  flushRef: RefObject<(() => Promise<void>) | null>;
  onCopyContext: (workflow: WorkflowRow, steps?: ChosenSteps) => void;
  onDetails: (workflow: WorkflowRow) => void;
  /** Runs the workflows of this page. */
  runner: Runner;
  newPart: NewPart | null;
  onNewPart: () => void;
}

/** One workflow: what is wrong with saving it, if anything is, and its editor. */
export function WorkflowView({ ctx, methods, id, rows, view, views, onViewChange, part, onPart, onParts, flushRef, onCopyContext, onDetails, runner, newPart, onNewPart }: WorkflowViewProps) {
  const draft = useWorkflowDraft(ctx, methods, id);
  const { shown, flush } = draft;
  // RightPlace's footer says why it was not saved. Where there is none, a line above the editor does.
  const hasFooter = ctx.sdk.workspaces?.setFooter !== undefined;

  if (!shown) {
    if (draft.missing) return <p className="page-workflow__message">This workflow is no longer here.</p>;
    if (draft.error) return <p className="page-workflow__message" role="alert">{draft.error}</p>;
    return <WorkflowSkeleton />;
  }

  return (
    <section
      className="comp-workflow-view"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void (flushRef.current ?? flush)();
        }
      }}
    >
      {draft.conflict && (
        <div className="comp-workflow-view__notice" role="alert">
          <span>This script was changed elsewhere while you were editing it.</span>
          <Button variant="outline" onClick={draft.useTheirs}>Show the other version</Button>
          <Button variant="outline" onClick={draft.keepMine}>Keep mine</Button>
        </div>
      )}
      {draft.missing && <div className="comp-workflow-view__notice" role="alert">This workflow was deleted elsewhere.</div>}
      {draft.state === "failed" && !draft.missing && !hasFooter && (
        <div className="comp-workflow-view__notice" role="alert">
          <span>Not saved: {draft.error}</span>
          <Button variant="outline" onClick={() => void flush()}>Try again</Button>
        </div>
      )}
      <div className="comp-workflow-view__editor" onBlur={() => void flush()}>
        <WorkflowEditor
          ctx={ctx}
          id={id}
          shown={shown}
          draft={draft}
          view={view}
          onViewChange={onViewChange}
          views={views}
          part={part}
          onPart={onPart}
          onParts={onParts}
          flushRef={flushRef}
          onCopyContext={(steps) => onCopyContext(shown, steps)}
          onDetails={() => onDetails(shown)}
          others={rows.filter((row) => row.id !== id)}
          readScript={async (other) => (await methods.get(other)).script}
          runner={runner}
          newPart={newPart}
          onNewPart={onNewPart}
        />
      </div>
    </section>
  );
}

export function WorkflowSkeleton() {
  return (
    <div className="comp-workflow-skeleton" role="status" aria-label="Loading">
      <span className="comp-workflow-skeleton__bar" style={{ width: "30%" }} />
      <span className="comp-workflow-skeleton__bar" style={{ width: "55%" }} />
      <span className="comp-workflow-skeleton__bar" style={{ width: "45%" }} />
    </div>
  );
}
