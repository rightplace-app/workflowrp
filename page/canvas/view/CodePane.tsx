/**
 * The script as text, beside the canvas or in its place. It is the same script: what is typed here goes
 * into the editor at once, the lines of the chosen step are marked, and the cursor chooses its step.
 *
 * The code editor is the copied RobinPathEditor. It is large, so it is only fetched when code is shown.
 */
import { createPortal } from "react-dom";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { CodeView } from "../../vendor/robinpath-react/entry.js";
import { codeTheme } from "../../lib/robinpath-theme.js";
import type { RunDesk } from "../../lib/run/desk.ts";
import type { RunMarks } from "../../lib/run/marks.ts";
import type { MissingEnd } from "../model/edit.ts";
import { findStep } from "../model/read.ts";
import type { Script } from "../model/types.ts";
import { IS_RUNNING } from "../state/core.ts";
import { LASTS_MS, useRunPlace } from "./use-run.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { between } from "../state/history.ts";
import { useEditorValue } from "../state/use-editor.ts";
import { commandOf } from "./canvas/keys.ts";
import { flat, idAtLine, linesOfIds, mayCloseQuotes, rangeOf, spotAfter, spotOf, typedInto, valueAtSpot } from "./code-lines.ts";
import { LOOK, markIndents, markLines, markValue, ruler, widerSpaces } from "./code-view.ts";
import type { FullCodeView, Mark } from "./code-view.ts";
import { Icon } from "./Icon.tsx";
import { spanOf } from "./panel/paint.ts";
import { lockOf, ProblemTip } from "./Problem.tsx";
import { useBeside } from "./use-beside.ts";

const CodeEditor = lazy(async () => ({ default: (await import("../../vendor/robinpath-react/entry.js")).RobinPathEditor }));

export interface CodeCursor { line: number; column: number }

export interface CodePaneProps {
  editor: CanvasEditor;
  /** What is missing in the script, when it is certain where. */
  missing: MissingEnd | null;
  /** Where the last run went wrong. */
  runMarks?: RunMarks | null;
  run?: RunDesk;
  /** Somebody has just changed over to the code: when nothing else has the keys, it gets them. */
  isAsked: boolean;
  /** A line to go to; `onThere` says that the cursor is in it. */
  goTo: { line: number } | null;
  onThere(): void;
  /** Where the cursor is, a moment after it moved; null when the code is gone. */
  onCursor(at: CodeCursor | null): void;
}

const TELL_AFTER_MS = 200;
const THEME = "wf-code";

export function CodePane({ editor, missing, runMarks = null, run, isAsked, goTo, onThere, onCursor }: CodePaneProps) {
  const script = useEditorValue(editor, (state) => state.script);
  const part = useEditorValue(editor, (state) => state.part);
  const chosen = useEditorValue(editor, (state) => state.chosen);
  const typing = useEditorValue(editor, (state) => state.typing);
  const [view, setView] = useState<FullCodeView | null>(null);
  const lock = lockOf(script);
  const marks = useRef<{ set(marks: Mark[]): void } | null>(null);
  const spaces = useRef<{ set(marks: Mark[]): void } | null>(null);
  const frame = useRef<{ set(marks: Mark[]): void } | null>(null);
  /** The text is being written here from outside: then the cursor that moves with it chooses no step. */
  const writing = useRef(false);
  /** The person did it here, so the cursor goes to what changed. */
  const isMine = useRef(false);
  /** What changed is in sight already, so the step that is chosen with it does not have to be brought there. */
  const isShown = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  /** The step the cursor has just chosen: the text does not have to move to it. */
  const fromCode = useRef<string | null>(null);
  const asked = useRef(isAsked);
  const tell = useRef(onCursor);
  tell.current = onCursor;

  const changed = useCallback((text: string) => {
    const { script: now } = editor.get();
    // The code editor writes all line breaks alike. That alone is no change a person made.
    if (flat(text) !== flat(now.text)) editor.receive(typedInto(now, text), "code");
  }, [editor]);

  /** The value one is at: the one that is written in a field, or else the one with the cursor. */
  const showValue = useCallback(() => {
    const { script: now, typing: open } = editor.get();
    const at = view?.hasTextFocus() ? view.getPosition() : null;
    const step = open && !open.outside ? findStep(now, open.at.step) : null;
    const span = step ? spanOf(step, open!.at.key, open!.at.path) : at && !lockOf(now) ? valueAtSpot(now, { line: at.lineNumber, column: at.column }) : null;
    const range = span && rangeOf(now, span);
    frame.current?.set(range ? [markValue(range)] : []);
  }, [editor, view]);
  /** The script whose text stands in the code now. */
  const shown = useRef(script);
  const showsValue = useRef(showValue);
  showsValue.current = showValue;

  const ready = useCallback((shown: CodeView) => {
    const code = shown as FullCodeView;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const say = () => {
      const at = code.getPosition();
      tell.current(at && { line: at.lineNumber, column: at.column });
    };
    // The copied editor puts a second quote behind every quote, also behind an apostrophe and before a word.
    let quotes = "";
    const setQuotes = (line: number, column: number) => {
      const wanted = mayCloseQuotes(code.getModel()?.getLineContent(line) ?? "", column) ? "beforeWhitespace" : "never";
      if (wanted !== quotes) code.updateOptions({ autoClosingQuotes: (quotes = wanted) });
    };
    code.onDidChangeCursorPosition(({ position }) => {
      setQuotes(position.lineNumber, position.column);
      clearTimeout(timer);
      timer = setTimeout(say, TELL_AFTER_MS);
      // Only a person moves the cursor to choose. A change from the canvas moves it, too.
      if (!code.hasTextFocus() || writing.current) return;
      showsValue.current();
      const { script: now, chosen: before } = editor.get();
      if (now.problems.some((problem) => problem.locks)) return;
      const id = idAtLine(now, position.lineNumber);
      if (id === null || (before.length === 1 && before[0] === id)) return;
      fromCode.current = id;
      editor.choose(id);
    });
    code.onDidDispose(() => {
      clearTimeout(timer);
      marks.current = null;
      setView((now) => (now === code ? null : now));
      tell.current(null);
    });
    marks.current = code.createDecorationsCollection();
    spaces.current = code.createDecorationsCollection();
    frame.current = code.createDecorationsCollection();
    code.onDidFocusEditorText(() => showsValue.current());
    code.onDidBlurEditorText(() => showsValue.current());
    code.updateOptions(LOOK);
    const begins = code.getPosition();
    if (begins) setQuotes(begins.lineNumber, begins.column);
    say();
    setView(code);
    if (asked.current && (document.activeElement === null || document.activeElement === document.body)) code.focus();
  }, [editor]);

  useCodeTheme(view);

  useEffect(() => {
    if (!view) return;
    const lines = linesOfIds(script, chosen);
    const bad = lock ? [lock.line, ...(missing?.next ? [missing.next] : [])] : [];
    const at = (line: number, className: string, margin?: string) => markLines({ from: line, to: line }, className, margin);
    marks.current?.set([
      ...(lock ? [] : lines.map((one) => markLines(one, "wf-code__on"))), ...bad.map((line) => at(line, "wf-code__bad")),
      // The bar stands at the edge only, not a second time before the text.
      ...(runMarks && !lock ? [at(runMarks.line, "wf-code__failed", "wf-code__failed-edge")] : []),
    ]);
  }, [view, script, chosen, lock, missing, runMarks]);

  const tip = useBeside(view, lock?.line ?? runMarks?.line, lock ? `${lock.text} ${missing?.after ?? ""}` : (runMarks?.words ?? ""), script.text);

  /*
   * What was changed elsewhere, or taken back: only the letters that differ are written, so the cursor stays in
   * its place and nothing jumps. The copied editor would write the whole text; it finds nothing left to do.
   */
  useLayoutEffect(() => {
    const model = view?.getModel();
    if (!view || !model) return;
    const now = model.getValue();
    const mine = isMine.current;
    isMine.current = false;
    isShown.current = mine;
    writing.current = true;
    try {
      if (flat(now) !== flat(script.text)) {
        const text = flat(script.text);
        const { start, end } = between(now, text);
        const [from, to] = [model.getPositionAt(start), model.getPositionAt(now.length - end)];
        // The letters that differ are not always those that were written: a line put before one that begins like it.
        const at = view.getPosition();
        const stays = at && spotAfter(shown.current, script, { line: at.lineNumber, column: at.column });
        view.pushUndoStop();
        // What is changed elsewhere while it runs is shown all the same.
        view.updateOptions({ readOnly: false });
        view.executeEdits("canvas", [{ range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column }, text: text.slice(start, text.length - end) }]);
        view.pushUndoStop();
        if (mine) {
          const spot = model.getPositionAt(endOfChange(text, start, text.length - end));
          view.setPosition(spot);
          view.revealLinesInCenterIfOutsideViewport(spot.lineNumber, spot.lineNumber);
          view.focus();
        } else if (stays) {
          const is = view.getPosition();
          if (is?.lineNumber !== stays.line || is.column !== stays.column) view.setPosition({ lineNumber: stays.line, column: stays.column });
        }
      }
    } finally {
      writing.current = false;
      shown.current = script;
    }
    spaces.current?.set(markIndents(script.text));
    showValue();
  }, [view, script, showValue]);
  useLayoutEffect(showValue, [showValue, script, typing]);
  const isRunning = useEditorValue(editor, (state) => state.running);
  useLayoutEffect(() => view?.updateOptions({ readOnly: isRunning, readOnlyMessage: { value: IS_RUNNING } }), [view, isRunning, script]);

  useLayoutEffect(() => {
    if (!view) return;
    let said = "";
    const space = () => {
      const wider = `${widerSpaces(script.text, view.getLayoutInfo(), ruler(view))}px`;
      if (wider === said) return;
      root.current?.style.setProperty("--wf-wider", (said = wider));
      // It keeps in mind how wide each letter is.
      view.render(true);
    };
    space();
    const listening = view.onDidLayoutChange(space);
    return () => listening.dispose();
  }, [view, script.text]);

  // A step chosen elsewhere is brought into sight, or the head of a function that is opened. What is typed meanwhile must not move the text.
  const latest = useRef(script);
  latest.current = script;
  useEffect(() => {
    const [first] = linesOfIds(latest.current, chosen.length > 0 ? chosen : [part]);
    const isOwn = chosen.length === 1 && chosen[0] === fromCode.current;
    fromCode.current = null;
    if (!view || !first || isOwn || isShown.current) return;
    // The cursor goes along while nobody writes here: that is where one goes on, and where the footer says one is.
    const step = view.hasTextFocus() ? null : findStep(latest.current, chosen[0] ?? "");
    const spot = step && spotOf(latest.current, step.text.from);
    if (spot) view.setPosition({ lineNumber: spot.line, column: spot.column });
    view.revealLinesInCenterIfOutsideViewport(first.from, first.to);
  }, [view, chosen, part]);
  useEffect(() => void (isShown.current = false), [script]);

  useEffect(() => {
    if (!view || !goTo) return;
    view.setPosition({ lineNumber: goTo.line, column: 1 });
    view.revealLineInCenter(goTo.line);
    view.focus();
    onThere();
  }, [view, goTo, onThere]);

  /** Done from the code, so the cursor goes to what it changes there. */
  const here = (act: () => boolean): void => {
    const before = editor.get().script.text;
    isMine.current = true;
    act();
    if (editor.get().script.text === before) isMine.current = false;
  };
  /** There is one row of steps back for the canvas and the code. The code editor's own would take back what was done on the canvas, too, and not know it. */
  const onKeyDownFirst = (event: KeyboardEvent) => {
    const command = commandOf(event);
    if ((command !== "undo" && command !== "redo") || !view?.hasTextFocus() || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    here(command === "undo" ? editor.undo : editor.redo);
  };

  return (
    <div ref={root} className="wf-code" role="group" aria-label="Code" onKeyDownCapture={onKeyDownFirst}>
      <Suspense fallback={null}>
        <CodeEditor value={flat(script.text)} onChange={changed} onReady={ready} height="100%" />
      </Suspense>
      {run && view && <RunningLine run={run} view={view} script={script} />}
      {lock ? createPortal(<ProblemTip problem={lock} missing={missing} onAdd={() => here(editor.closeBlock)} />, tip)
        : runMarks && createPortal(<div className="wf-tip wf-tip--bad"><Icon name="CircleX" /><span>{runMarks.words}</span></div>, tip)}
    </div>
  );
}

/** The lines of the step the run is at. It draws nothing itself, and only this is done again with each step. */
function RunningLine({ run, view, script }: { run: RunDesk; view: FullCodeView; script: Script }) {
  const place = useRunPlace(run, script);
  const [marks] = useState(() => view.createDecorationsCollection());
  const line = place?.line ?? null;
  const id = run.get()?.id;
  /** The person looks elsewhere in the code. Until the next run it does not go along any more. */
  const isAway = useRef(false);
  useEffect(() => void (isAway.current = false), [id]);
  useEffect(() => {
    const node = view.getContainerDomNode();
    const leave = () => void (isAway.current = true);
    // Before the code editor, which keeps the wheel to itself.
    node.addEventListener("wheel", leave, { passive: true, capture: true });
    node.addEventListener("pointerdown", leave, true);
    return () => {
      node.removeEventListener("wheel", leave, true);
      node.removeEventListener("pointerdown", leave, true);
    };
  }, [view]);
  useEffect(() => {
    // Of a block only its head: what is inside is not all at work.
    const is = place?.isWaiting ? "waiting" : "running";
    marks.set(line === null ? [] : [markLines({ from: line, to: line }, `wf-code__${is}`, `wf-code__${is}-edge`)]);
    if (line === null || view.hasTextFocus()) return;
    const timer = setTimeout(() => isAway.current || view.revealLinesInCenterIfOutsideViewport(line, line), LASTS_MS);
    return () => clearTimeout(timer);
  }, [marks, view, line, place?.isWaiting]);
  useEffect(() => () => marks.set([]), [marks]);
  return null;
}

/** Behind the last letter that was written. A line break at the end belongs to the line before it. */
const endOfChange = (text: string, from: number, to: number): number => (to > from && text[to - 1] === "\n" ? to - 1 : to);

interface Monaco { editor: { defineTheme(name: string, theme: object): void; setTheme(name: string): void } }

/** RightPlace's colours in the code, also after a change between dark and light. */
function useCodeTheme(view: FullCodeView | null): void {
  useEffect(() => {
    if (!view) return;
    const paint = () => {
      const { monaco } = globalThis as { monaco?: Monaco };
      monaco?.editor.defineTheme(THEME, codeTheme(document.documentElement.classList.contains("dark"), view.getContainerDomNode()));
      monaco?.editor.setTheme(THEME);
    };
    // The copied editor sets its own theme in the same moment; this one comes after it.
    paint();
    const frame = requestAnimationFrame(paint);
    const observer = new MutationObserver(paint);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [view]);
}
