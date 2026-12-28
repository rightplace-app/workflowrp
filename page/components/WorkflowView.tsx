import { useEffect, type RefObject } from "react";
import { Button, Input, Textarea } from "@rightplace/ui";
import { Trash2 } from "lucide-react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { Api, WorkflowRow } from "../api.js";
import { CopyContextIcon } from "../lib/CopyContextIcon.js";
import type { EditorView } from "../lib/use-editor-view.js";
import { useWorkflowDraft, type SaveState } from "../lib/use-workflow-draft.js";
import { NAME_MAX } from "./NameModal.js";
import { WorkflowEditor } from "./WorkflowEditor.js";

const DESCRIPTION_MAX = 2000;
const STATE_TEXT: Record<SaveState, string> = { saved: "Saved", unsaved: "Not saved yet", saving: "Saving…", failed: "Not saved" };

/** One workflow: its name, its description and its script. */
export function WorkflowView({ ctx, methods, id, view, onViewChange, flushRef, onCopyContext, onDelete }: {
  ctx: AppletCtx;
  methods: Api;
  id: string;
  view: EditorView;
  onViewChange: (change: EditorView) => void;
  /** Lets the page save what is typed here before it renames or deletes. */
  flushRef: RefObject<(() => Promise<void>) | null>;
  onCopyContext: (workflow: WorkflowRow) => void;
  onDelete: (workflow: WorkflowRow) => void;
}) {
  const draft = useWorkflowDraft(ctx, methods, id);
  const { shown, flush } = draft;

  useEffect(() => {
    flushRef.current = flush;
    return () => {
      if (flushRef.current === flush) flushRef.current = null;
    };
  }, [flush, flushRef]);

  if (!shown) {
    if (draft.missing) return <p className="page-workflow__message">This workflow is no longer here.</p>;
    if (draft.error) return <p className="page-workflow__message" role="alert">{draft.error}</p>;
    return <WorkflowSkeleton />;
  }
  const nameless = !shown.name.trim();

  return (
    <section
      className="comp-workflow-view"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void flush();
        }
      }}
    >
      <header className="comp-workflow-view__toolbar" style={{ height: "var(--toolbar-height)" }}>
        <Input
          size="sm"
          className="comp-workflow-view__name"
          aria-label="Name"
          aria-invalid={nameless}
          placeholder="Name"
          value={shown.name}
          maxLength={NAME_MAX}
          // An empty name is never sent; leaving the field brings the last one back.
          onChange={(event) => draft.edit({ name: event.target.value })}
          onBlur={() => {
            draft.restoreName();
            void flush();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
          }}
        />
        <span className="comp-workflow-view__state" title={draft.error || undefined} aria-live="polite">{STATE_TEXT[draft.state]}</span>
        <Button variant="ghost" size="icon" title="Copy context" aria-label="Copy context" onClick={() => onCopyContext(shown)}><CopyContextIcon /></Button>
        <Button variant="ghost" size="icon" title="Delete" aria-label="Delete" onClick={() => onDelete(shown)}><Trash2 /></Button>
        <Button className="comp-workflow-view__save" disabled={draft.state === "saved" || draft.state === "saving" || draft.conflict} onClick={() => void flush()}>Save</Button>
      </header>
      {draft.conflict && (
        <div className="comp-workflow-view__notice" role="alert">
          <span>This script was changed elsewhere while you were editing it.</span>
          <Button variant="outline" onClick={draft.useTheirs}>Show the other version</Button>
          <Button variant="outline" onClick={draft.keepMine}>Keep mine</Button>
        </div>
      )}
      {draft.missing && <div className="comp-workflow-view__notice" role="alert">This workflow was deleted elsewhere.</div>}
      {draft.state === "failed" && !draft.missing && <div className="comp-workflow-view__notice" role="alert">Not saved: {draft.error}</div>}
      <Textarea
        className="comp-workflow-view__description"
        aria-label="Description"
        placeholder="Add a description"
        rows={1}
        value={shown.description}
        maxLength={DESCRIPTION_MAX}
        onChange={(event) => draft.edit({ description: event.target.value })}
        onBlur={() => void flush()}
      />
      <div className="comp-workflow-view__editor" onBlur={() => void flush()}>
        <WorkflowEditor documentId={`${ctx.resourceId}/${id}`} script={shown.script} onChange={(script) => draft.edit({ script })} view={view} onViewChange={onViewChange} />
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
