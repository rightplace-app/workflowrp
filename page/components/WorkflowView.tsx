import { useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Button } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { Api, WorkflowRow } from "../api.js";
import type { CanvasViews } from "../lib/canvas-views.js";
import type { ChosenSteps } from "../lib/copy-context.js";
import type { EditorView } from "../lib/editor-view.js";
import type { Runner } from "../lib/run/runner.ts";
import type { Agents } from "../lib/use-agents.js";
import type { Tools } from "../lib/use-tools.js";
import { focusWork } from "../lib/use-focus-back.js";
import { useWorkflowDraft } from "../lib/use-workflow-draft.js";
import type { Part } from "../lib/workflow-parts.js";
import type { Run } from "../lib/run/types.ts";
import { WorkflowEditor, type LineAsked, type NewPart } from "./WorkflowEditor.js";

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
  /** Saves what is typed, and says whether all of it is saved. */
  flushRef: RefObject<(() => Promise<boolean>) | null>;
  onCopyContext: (workflow: WorkflowRow, steps?: ChosenSteps) => void;
  onDetails: (workflow: WorkflowRow) => void;
  /** Runs the workflows of this page. */
  runner: Runner;
  agents: Agents;
  tools: Tools;
  newPart: NewPart | null;
  onNewPart: () => void;
  /** A line somebody wants to see. */
  lineAsked: LineAsked | null;
  onLineShown: () => void;
  /** Hands the error of a run to an agent. */
  onCopyRun: (workflow: WorkflowRow, run: Run) => void;
  /** Gives a text to the clipboard. */
  onCopyText: (text: string) => void;
  /** Leaves a workflow that is gone. */
  onClose: () => void;
}

/** One workflow: what is wrong with saving it, if anything is, and its editor. */
export function WorkflowView({ ctx, methods, id, rows, view, views, onViewChange, part, onPart, onParts, flushRef, onCopyContext, onDetails, runner, agents, tools, newPart, onNewPart, lineAsked, onLineShown, onCopyRun, onCopyText, onClose }: WorkflowViewProps) {
  const draft = useWorkflowDraft(ctx, methods, id);
  const { shown, flush } = draft;
  const scriptRef = useRef<(() => string) | null>(null);
  // RightPlace's footer says why it was not saved. Where there is none, a line above the editor does.
  const hasFooter = ctx.sdk.workspaces?.setFooter !== undefined;

  if (!shown) {
    if (draft.missing) return <p className="page-workflow__message">This workflow is no longer here.</p>;
    if (draft.unread) {
      return (
        <div className="page-workflow__message" role="alert">
          <p>This workflow could not be read: {draft.unread}</p>
          <Button variant="outline" onClick={draft.again}>Try again</Button>
        </div>
      );
    }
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
      {draft.missing ? (
        <Notice key="missing" says="This workflow was deleted elsewhere. What you see here is not on the disk any more.">
          <Button variant="outline" onClick={() => onCopyText(scriptRef.current?.() ?? shown.script)}>Copy the script</Button>
          <Button variant="outline" onClick={() => (onClose(), focusWork())}>Close</Button>
        </Notice>
      ) : draft.conflict ? (
        <Notice key="conflict" says="This script was changed elsewhere while you were editing it.">
          <Button variant="outline" onClick={() => (draft.useTheirs(), focusWork())}>Show the other version</Button>
          <Button variant="outline" onClick={() => (draft.keepMine(), focusWork())}>Keep mine</Button>
        </Notice>
      ) : draft.unread ? (
        <Notice key="unread" says={`It was changed elsewhere, and that could not be read yet: ${draft.unread}. Nothing is saved until then.`}>
          <Button variant="outline" onClick={() => (draft.again(), focusWork())}>Try again</Button>
        </Notice>
      ) : draft.state === "failed" && !hasFooter && (
        <Notice key="failed" says={`Not saved: ${draft.error}`}>
          <Button variant="outline" onClick={() => (draft.again(), focusWork())}>Try again</Button>
        </Notice>
      )}
      {/* Saving takes "Not saved" away for a moment. Its button would be gone before it is pressed. */}
      <div className="comp-workflow-view__editor" onBlur={({ relatedTarget }) => void (relatedTarget?.closest(NOTICE) || flush())}>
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
          scriptRef={scriptRef}
          onCopyContext={(steps) => onCopyContext(shown, steps)}
          onDetails={() => onDetails(shown)}
          others={rows.filter((row) => row.id !== id)}
          readScript={async (other) => (await methods.get(other)).script}
          runner={runner}
          agents={agents}
          tools={tools}
          methods={methods}
          newPart={newPart}
          onNewPart={onNewPart}
          lineAsked={lineAsked}
          onLineShown={onLineShown}
          onCopyRun={(run) => onCopyRun(shown, run)}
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

const NOTICE = ".comp-workflow-view__notice";

/** The line above the editor. "Try again" only takes it away when the answer is there, and it has the keys until then. */
function Notice({ says, children }: { says: string; children: ReactNode }) {
  const line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = line.current;
    return () => {
      if (element?.contains(document.activeElement)) focusWork();
    };
  }, []);
  // A press on a button leaves the keys where they are. In WebKit the button would not get them, and nothing would have them.
  const stay = (event: MouseEvent) => void ((event.target as Element).closest("button") && event.preventDefault());
  return <div ref={line} className="comp-workflow-view__notice" role="alert" onMouseDown={stay}><span>{says}</span>{children}</div>;
}
