import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useToast } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { messageOf, type Api, type Workflow } from "../api.js";
import type { CanvasEditor } from "../canvas/state/editor.ts";
import { Editor, type CodeCursor, type EditorControls, type EditorLeft, type Mode, type Places, type Saving } from "../canvas/view/Editor.tsx";
import { partLabel } from "../canvas/view/trail.ts";
import { setPlace, setView, type CanvasViews } from "../lib/canvas-views.js";
import { chosenSteps } from "../lib/chosen-steps.js";
import type { ChosenSteps } from "../lib/copy-context.js";
import { firstMode, type EditorView } from "../lib/editor-view.js";
import { deskOf } from "../lib/run/desk.ts";
import { lineNow } from "../lib/run/spot.ts";
import type { Run } from "../lib/run/types.ts";
import { stepAt } from "../lib/run/where.ts";
import type { Runner } from "../lib/run/runner.ts";
import { withTyped } from "../lib/typed-with.ts";
import type { WorkflowDraft } from "../lib/use-workflow-draft.js";
import { useWorkflowEditor } from "../lib/use-workflow-editor.js";
import { savedWords } from "../lib/when.ts";
import { rowFor, type Part } from "../lib/workflow-parts.js";
import type { Agents } from "../lib/use-agents.js";
import type { AgentChoices } from "../canvas/view/values/AgentPicker.tsx";
import { AgentFace, programName } from "./AgentFace.js";
import { AgentsList, AgentState } from "./AgentsList.js";
import type { Ask } from "../canvas/model/asks.ts";
import type { RunValue } from "../lib/saved-runs.ts";
import { RunValues } from "./runs/RunValues.js";
import type { Tools } from "../lib/use-tools.js";
import { WorkflowFooter } from "./WorkflowFooter.js";

export interface WorkflowEditorProps {
  ctx: AppletCtx;
  id: string;
  shown: Workflow;
  draft: WorkflowDraft;
  view: EditorView;
  onViewChange(change: EditorView): void;
  views: CanvasViews;
  part: string;
  onPart(part: string): void;
  onParts(id: string, parts: Part[], readable: boolean): void;
  /** Lets the page around save what is typed here, also the word in an open field. */
  /** Saves what is typed, and says whether all of it is saved. */
  flushRef: RefObject<(() => Promise<boolean>) | null>;
  /** Gives the script with all that was typed, for a workflow that is gone. */
  scriptRef: RefObject<(() => string) | null>;
  /** Hands these steps to an agent, or without any the whole workflow. */
  onCopyContext(steps?: ChosenSteps): void;
  onDetails(): void;
  /** The other workflows, to begin an empty one with. */
  others: readonly { id: string; name: string }[];
  readScript(id: string): Promise<string>;
  runner: Runner;
  /** Who answers questions, and how they are managed. */
  agents: Agents;
  /** The steps there are, with the tools of the Applets. */
  tools: Tools;
  methods: Api;
  /** The sidebar asks for a new function or event of this workflow. It is made here, where its name is typed. */
  newPart: NewPart | null;
  onNewPart(): void;
  lineAsked: LineAsked | null;
  onLineShown(): void;
  onCopyRun(run: Run): void;
}

/** `code`: what the line said when the run stopped there; "" when nobody knows. Without it the number alone counts. */
export interface LineAsked { workflow: string; line: number; column?: number; code?: string }

export type NewPart = "function" | "event";

/** The one place where the editor meets the page: the workflow's name and saving above it, its footer below it. */
export function WorkflowEditor({ ctx, id, shown, draft, view, onViewChange, views, part, onPart, onParts, flushRef, scriptRef, onCopyContext, onDetails, others, readScript, runner, agents, tools, methods, newPart, onNewPart, lineAsked, onLineShown, onCopyRun }: WorkflowEditorProps) {
  const toast = useToast();
  const { edit, flush, isSaved } = draft;
  const onScript = useCallback((script: string, seen: number) => edit({ script }, seen), [edit]);
  const editor = useWorkflowEditor({ ctx, id, script: shown.script, revision: draft.revision, from: draft.from, over: draft.over, onScript, part, onPart, onParts, view, onView: onViewChange, views, catalog: tools.catalog });

  const [mode, setMode] = useState<Mode>(() => views.of(id)?.place?.mode ?? firstMode(view));
  const changeMode = useCallback((next: Mode) => {
    editor.leave();
    setMode(next);
    onViewChange({ mode: next });
    views.change(setPlace(id, { mode: next }));
  }, [editor, onViewChange, views, id]);
  /** How the editor was left: the widths are the same for all workflows, the run belongs to this one. */
  const [left] = useState<EditorLeft>(() => ({ ...view, run: views.of(id)?.place?.run, full: views.of(id)?.place?.full }));
  const onLeft = useCallback(({ run: isRun, full, ...change }: EditorLeft) => {
    if (Object.keys(change).length > 0) onViewChange(change);
    if (isRun !== undefined || full !== undefined) views.change(setPlace(id, { run: isRun, full }));
  }, [onViewChange, views, id]);

  const showSteps = () => {
    if (mode === "code") changeMode("edit");
  };

  const leaveAndSave = useCallback(() => {
    editor.leave();
    // What could not be written stands in the editor alone.
    return flush().then(() => isSaved() && editor.get().unsaved.length === 0 && !editor.get().typing?.outside);
  }, [editor, flush, isSaved]);
  useEffect(() => {
    flushRef.current = leaveAndSave;
    return () => {
      if (flushRef.current === leaveAndSave) flushRef.current = null;
    };
  }, [leaveAndSave, flushRef]);
  useEffect(() => {
    scriptRef.current = () => (editor.leave(), withTyped(editor.get()));
    return () => void (scriptRef.current = null);
  }, [editor, scriptRef]);

  const places = useMemo<Places>(() => ({
    of: (one) => views.of(id)?.views[rowOfPart(editor, one.id)],
    keep: (one, place) => views.change(setView(id, rowOfPart(editor, one.id), place)),
  }), [views, id, editor]);

  const [agentsAre, setAgents] = useState<"list" | "connect" | null>(() => (views.of(id)?.place?.agents ? "list" : null));
  const isAgentsOn = agentsAre !== null;
  useEffect(() => views.change(setPlace(id, { agents: isAgentsOn })), [views, id, isAgentsOn]);
  const choices = useMemo<AgentChoices>(() => ({
    agents: agents.agents.filter((agent) => agent.isAllowed).map(({ connectionId, name, program, state }) => ({
      name,
      program: programName(program),
      face: <AgentFace ctx={ctx} connectionId={connectionId} name={name} size={22} />,
      state: <AgentState state={state} />,
    })),
    onConnect: () => setAgents("connect"),
    onManage: () => setAgents("list"),
  }), [ctx, agents.agents]);
  const allSteps = useMemo(() => ({ again: tools.again, none: tools.none }), [tools]);
  const controls = useRef<EditorControls>(null);
  const run = useMemo(() => deskOf(runner, id), [runner, id]);
  const [cursor, setCursor] = useState<CodeCursor | null>(null);
  const turns = useRef(0);
  const [asking, setAsking] = useState<{ asks: readonly Ask[]; begin(values: readonly RunValue[]): void; /** Asked once more, the fields are made anew. */ turn: number } | null>(null);

  /* ------------------------------------------- how it was saved, and an empty one */

  const saving: Saving = draft.missing ? { text: "Not saved", isBad: true, title: "This workflow was deleted elsewhere." }
    // Nothing is written while the page asks which of two versions counts.
    : draft.conflict ? { text: "Not saved", isBad: true, title: "This script was changed elsewhere while you were editing it." }
    : draft.state === "failed" ? { text: "Not saved", isBad: true, title: draft.error }
    : draft.state === "saving" || draft.state === "unsaved" ? { text: "Saving…", isBad: false }
    : { text: "Saved", isBad: false, ...(shown.updatedAt ? { title: () => savedWords(shown.updatedAt) } : {}) };

  /** A script from elsewhere begins an empty workflow. It is the person's own doing, and "Undo" takes it out again. */
  const beginWith = (script: string) => {
    editor.cancel();
    editor.receive(script, "code");
  };
  const paste = async () => {
    let text = "";
    try {
      text = (await ctx.sdk.clipboard?.read()) ?? "";
    } catch {
      // This page may not look into the clipboard on its own. The person can still paste into the code.
      changeMode("code");
      controls.current?.openInCode(1);
      toast({ title: "Paste the script here", message: "Press ⌘V in the code.", severity: "info" });
      return;
    }
    if (text.trim() === "") toast({ title: "Nothing to paste", message: "Copy a script first.", severity: "info" });
    else beginWith(text);
  };
  const copyFrom = async (other: string) => {
    try {
      beginWith(await readScript(other));
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const ways = useMemo(() => {
    const { setup } = ctx.sdk;
    return { look: methods.program, ...(setup ? { setup: () => setup.open() } : {}) };
  }, [ctx, methods]);
  useEffect(() => {
    // The card for the first step is open from the start, so that one can type at once.
    const { script } = editor.get();
    if (script.text.trim() === "" && !editor.get().adding && editor.get().unfinished.length === 0) editor.openAdd({ list: script.parts[0].list.id, at: 0 });
  }, [editor]);

  useEffect(() => {
    if (newPart === null) return;
    onNewPart();
    showSteps();
    const { script, part: at } = editor.get();
    const { list } = script.parts.find((one) => one.id === at) ?? script.parts[0];
    editor.openAdd({ list: list.id, at: list.items.length });
    if (editor.get().adding) editor.pick(newPart === "event" ? "on" : "def");
  }, [newPart]);

  useEffect(() => {
    if (lineAsked === null) return;
    onLineShown();
    const { script } = editor.get();
    const { line, isSure } = lineAsked.code === undefined ? { line: lineAsked.line, isSure: true } : lineNow(script, { line: lineAsked.line, code: lineAsked.code });
    const step = isSure && !script.problems.some((problem) => problem.locks) ? stepAt(script, line, lineAsked.column ?? 0) : null;
    // Also beside the code: the panel is about the chosen step.
    if (step) controls.current?.goToStep(step);
    if (!step || mode === "code") controls.current?.openInCode(line);
    if (!isSure) toast({ title: "The workflow was changed since", message: `The run stopped at line ${lineAsked.line}. Something else may stand there now.`, severity: "info" });
  }, [lineAsked]);

  const copyContext = (ids: readonly string[] | null) => {
    if (ids === null) return onCopyContext();
    const { script, part: at } = editor.get();
    const steps = chosenSteps({ ...editor.ctx(), title: shown.name }, partLabel(script.parts.find((one) => one.id === at) ?? script.parts[0]), ids);
    if (steps) onCopyContext(steps);
  };

  return (
    <>
      <Editor
        editor={editor}
        name={shown.name}
        onName={onDetails}
        saving={saving}
        mode={mode}
        onMode={changeMode}
        places={places}
        onCopyContext={copyContext}
        onCursor={setCursor}
        begin={{ onPaste: () => void paste(), others, onCopyFrom: (other) => void copyFrom(other) }}
        controls={controls}
        run={run}
        program={ways}
        left={left}
        onCopyRun={onCopyRun}
        onAsk={(asks, begin) => setAsking({ asks, begin, turn: ++turns.current })}
        onLeft={onLeft}
        tools={allSteps}
        agents={{ choices, isOn: agentsAre !== null, onChange: (isOn) => setAgents(isOn ? "list" : null), list: <AgentsList key={agentsAre} ctx={ctx} methods={methods} agents={agents} isNarrow isConnecting={agentsAre === "connect"} /> }}
      />
      {asking && (
        <RunValues
          key={asking.turn} ctx={ctx} name={shown.name} asks={asking.asks} last={views.of(id)?.place?.values ?? []} onClose={() => setAsking(null)}
          onRun={(values) => {
            views.change(setPlace(id, { values }));
            setAsking((now) => (now === asking ? null : now));
            asking.begin(values);
          }}
        />
      )}
      <WorkflowFooter ctx={ctx} editor={editor} name={shown.name} cursor={mode === "edit" ? null : cursor} failed={draft.state === "failed" && !draft.missing && !draft.conflict ? draft.error : null} run={run} onRetry={draft.again} onRun={() => controls.current?.showRun()} onSteps={showSteps} onLine={(line) => controls.current?.openInCode(line)} />
    </>
  );
}

/** The row of the sidebar for a part: its id outlives the script being read again. */
const rowOfPart = (editor: CanvasEditor, part: string): string => rowFor(editor.get().script, part).id;
