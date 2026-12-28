import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Button, Input } from "@rightplace/ui";
import { Info, X } from "lucide-react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { Api, WorkflowRow } from "../api.js";
import type { CodeView, EditorControls } from "../vendor/robinpath-react/entry.js";
import { CopyContextIcon } from "../lib/CopyContextIcon.js";
import type { CanvasViews } from "../lib/canvas-views.js";
import type { EditorView } from "../lib/use-editor-view.js";
import { useFooter, type FooterItem } from "../lib/use-footer.js";
import { useScriptFacts } from "../lib/use-script-facts.js";
import { useWorkflowDraft, type SaveState } from "../lib/use-workflow-draft.js";
import { lineOf, MAIN, type Part } from "../lib/workflow-parts.js";
import { NAME_MAX } from "./DetailsModal.js";
import { WorkflowEditor } from "./WorkflowEditor.js";

const STATE_TEXT: Record<SaveState, string> = { saved: "Saved", unsaved: "Unsaved changes", saving: "Saving…", failed: "Not saved" };
const CURSOR_EVERY_MS = 200;
const PROBLEM = "problem";

/** One workflow: one header row, and its script as nodes or as code. */
export function WorkflowView({ ctx, methods, id, view, views, onViewChange, part, blocks, onPart, onParts, onBlocks, controls, flushRef, onCopyContext, onDetails }: {
  ctx: AppletCtx;
  methods: Api;
  id: string;
  view: EditorView;
  views: CanvasViews;
  onViewChange: (change: EditorView) => void;
  /** The part of the script that is shown: "main", a function, an event or an opened block. */
  part: string;
  blocks: Part[];
  onPart: (part: string) => void;
  /** The script's own parts, whenever they were read; not `readable`: the last ones known. */
  onParts: (id: string, parts: Part[], readable: boolean) => void;
  onBlocks: (blocks: Part[]) => void;
  controls: RefObject<EditorControls | null>;
  /** Lets the page save what is typed here before it renames or deletes. */
  flushRef: RefObject<(() => Promise<void>) | null>;
  onCopyContext: (workflow: WorkflowRow) => void;
  onDetails: (workflow: WorkflowRow) => void;
}) {
  const draft = useWorkflowDraft(ctx, methods, id);
  const { shown, flush } = draft;
  const facts = useScriptFacts(shown?.script);
  const parts = facts?.parts;
  const readable = !facts?.problem;
  const open = [...(facts?.parts ?? []), ...blocks].find((entry) => entry.id === part) ?? MAIN;
  const openLine = open.kind === "function" || open.kind === "event" ? open.line : open.kind === "main" ? 1 : undefined;
  const code = useCodeView(open.kind === "main" ? undefined : openLine);
  const { reveal } = code;

  useEffect(() => {
    flushRef.current = flush;
    return () => {
      if (flushRef.current === flush) flushRef.current = null;
    };
  }, [flush, flushRef]);
  useEffect(() => {
    if (parts) onParts(id, parts, readable);
  }, [id, parts, readable, onParts]);

  // Where the code is shown, opening a part goes to its first line.
  const shownPart = useRef(part);
  useEffect(() => {
    if (shownPart.current === part) return;
    shownPart.current = part;
    if (openLine && code.isShown()) reveal(openLine);
  }, [part, openLine, code, reveal]);

  const problem = facts?.problem ?? "";
  const goToProblem = useCallback(() => {
    controls.current?.showCode();
    reveal(lineOf(problem) ?? 1);
  }, [controls, problem, reveal]);
  const items: FooterItem[] = [];
  if (problem) items.push({ id: PROBLEM, text: "1 problem", title: `${problem}. The nodes show the script as it was before.`.slice(0, 200), tone: "attention" });
  // The steps of what is shown; none is told while the script cannot be read, or for a block.
  const steps = open.kind === "main" ? facts?.steps : open.steps;
  if (!problem && steps !== undefined) items.push({ text: steps === 1 ? "1 step" : `${steps} steps`, tone: "muted" });
  if (code.cursor) items.push({ text: code.cursor, tone: "muted" });
  useFooter(ctx, [shown?.name.trim(), ...(open.kind === "main" ? [] : [open.label])].filter(Boolean).join(" › "), items, (item) => {
    if (item === PROBLEM) goToProblem();
  });

  if (!shown) {
    if (draft.missing) return <p className="page-workflow__message">This workflow is no longer here.</p>;
    if (draft.error) return <p className="page-workflow__message" role="alert">{draft.error}</p>;
    return <WorkflowSkeleton />;
  }

  const headerLeft = (
    <div className="comp-workflow-view__title">
      <span className="comp-workflow-view__name-box" data-name={shown.name || "Name"}>
        <Input
          size="sm"
          className="comp-workflow-view__name"
          aria-label="Name"
          aria-invalid={!shown.name.trim()}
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
      </span>
      {open.kind !== "main" && (
        <span className="comp-workflow-view__part">
          <span className="comp-workflow-view__part-label" title={open.label}>{open.label}</span>
          <Button variant="ghost" size="icon" title="Back to main" aria-label="Back to main" onClick={() => (open.kind === "block" ? controls.current?.closeTab(open.id) : onPart(MAIN.id))}><X /></Button>
        </span>
      )}
      <span className="comp-workflow-view__state" title={draft.error || undefined} aria-live="polite">{STATE_TEXT[draft.state]}</span>
    </div>
  );
  const headerRight = (
    <>
      <Button variant="ghost" size="icon" title="Copy context" aria-label="Copy context" onClick={() => onCopyContext(shown)}><CopyContextIcon /></Button>
      <Button variant="ghost" size="icon" title="Name and description" aria-label="Name and description" onClick={() => onDetails(shown)}><Info /></Button>
    </>
  );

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
      {draft.conflict && (
        <div className="comp-workflow-view__notice" role="alert">
          <span>This script was changed elsewhere while you were editing it.</span>
          <Button variant="outline" onClick={draft.useTheirs}>Show the other version</Button>
          <Button variant="outline" onClick={draft.keepMine}>Keep mine</Button>
        </div>
      )}
      {draft.missing && <div className="comp-workflow-view__notice" role="alert">This workflow was deleted elsewhere.</div>}
      {draft.state === "failed" && !draft.missing && (
        <div className="comp-workflow-view__notice" role="alert">
          <span>Not saved: {draft.error}</span>
          <Button variant="outline" onClick={() => void flush()}>Try again</Button>
        </div>
      )}
      <div className="comp-workflow-view__editor" onBlur={() => void flush()}>
        <WorkflowEditor
          documentId={`${ctx.resourceId}/${id}`}
          script={shown.script}
          onChange={(script) => draft.edit({ script })}
          view={view}
          onViewChange={onViewChange}
          part={part}
          onPart={onPart}
          onBlocks={onBlocks}
          headerLeft={headerLeft}
          headerRight={headerRight}
          controls={controls}
          onCode={code.ready}
          onFixInCode={goToProblem}
          views={views}
          workflow={id}
        />
      </div>
    </section>
  );
}

/** The code editor while it is shown: where its cursor is, and a way to go to a line. It opens at `startLine`. */
function useCodeView(startLine: number | undefined) {
  const [cursor, setCursor] = useState("");
  const editor = useRef<CodeView | null>(null);
  /** A line asked for before the code editor was there. */
  const wanted = useRef<number | null>(null);
  const start = useRef(startLine);
  start.current = startLine;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const reveal = useCallback((line: number) => {
    if (!editor.current) {
      wanted.current = line;
      return;
    }
    editor.current.setPosition({ lineNumber: line, column: 1 });
    editor.current.revealLineInCenter(line);
  }, []);
  const ready = useCallback((shown: CodeView) => {
    editor.current = shown;
    const tell = () => {
      const at = editor.current?.getPosition();
      setCursor(at ? `Ln ${at.lineNumber}, Col ${at.column}` : "");
    };
    tell();
    shown.onDidChangeCursorPosition(() => {
      clearTimeout(timer.current);
      timer.current = setTimeout(tell, CURSOR_EVERY_MS);
    });
    shown.onDidDispose(() => {
      if (editor.current !== shown) return;
      editor.current = null;
      setCursor("");
    });
    const line = wanted.current ?? start.current;
    if (line) reveal(line);
    wanted.current = null;
  }, [reveal]);
  const isShown = useCallback(() => editor.current !== null, []);
  return { cursor, reveal, ready, isShown };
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
