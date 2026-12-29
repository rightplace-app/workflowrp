/**
 * The script as text, beside the canvas or in its place. It is the same script: what is typed here goes
 * into the editor at once, the lines of the chosen step are marked, and the cursor chooses its step.
 *
 * The code editor is the copied RobinPathEditor. It is large, so it is only fetched when code is shown.
 */
import { createPortal } from "react-dom";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CodeView } from "../../vendor/robinpath-react/entry.js";
import { codeTheme } from "../../lib/robinpath-theme.js";
import type { RunMarks } from "../../lib/run/marks.ts";
import type { MissingEnd } from "../model/edit.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { useEditorValue } from "../state/use-editor.ts";
import { idAtLine, linesOfIds } from "./code-lines.ts";
import type { Lines } from "./code-lines.ts";
import { Icon } from "./Icon.tsx";
import { lockOf, ProblemTip } from "./Problem.tsx";

const CodeEditor = lazy(async () => ({ default: (await import("../../vendor/robinpath-react/entry.js")).RobinPathEditor }));

/** More of Monaco's editor than the page used so far. */
interface FullCodeView extends CodeView {
  updateOptions(options: object): void;
  getContainerDomNode(): HTMLElement;
  hasTextFocus(): boolean;
  focus(): void;
  revealLinesInCenterIfOutsideViewport(from: number, to: number): void;
  createDecorationsCollection(): { set(marks: Mark[]): void };
  addContentWidget(widget: Beside): void;
  removeContentWidget(widget: Beside): void;
}
/** Something that stands behind the last letter of a line. */
interface Beside {
  getId(): string;
  getDomNode(): HTMLElement;
  getPosition(): { position: { lineNumber: number; column: number }; preference: number[] };
}
interface Mark {
  range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
  options: { isWholeLine?: true; className?: string; marginClassName?: string; inlineClassName?: string; inlineClassNameAffectsLetterSpacing?: true };
}

export interface CodeCursor { line: number; column: number }

export interface CodePaneProps {
  editor: CanvasEditor;
  /** What is missing in the script, when it is certain where. */
  missing: MissingEnd | null;
  /** Where the last run went wrong. */
  runMarks?: RunMarks | null;
  /** A line to go to; `onThere` says that the cursor is in it. */
  goTo: { line: number } | null;
  onThere(): void;
  /** Where the cursor is, a moment after it moved; null when the code is gone. */
  onCursor(at: CodeCursor | null): void;
}

/** It reads like the rest of the page: the same letters, no lines between the letters. */
const LOOK = (code: FullCodeView) => ({
  // Beside the canvas there is little room, and a long line would be cut off. The package says "off" itself, and only this one is stronger.
  wordWrapOverride2: "on", wrappingStrategy: "advanced", wrappingIndent: "indent",
  fontFamily: getComputedStyle(code.getContainerDomNode()).fontFamily, lineHeight: 22, padding: { top: 10, bottom: 10 },
  lineNumbersMinChars: 4, lineDecorationsWidth: 18, glyphMargin: false, folding: false,
  guides: { indentation: false, bracketPairs: false },
  renderLineHighlight: "none", occurrencesHighlight: "off", overviewRulerLanes: 0, overviewRulerBorder: false, hideCursorInOverviewRuler: true,
});

const TELL_AFTER_MS = 200;
const THEME = "wf-code";
const mark = ({ from, to }: Lines, className: string): Mark => ({
  range: { startLineNumber: from, startColumn: 1, endLineNumber: to, endColumn: 1 },
  options: { isWholeLine: true, className, marginClassName: className },
});
/** The spaces before a line, made wider: between letters of different widths two of them are hardly to be seen. */
const indents = (text: string): Mark[] =>
  text.split("\n").flatMap((line, index) => {
    const wide = line.length - line.trimStart().length;
    return wide === 0 ? [] : [{ range: { startLineNumber: index + 1, startColumn: 1, endLineNumber: index + 1, endColumn: wide + 1 }, options: { inlineClassName: "wf-code__in", inlineClassNameAffectsLetterSpacing: true as const } }];
  });
/** The code editor writes all line breaks alike. That alone is no change a person made. */
const flat = (text: string): string => text.replace(/\r\n?/g, "\n");

export function CodePane({ editor, missing, runMarks = null, goTo, onThere, onCursor }: CodePaneProps) {
  const script = useEditorValue(editor, (state) => state.script);
  const part = useEditorValue(editor, (state) => state.part);
  const chosen = useEditorValue(editor, (state) => state.chosen);
  const [view, setView] = useState<FullCodeView | null>(null);
  const lock = lockOf(script);
  const marks = useRef<{ set(marks: Mark[]): void } | null>(null);
  const spaces = useRef<{ set(marks: Mark[]): void } | null>(null);
  /** The step the cursor has just chosen: the text does not have to move to it. */
  const fromCode = useRef<string | null>(null);
  const tell = useRef(onCursor);
  tell.current = onCursor;

  const changed = useCallback((text: string) => {
    if (flat(text) !== flat(editor.get().script.text)) editor.receive(text, "code");
  }, [editor]);

  const ready = useCallback((shown: CodeView) => {
    const code = shown as FullCodeView;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const say = () => {
      const at = code.getPosition();
      tell.current(at && { line: at.lineNumber, column: at.column });
    };
    code.onDidChangeCursorPosition(({ position }) => {
      clearTimeout(timer);
      timer = setTimeout(say, TELL_AFTER_MS);
      // Only a person moves the cursor to choose. A change from the canvas moves it, too.
      if (!code.hasTextFocus()) return;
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
    code.updateOptions(LOOK(code));
    say();
    setView(code);
  }, [editor]);

  useCodeTheme(view);

  useEffect(() => {
    if (!view) return;
    const lines = linesOfIds(script, chosen);
    const bad = lock ? [lock.line, ...(missing?.next ? [missing.next] : [])] : [];
    marks.current?.set([...(lock ? [] : lines.map((one) => mark(one, "wf-code__on"))), ...bad.map((line) => mark({ from: line, to: line }, "wf-code__bad")), ...(runMarks && !lock ? [mark({ from: runMarks.line, to: runMarks.line }, "wf-code__failed")] : [])]);
  }, [view, script, chosen, lock, missing, runMarks]);

  // What is wrong stands beside the line.
  const [tip] = useState(() => document.createElement("div"));
  const tipLine = lock?.line ?? runMarks?.line;
  useEffect(() => {
    if (!view || tipLine === undefined) return;
    const beside: Beside = {
      getId: () => "wf-problem", getDomNode: () => tip,
      getPosition: () => ({ position: { lineNumber: tipLine, column: Number.MAX_SAFE_INTEGER }, preference: [0] }),
    };
    view.addContentWidget(beside);
    return () => view.removeContentWidget(beside);
  }, [view, tip, tipLine, script]);

  useLayoutEffect(() => {
    if (view) spaces.current?.set(indents(script.text));
  }, [view, script.text]);

  // A step chosen elsewhere is brought into sight, or the head of a function that is opened. What is typed meanwhile must not move the text.
  const latest = useRef(script);
  latest.current = script;
  useEffect(() => {
    const [first] = linesOfIds(latest.current, chosen.length > 0 ? chosen : [part]);
    const isOwn = chosen.length === 1 && chosen[0] === fromCode.current;
    fromCode.current = null;
    if (view && first && !isOwn) view.revealLinesInCenterIfOutsideViewport(first.from, first.to);
  }, [view, chosen, part]);

  useEffect(() => {
    if (!view || !goTo) return;
    view.setPosition({ lineNumber: goTo.line, column: 1 });
    view.revealLineInCenter(goTo.line);
    view.focus();
    onThere();
  }, [view, goTo, onThere]);

  return (
    <div className="wf-code" role="group" aria-label="Code">
      <Suspense fallback={null}>
        <CodeEditor value={script.text} onChange={changed} onReady={ready} height="100%" />
      </Suspense>
      {lock ? createPortal(<ProblemTip problem={lock} missing={missing} onAdd={() => editor.closeBlock()} />, tip)
        : runMarks && createPortal(<div className="wf-tip wf-tip--bad"><Icon name="CircleX" /><span>{runMarks.words}</span></div>, tip)}
    </div>
  );
}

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
