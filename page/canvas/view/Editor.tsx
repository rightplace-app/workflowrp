/**
 * The editor as a person sees it: the header, the step list, the canvas or the code or both, and the panel
 * of the chosen step. All of them show one `CanvasEditor`, so here is only decided what stands where.
 * The page around it gives the script, saves it, and says how that went.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, Ref, RefObject, ReactNode } from "react";
import type { RunDesk } from "../../lib/run/desk.ts";
import type { Ways } from "../../lib/run/program.ts";
import { focusWork } from "../../lib/use-focus-back.ts";
import { NO_RUN_YET, SHOW_RUN } from "../../lib/run/words.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { notSaved, whyNotSaved } from "../state/editor.ts";
import { useEditorValue } from "../state/use-editor.ts";
import { missingEnd } from "../model/edit.ts";
import { findStep } from "../model/read.ts";
import type { Part } from "../model/types.ts";
import { useAllSteps } from "./AllSteps.tsx";
import type { AllStepsDesk } from "./AllSteps.tsx";
import { BackTo } from "./BackTo.tsx";
import { Begin } from "./Begin.tsx";
import type { BeginProps } from "./Begin.tsx";
import { Canvas } from "./Canvas.tsx";
import { commandOf, runKeyOf } from "./canvas/keys.ts";
import type { Walk } from "./canvas/Running.tsx";
import { canBeginWith } from "./canvas/menu.ts";
import { isWorking, useRun } from "./use-run.ts";
import type { CommandId } from "./canvas/keys.ts";
import type { Offers } from "./canvas/menu.ts";
import { CodePane } from "./CodePane.tsx";
import type { CodeCursor } from "./CodePane.tsx";
import { Header } from "./Header.tsx";
import { createHits } from "./hits.ts";
import type { Mode, Saving } from "./Header.tsx";
import { Panel } from "./panel/Panel.tsx";
import { Icon } from "./Icon.tsx";
import { AgentChoicesContext } from "./values/AgentPicker.tsx";
import type { AgentChoices } from "./values/AgentPicker.tsx";
import { Edge } from "./Edge.tsx";
import { besideList, besidePanel, LIST, PANEL } from "./panel-width.ts";
import { RunPanel, Wrong } from "./panel/Run.tsx";
import { fits, roomIn } from "./room.ts";
import { lockOf, ProblemNote, ProblemPanel } from "./Problem.tsx";
import { isGoing, leftOutOf, NOT_READ, takeTyped } from "./run-press.ts";
import { isComposing, StepList } from "./StepList.tsx";
import { Told } from "./Told.tsx";
import { useGoAbout } from "./use-go-about.tsx";
import { partLabel } from "./trail.ts";
import type { CanvasControls } from "./use-go-about.tsx";
import type { Ask } from "../model/asks.ts";
import type { Run } from "../../lib/run/types.ts";
import { readyOf, type RunValue } from "../../lib/saved-runs.ts";
import { useRunView } from "./use-run-view.ts";
import "./values.css";
import "./editor.css";

export type { Mode, Saving } from "./Header.tsx";
export type { CodeCursor } from "./CodePane.tsx";

/** Where the canvas of a part was left. */
export interface CanvasPlace { x: number; y: number; zoom: number }
export interface Places {
  of(part: Part): CanvasPlace | undefined;
  keep(part: Part, place: CanvasPlace): void;
}

export interface EditorControls {
  /** Shows the code with the cursor in this line. */
  openInCode(line: number): void;
  /** Shows the last run in the place of the panel. */
  showRun(): void;
  /** Shows this step, also when it stands in a function. */
  goToStep(id: string): void;
}

export interface EditorLeft {
  panelWidth?: number;
  listWidth?: number;
  /** The notes of a step are open in the panel. */
  notes?: boolean;
  /** The headings that are folded in the window with all steps. */
  foldedSteps?: readonly string[];
  /** The run stands in the place of the panel, or in the whole editor. Whether there still is one is another matter. */
  run?: boolean;
  full?: boolean;
}

export interface EditorProps {
  editor: CanvasEditor;
  /** The name of the workflow. Pressing it opens its name and description. */
  name: string;
  onName(): void;
  /** How the last saving went. What the script itself says (a value not saved, cannot be read) is added here. */
  saving: Saving;
  mode: Mode;
  onMode(mode: Mode): void;
  places: Places;
  /** Hands these steps to an agent, by their ids, or without any the whole workflow. */
  onCopyContext(steps: readonly string[] | null): void;
  onCursor?(at: CodeCursor | null): void;
  /** The other ways to begin an empty workflow. */
  begin?: Omit<BeginProps, "onCopyContext">;
  controls?: Ref<EditorControls>;
  /** The runs of this workflow. Left out, it can not run here. */
  run?: RunDesk;
  /** The program that runs it, when it is not on this computer yet. */
  program?: Ways;
  /** How the person left the editor, and what of it changes. */
  left?: EditorLeft;
  onLeft?(change: EditorLeft): void;
  /** Hands the error of a run to an agent. */
  onCopyRun?(run: Run): void;
  /** The workflow asks for values before it runs. `begin` runs it with them. */
  onAsk?(asks: readonly Ask[], begin: (values: readonly RunValue[]) => void): void;
  /** Who answers its questions: their names, and the list to manage them, which takes the place of the panel. */
  agents?: { choices: AgentChoices; list: ReactNode; isOn: boolean; onChange(isOn: boolean): void };
  /** The tools of the installed Applets, which are steps too. They come with `editor.setCatalog`. */
  tools?: AllStepsDesk["tools"];
}

/** Alone they do nothing yet. */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

export function Editor({ editor, name, onName, saving, mode, onMode, places, onCopyContext, onCursor, begin, controls, run, program, left = {}, onLeft, agents, tools, onAsk, onCopyRun }: EditorProps) {
  const script = useEditorValue(editor, (state) => state.script);
  const partId = useEditorValue(editor, (state) => state.part);
  const chosen = useEditorValue(editor, (state) => state.chosen);
  const isPanelOn = useEditorValue(editor, (state) => state.panel);
  const isListOn = useEditorValue(editor, (state) => state.list);
  const unsaved = useEditorValue(editor, (state) => notSaved(state));
  const why = useEditorValue(editor, (state) => whyNotSaved(state));
  const isBlank = useEditorValue(editor, (state) => state.unfinished.length === 0 && (state.adding === null || state.adding.text === ""));
  const part = script.parts.find((one) => one.id === partId) ?? script.parts[0];
  const plain = editor.ctx();
  const ctx = useMemo(() => ({ ...plain, title: name }), [plain, name]);

  const lock = lockOf(script);
  const isRunning = useRun(run, isWorking);
  useLayoutEffect(() => {
    editor.setRunning(isRunning);
    return () => editor.setRunning(false);
  }, [editor, isRunning]);
  const isCanvas = mode !== "code";
  /** Beside the code a script is unreadable with every half of a block that is typed. */
  const isOnlySteps = useRef(mode === "edit");
  isOnlySteps.current = mode === "edit";
  /** How it was opened. Nobody has asked for the code then. */
  const began = useRef<Mode | null>(mode);
  useEffect(() => {
    if (began.current !== mode) began.current = null;
  }, [mode]);
  const missing = useMemo(() => (lock ? missingEnd(script) : null), [lock, script]);
  // The step was changed or deleted elsewhere while somebody typed. Only the panel can ask what counts, so it comes by itself.
  const isAsking = useEditorValue(editor, (state) => (state.typing?.outside ?? null) !== null);
  // The problem whose panel was closed.
  const [aside, setAside] = useState<string | null>(null);
  // The panel is about what is chosen: with nothing chosen there is none. What is wrong with the script shows
  // itself; beside the code only in the place of a panel, for there it comes and goes with every half of a block.
  const isPanel = isPanelOn && chosen.length > 0;
  const theRun = useRunView(editor, run, left.run);
  const isAgents = agents?.isOn === true;
  const [width, setWidth] = useState(left.panelWidth ?? PANEL.usual);
  const [listWidth, setListWidth] = useState(left.listWidth ?? LIST.usual);
  const [isNotesOpen, setNotesOpen] = useState(left.notes ?? false);
  const keepNotes = useCallback((notes: boolean) => (setNotesOpen(notes), onLeft?.({ notes })), [onLeft]);
  const wantsPanel = isAgents || theRun.isOn || (lock ? isCanvas && lock.text !== aside && (mode === "edit" || isPanel) : isPanel || isAsking);
  const root = useRef<HTMLElement>(null);
  const room = useRoom(root);
  // While somebody goes through the steps in the list, it keeps its place, and with it the keys. What is asked or typed needs the panel.
  const [isInList, setInList] = useState(false);
  const isTyping = useEditorValue(editor, (state) => state.typing?.where === "panel");
  const fit = fits(room, { list: isListOn, panel: wantsPanel, both: mode === "both", inList: isInList && !isTyping && !isAsking && !theRun.isOn && !lock });
  // The run in the whole place. The next one begins beside the steps again once this one was put aside.
  const [wantsFull, setFull] = useState(left.full ?? false);
  const isRunShown = run !== undefined && theRun.isOn && !isAgents && fit.panel;
  const isFull = wantsFull && isRunShown;
  useEffect(() => {
    if (!isRunShown) setFull(false);
  }, [isRunShown]);
  useEffect(() => onLeft?.({ run: isRunShown, full: isFull }), [isRunShown, isFull, onLeft]);
  // It went away all the same, and had the keys.
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!fit.list && list.current?.contains(document.activeElement)) root.current?.querySelector<HTMLElement>(".wf-canvas__view")?.focus({ preventScroll: true });
  }, [fit.list]);
  const hadList = useRef(isListOn);
  useEffect(() => {
    if (hadList.current && !isListOn) focusWork();
    hadList.current = isListOn;
  }, [isListOn]);

  // A script that cannot be read: one looks at the part where it goes wrong, unless one is at work in another.
  const lockAt = lock?.span.from;
  useEffect(() => {
    const { script: now, chosen: busy } = editor.get();
    const wrong = lockAt === undefined || busy.length > 0 ? undefined : now.parts.find(({ lines }) => lines.from <= lockAt && lockAt < lines.to);
    if (wrong) editor.openPart(wrong.id);
  }, [editor, lockAt]);

  // The button that repaired it went away with its panel, and had the focus.
  const isLocked = lock !== undefined;
  useEffect(() => {
    if (isLocked) return () => {
      if (document.activeElement === null || document.activeElement === document.body) root.current?.querySelector<HTMLElement>(".wf-canvas__view")?.focus({ preventScroll: true });
    };
  }, [isLocked]);

  // What went wrong with the script counts more than a run that is over. One that is still going keeps its place, with its "Stop".
  const { hide } = theRun;
  useEffect(() => {
    if (isLocked && isOnlySteps.current && run && !isGoing(run.get())) hide();
  }, [isLocked, run, hide]);

  const [goTo, setGoTo] = useState<{ line: number } | null>(null);
  const openInCode = useCallback((line: number) => {
    setFull(false);
    setGoTo({ line });
    if (mode === "edit") onMode("code");
  }, [mode, onMode]);
  const there = useCallback(() => setGoTo(null), []);
  useImperativeHandle(controls, () => ({ openInCode, showRun: theRun.show, goToStep: (id) => latest.current.goToStep(id) }), [openInCode, theRun.show]);
  const onView = useCallback((place: CanvasPlace) => places.keep(part, place), [places, part]);

  const [canvas, setCanvas] = useState<HTMLElement | null>(null);
  const [hits] = useState(createHits);
  const [seek, setSeek] = useState(false);
  const sought = useCallback(() => setSeek(false), []);

  /** The program would run what it can make of such a script, leave out the rest and call that done. So what is wrong is shown instead. */
  const isUnread = (): boolean => {
    const wrong = lockOf(editor.get().script);
    if (!wrong || isGoing(run!.get())) return false;
    setAside(null);
    theRun.hide();
    if (mode !== "edit") setGoTo({ line: wrong.line });
    editor.say(NOT_READ);
    return true;
  };
  const whyNotFrom = (): string => (!run || isGoing(run.get()) ? STILL_RUNS : run.canBegin() ? "" : NO_RUN_YET);
  const startFrom = (id: string | undefined) => {
    const step = id === undefined ? null : findStep(editor.get().script, id);
    const why = step && canBeginWith(step) ? whyNotFrom() : NO_STEP;
    if (why) editor.say(why);
    else startRun(id);
  };
  /** `from`: the step to begin with, with what the last run had come to before it. */
  const startRun = (from?: string) => {
    // Taken also while it runs: the panel can not show the run in the place of a field that is open. And what is taken can be a whole line.
    if (!run || isUnread() || !takeTyped(editor) || isUnread()) return;
    const state = editor.get();
    // A value that was taken just now may have given the step another name.
    const at = from === undefined || findStep(state.script, from) ? from : (state.chosen[0] ?? from);
    const begin = (values?: readonly RunValue[]) => {
      // While the values were asked for, the script may have been changed elsewhere.
      const now = editor.get();
      const ready = values && readyOf(values, now.script.asks);
      if (ready && onAsk && ready.wrong.length > 0) return onAsk(now.script.asks, begin);
      if (isUnread()) return;
      if (!isGoing(run.get())) run.start(now.script, leftOutOf(now), at, ready?.values);
      theRun.show();
    };
    const { asks } = state.script;
    if (!onAsk || asks.length === 0 || isGoing(run.get())) begin();
    else if (at === undefined) return onAsk(asks, begin);
    // In the middle it goes on with what the last run was given, when that is still enough.
    else begin(run.get()?.values ?? []);
    // A field that was closed for it may have had the cursor, and a press on the button gives it to nobody. ⌘. is only heard in here.
    setTimeout(() => {
      const { activeElement, body } = document;
      // Nobody went there with the keys, so it gets no ring.
      if (activeElement === null || activeElement === body) root.current?.querySelector<HTMLElement>(isFull ? ".wf-panel" : ".wf-canvas__view, .wf-panel")?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    }, 0);
  };
  /** ⌘↩ and ⌘. count in the whole editor. A menu lies elsewhere on the page, though its keys come through here, too. */
  const isRunKey = (event: KeyboardEvent): boolean => {
    const key = run && root.current?.contains(event.target as Node) ? runKeyOf(event) : null;
    if (key === null || (key === "stop" && !isGoing(run!.get()))) return false;
    // A key that is held down asks once.
    if (!event.repeat) key === "run" ? startRun() : key === "stop" ? run!.stop() : startFrom(editor.get().chosen[0]);
    return true;
  };

  const togglePanel = () => {
    // The list keeps its place while one is in it. Whoever asks for the panel goes there.
    if (isInList && isPanelOn && !fit.panel && wantsPanel) return root.current?.querySelector<HTMLElement>(".wf-canvas__view")?.focus({ preventScroll: true });
    if (theRun.isOn) theRun.hide();
    if (lock) return setAside(wantsPanel ? lock.text : null);
    const isOn = !isPanelOn && !theRun.isOn;
    // With no step chosen it has only the run to show, also when that was put aside before.
    if (isOn && chosen.length === 0) theRun.show();
    editor.setPanel(isOn);
  };
  const goToStep = (id: string) => {
    setFull(false);
    theRun.toStep();
    // It may be chosen already, and be out of sight.
    editor.choose(null);
    editor.choose(id);
    ofCanvas.current?.show(id);
  };

  const showList = () => {
    editor.setList(true);
    // Where there is no room for everything, what was asked for counts.
    const both = mode === "both";
    if (fits(room, { list: true, panel: wantsPanel, both }).list) return;
    if (theRun.isOn) theRun.hide();
    if (!theRun.isOn || chosen.length > 0) editor.setPanel(false);
    if (!fits(room, { list: true, panel: false, both }).list) onMode("edit");
  };
  const walk = useRef<Walk>({ went: 0, run: "", began: 0 });
  const ofCanvas = useRef<CanvasControls>(null);
  const [also, setAlso] = useState<{ text: string } | null>(null);
  const tell = useCallback((text: string) => setAlso({ text }), []);
  const about = useGoAbout({
    editor, root, canvas: ofCanvas, mode, onMode, run, onRun: () => startRun(), onShowRun: theRun.show, isPanel: wantsPanel, onPanel: togglePanel,
    onStep: goToStep, onLine: openInCode, onList: showList, onSeek: () => setSeek(true), onTold: tell,
  });

  const all = useAllSteps({
    editor, root, canvas: ofCanvas, tools, folded: left.foldedSteps ?? [], onFolded: (foldedSteps) => onLeft?.({ foldedSteps }),
    onKey: (key) => {
      if (key === "run" && run) startRun();
      else if (key === "stop" && run && isGoing(run.get())) run.stop();
      else return false;
      return true;
    },
  });
  // The canvas is not drawn again because these are made anew.
  const latest = useRef({ showList, onCopyContext, listUses: about.listUses, whyNotFrom, startFrom, goToStep });
  latest.current = { showList, onCopyContext, listUses: about.listUses, whyNotFrom, startFrom, goToStep };
  const offers = useMemo<Offers>(() => ({
    onUses: (name) => latest.current.listUses(name),
    onFind: () => (latest.current.showList(), setSeek(true)), onAll: all.open, onCopyContext: (steps) => latest.current.onCopyContext(steps),
    ...(run ? { runFrom: { why: () => latest.current.whyNotFrom(), go: (id: string) => latest.current.startFrom(id) } } : {}),
  }), [all.open, run]);
  const beginsWith = chosen.length === 1 ? findStep(script, chosen[0]) : null;
  const runFromHere = beginsWith && canBeginWith(beginsWith) ? () => startFrom(beginsWith.id) : undefined;
  const copyWhole = () => onCopyContext(null);

  /** What the footer says about something that could not be done is true until the next key or press. What can be undone stands there longer. */
  const onNext = (event: KeyboardEvent | PointerEvent) => {
    const { notice } = editor.get();
    if (notice && !notice.undo && !notice.left && !("key" in event && MODIFIERS.has(event.key))) editor.hush();
  };

  // The code editor has keys of its own for some of these, so they are taken before they get there.
  const onKeyDownFirst = (event: KeyboardEvent) => {
    onNext(event);
    // A window has keys of its own. It and a menu lie elsewhere on the page, though their keys come through here, too.
    if (isComposing(event) || (event.target as Element).closest(".comp-modal")) return;
    const isHere = root.current?.contains(event.target as Node) === true;
    if (isRunKey(event) || (isHere && about.onKey(event))) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Enter on a step that was chosen already asks for its panel.
    if (event.key === "Enter" && event.target instanceof Element && event.target.matches(".wf-canvas__view, .wf-list__rows")) theRun.toStep();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isComposing(event) || event.defaultPrevented || !root.current?.contains(event.target as Node)) return;
    const command = commandOf(event);
    if (command === null || isField(event.target)) return;
    if (command === "undo") editor.undo();
    else if (command === "redo") editor.redo();
    // What needs the canvas works from the step list, too, as long as there is one.
    else if (FROM_LIST.has(command) && ofCanvas.current && !lock && (event.target as Element).closest(".wf-list__rows")) ofCanvas.current.desk().run(command);
    else return;
    event.preventDefault();
  };

  // A press on the step that is chosen already shows its panel in the place of the run.
  const onPress = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(".wf-panel") === null && event.target.closest("[data-rp-id]")) theRun.toStep();
  };

  const isEmpty = part.kind === "main" && script.text.trim() === "" && isBlank && !lock;
  const said: Saving = saving.isBad ? saving
    : unsaved ? { text: unsaved, isBad: true, title: why }
    : lock && saving.text === "Saved" ? { text: "Saved, but cannot be read", isBad: true, title: lock.text }
    : isEmpty && saving.text === "Saved" ? { text: "", isBad: false } : saving;

  // Beside its values the step says why it failed, until the script is changed.
  const failedHere = theRun.failed && theRun.marks && chosen.length === 1 && chosen[0] === theRun.marks.step
    && <Wrong run={theRun.failed} script={script} isOwn onCopy={onCopyRun && (() => onCopyRun(theRun.failed!))} more={<button type="button" className="wf-link" onClick={theRun.show}>{SHOW_RUN}</button>} />;

  const others = { list: isListOn && fit.list ? listWidth : 0, panel: fit.panel ? width : 0, both: mode === "both" };
  const [forPanel, forList] = [besidePanel(others), besideList(others)];
  return (
    <AgentChoicesContext.Provider value={agents?.choices ?? null}>
    <section ref={root} className="wf-editor" aria-label={name} onPointerDownCapture={onNext} onKeyDownCapture={onKeyDownFirst} onKeyDown={onKeyDown}>
      <Header
        name={name} onName={onName} part={partLabel(part)} saving={said} mode={mode} onMode={onMode}
        list={isListOn} onList={() => editor.setList(!isListOn)} panel={lock ? wantsPanel : isPanelOn || theRun.isOn} onPanel={togglePanel} onCopyContext={copyWhole}
        agents={agents && { isOn: isAgents, onToggle: () => agents.onChange(!isAgents) }}
        run={run} onRun={() => startRun()} runFrom={runFromHere} onCommand={() => about.open("command")} onKeys={() => about.open("keys")}
      />
      <div className="wf-work" style={{ "--wf-panel-width": `${width}px`, "--wf-beside-panel": `${forPanel}px`, "--wf-list-width": `${listWidth}px`, "--wf-beside-list": `${forList}px` } as CSSProperties} onClick={onPress}>
        {/* Aside it is still there, and has what was searched for when it comes back. */}
        {isListOn && (
          <div
            ref={list} className="wf-work__list" hidden={!fit.list} inert={isFull} onFocus={() => setInList(true)}
            // Another window in front is no going away.
            onBlur={({ currentTarget, relatedTarget }) => document.hasFocus() && !currentTarget.contains(relatedTarget as Node | null) && setInList(false)}
          >
            <StepList editor={editor} ctx={ctx} seek={seek} onSeek={sought} canvas={canvas} runMarks={theRun.marks} run={run} hits={hits} onBack={() => ofCanvas.current?.back() ?? false} />
          </div>
        )}
        {isListOn && fit.list && !isFull && <Edge of="left" property="--wf-list-width" limits={LIST} beside={forList} onWidth={(now) => (setListWidth(now), onLeft?.({ listWidth: now }))} />}
        {mode !== "edit" && <div key="code" className={`wf-work__code${mode === "both" ? " wf-work__code--beside" : ""}`} inert={isFull}>
          {mode === "code" && <div className="wf-work__back"><button type="button" onClick={() => onMode("edit")}><Icon name="ArrowLeft" />{BACK_TO_STEPS}</button></div>}
          <CodePane editor={editor} missing={missing} runMarks={theRun.marks} run={run} isAsked={began.current !== mode} goTo={goTo} onThere={there} onCursor={onCursor ?? nothing} />
        </div>}
        {isCanvas && (
          <div key="canvas" ref={setCanvas} className="wf-work__canvas" inert={isFull}>
            <Canvas key={part.id} walk={walk} editor={editor} ctx={ctx} view={places.of(part)} onView={onView} onCode={openInCode} controls={ofCanvas} onTold={tell} offers={offers} runMarks={theRun.marks} run={run} hits={hits} under={isEmpty && begin && <Begin {...begin} onCopyContext={copyWhole} />} />
            {about.back && !lock && <BackTo script={script} to={about.back} onGo={about.back.go} />}
            {lock && <ProblemNote since={editor.brokenSince()} onOpenCode={fit.panel && !(run && theRun.isOn) ? undefined : () => openInCode(lock.line)} />}
          </div>
        )}
        {fit.panel && (isFull ? <div className="wf-panel-room" aria-hidden="true" />
          : <Edge of="right" property="--wf-panel-width" limits={PANEL} beside={forPanel} onWidth={(now) => (setWidth(now), onLeft?.({ panelWidth: now }))} />)}
        {fit.panel && (isAgents ? (
          <aside className="wf-panel" aria-label="Agents">
            <div className="wf-panel__head">
              <Icon name="Bot" size={16} />
              <b className="wf-panel__title">Agents</b>
              <span className="wf-panel__space" />
              <button type="button" className="wf-head__button" title="Close" aria-label="Close the agents" onClick={() => (agents.onChange(false), focusWork())}><Icon name="X" /></button>
            </div>
            <div className="wf-panel__body">{agents.list}</div>
          </aside>
        ) : run && theRun.isOn ? <RunPanel editor={editor} desk={run} onStep={goToStep} onLine={openInCode} onClose={theRun.hide} isFull={isFull} onFull={setFull} onCopyRun={onCopyRun} program={program} onReady={() => startRun()} agents={agents?.choices.agents.map((agent) => agent.name)} />
          : lock ? <ProblemPanel editor={editor} script={script} missing={missing} onOpenCode={openInCode} onClose={() => (setAside(lock.text), focusWork())} onCopyContext={copyWhole} />
          : <Panel editor={editor} ctx={ctx} onOpenCode={openInCode} above={failedHere} offers={offers} notes={{ open: isNotesOpen, onOpen: keepNotes }} />)}
      </div>
      <Told editor={editor} also={also} />
      {about.windows}
      {all.window}
    </section>
    </AgentChoicesContext.Provider>
  );
}

const STILL_RUNS = "The workflow is running";
const NO_STEP = "Choose the step to begin with first";
const BACK_TO_STEPS = "Back to node edit";

const nothing = (): void => undefined;

const FROM_LIST: ReadonlySet<CommandId> = new Set<CommandId>(["putInto", "menu", "larger", "smaller", "full", "fit", "chosen", "foldIn", "openIn"]);

/** In a field ⌘Z takes back letters; that is the field's own matter, and the code has its own way back, too. */
const isField = (target: EventTarget): boolean => target instanceof Element && target.closest("input, textarea, [contenteditable=true], .wf-code") !== null;

/** How much room there is. It draws again only when more or less fits. */
function useRoom(element: RefObject<HTMLElement | null>): number {
  const [room, setRoom] = useState(() => roomIn(Infinity));
  useLayoutEffect(() => {
    if (!element.current) return;
    const look = () => setRoom(roomIn(element.current?.clientWidth ?? Infinity));
    look();
    const watcher = new ResizeObserver(look);
    watcher.observe(element.current);
    return () => watcher.disconnect();
  }, [element]);
  return room;
}
