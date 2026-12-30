/** The code editor (Monaco) as the code pane uses it: what it can do, how it looks, and the marks in it. */
import type { CodeView } from "../../vendor/robinpath-react/entry.js";
import type { Lines, Range } from "./code-lines.ts";

interface Position { lineNumber: number; column: number }
interface Text { getValue(): string; getLineContent(line: number): string; getPositionAt(offset: number): Position }
export interface Layout { contentWidth: number; verticalScrollbarWidth: number }

/** More of Monaco's editor than the page used so far. */
export interface FullCodeView extends CodeView {
  getModel(): Text | null;
  updateOptions(options: object): void;
  getContainerDomNode(): HTMLElement;
  getLayoutInfo(): Layout;
  onDidLayoutChange(listener: () => void): { dispose(): void };
  onDidFocusEditorText(listener: () => void): void;
  onDidBlurEditorText(listener: () => void): void;
  hasTextFocus(): boolean;
  focus(): void;
  render(all: boolean): void;
  revealLinesInCenterIfOutsideViewport(from: number, to: number): void;
  createDecorationsCollection(): { set(marks: Mark[]): void };
  executeEdits(source: string, edits: { range: Mark["range"]; text: string }[]): void;
  pushUndoStop(): void;
  addContentWidget(widget: Beside): void;
  layoutContentWidget(widget: Beside): void;
  removeContentWidget(widget: Beside): void;
  changeViewZones(change: (zones: { addZone(zone: { afterLineNumber: number; heightInPx: number; domNode: HTMLElement }): string; removeZone(id: string): void }) => void): void;
}
/** Something that stands behind the last letter of a line, or below it. */
export interface Beside {
  getId(): string;
  getDomNode(): HTMLElement;
  getPosition(): { position: Position; preference: number[] };
}
export interface Mark {
  range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
  options: { isWholeLine?: true; className?: string; marginClassName?: string; inlineClassName?: string; inlineClassNameAffectsLetterSpacing?: true };
}

/** Every letter is as wide as the others, so what belongs together stands below each other. The rest of the page has other letters. */
const LETTERS = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** As calm as the rest of the page: no lines between the letters, and no line that stands above the others while one scrolls. */
export const LOOK = {
  // Beside the canvas there is little room, and a long line would be cut off. The package says "off" itself, and only this one is stronger.
  // The rest of a long line stands exactly below its beginning.
  wordWrapOverride2: "on", wrappingStrategy: "advanced", wrappingIndent: "same",
  fontFamily: LETTERS, lineHeight: 22, padding: { top: 10, bottom: 10 },
  lineNumbersMinChars: 4, lineDecorationsWidth: 18, glyphMargin: false, folding: false, stickyScroll: { enabled: false },
  guides: { indentation: false, bracketPairs: false },
  renderLineHighlight: "none", occurrencesHighlight: "off", overviewRulerLanes: 0, overviewRulerBorder: false, hideCursorInOverviewRuler: true,
};

/** So much wider is each space before a line. Two spaces alone are hardly to be seen. */
const WIDER = 4.4;
const indentOf = (line: string): number => line.length - line.trimStart().length;

/**
 * How much wider the spaces before a line are drawn. The code editor breaks a line where it is full without
 * that, and leaves only the width of its scrollbar free. So where a line is broken they may not need more.
 */
export function widerSpaces(text: string, { contentWidth, verticalScrollbarWidth }: Pick<Layout, "contentWidth" | "verticalScrollbarWidth">, widthOf: (line: string) => number): number {
  let deepest = 0;
  for (const line of text.split("\n")) {
    const indent = indentOf(line);
    if (indent > deepest && widthOf(line) + indent * WIDER > contentWidth - verticalScrollbarWidth) deepest = indent;
  }
  return deepest === 0 ? WIDER : Math.min(WIDER, verticalScrollbarWidth / deepest);
}

let pen: CanvasRenderingContext2D | null = null;
/** Measures lines of the code as they are when they are not broken: the code editor itself only knows the lines one sees. */
export function ruler(view: FullCodeView): (line: string) => number {
  const root = view.getContainerDomNode();
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(root.querySelector(".view-lines") ?? root);
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return () => 0;
  pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  return (line) => pen!.measureText(line).width;
}

export const markLines = ({ from, to }: Lines, className: string, marginClassName = className): Mark => ({
  range: { startLineNumber: from, startColumn: 1, endLineNumber: to, endColumn: 1 },
  options: { isWholeLine: true, className, marginClassName },
});

/** A frame around a value, as the panel and the cards draw it. */
export const markValue = ({ from, to }: Range): Mark => ({
  range: { startLineNumber: from.line, startColumn: from.column, endLineNumber: to.line, endColumn: to.column },
  options: { className: "wf-code__at", inlineClassName: "wf-code__at-text" },
});

/** The spaces before a line, made wider. */
export const markIndents = (text: string): Mark[] =>
  text.split("\n").flatMap((line, index) => {
    const wide = indentOf(line);
    return wide === 0 ? [] : [{ range: { startLineNumber: index + 1, startColumn: 1, endLineNumber: index + 1, endColumn: wide + 1 }, options: { inlineClassName: "wf-code__in", inlineClassNameAffectsLetterSpacing: true as const } }];
  });
