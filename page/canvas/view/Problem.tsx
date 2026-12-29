/** The script cannot be read: what is wrong, where, and the way out of it. */
import { useMemo } from "react";
import type { MissingEnd } from "../model/edit.ts";
import type { Problem, Script } from "../model/types.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { standingWords, whenWords } from "../../lib/when.ts";
import { Icon } from "./Icon.tsx";
import { paint } from "./panel/paint.ts";
import type { CodeLine } from "./panel/paint.ts";

/** The problem that locks the canvas, if there is one. */
export const lockOf = (script: Script): Problem | undefined => script.problems.find((problem) => problem.locks);

/** Over the canvas, which shows what can be read, faded. `since`: when it began, if one was there. `onOpenCode` when nothing else on the screen leads there. */
export function ProblemNote({ since, onOpenCode }: { since: number | null; onOpenCode?(): void }) {
  return (
    <div className="wf-note" role="alert">
      <span className="wf-note__icon"><Icon name="Lock" /></span>
      <span className="wf-note__text"><b>This workflow cannot be read{since === null ? "" : ` since ${whenWords(since)}`}.</b> The picture shows what can be read, and is locked.</span>
      {onOpenCode && <button type="button" className="wf-link" onClick={onOpenCode}>Open in Code</button>}
    </div>
  );
}

/** So many lines are shown above and below a wrong one. */
const AROUND = 1;

/** The lines that tell what is wrong; a number is so many lines left out. */
function linesFor(script: Script, bad: readonly number[]): (CodeLine | number)[] {
  const all = paint(script, { from: 0, to: script.text.length });
  const shown = new Set(bad.flatMap((line) => Array.from({ length: 2 * AROUND + 1 }, (_, index) => line - AROUND + index)));
  const last = Math.max(...bad);
  const out: (CodeLine | number)[] = [];
  let left = 0;
  for (const line of all.slice(0, bad.length > 1 ? last : last + AROUND)) {
    if (!shown.has(line.number)) left += out.length > 0 ? 1 : 0;
    else {
      // One line left out would take as much room as the line itself.
      if (left > 0) out.push(left === 1 ? all[line.number - 2] : left);
      left = 0;
      if (out.length > 0 || line.pieces.length > 0) out.push(line);
    }
  }
  return out;
}

export interface ProblemPanelProps {
  editor: CanvasEditor;
  script: Script;
  /** The one line that would repair it. */
  missing: MissingEnd | null;
  onOpenCode(line: number): void;
  onClose(): void;
}

/** In the place of the panel: a step cannot be edited while its script cannot be read. */
export function ProblemPanel({ editor, script, missing, onOpenCode, onClose }: ProblemPanelProps) {
  const locks = script.problems.filter((problem) => problem.locks);
  const [first] = locks;
  const next = missing?.next ?? null;
  const lines = useMemo(() => (first ? linesFor(script, next === null ? [first.line] : [first.line, next]) : []), [script, first, next]);
  if (!first) return null;
  const isBad = (line: number) => line === next || locks.some((problem) => problem.line === line);
  const least = Math.min(...lines.map((line) => (typeof line === "number" || line.pieces.length === 0 ? Infinity : line.indent)));
  // The last moment at which it could be read.
  const since = editor.brokenSince();
  return (
    <aside className="wf-problem" aria-label="Problem">
      <div className="wf-problem__head">
        <Icon name="TriangleAlert" />
        <b className="wf-problem__title">{locks.length === 1 ? "1 problem" : `${locks.length} problems`}</b>
        <span className="wf-problem__where">line {first.line}</span>
        <button type="button" className="wf-head__button" aria-label="Close the panel" title="Close the panel" onClick={onClose}><Icon name="X" /></button>
      </div>
      <div className="wf-problem__body">
        <section className="wf-problem__part">
          <b>{missing ? `The “${missing.word}” in line ${missing.line} is not closed.` : first.text}</b>
          {missing && <div className="wf-problem__why">{missing.why}</div>}
          <div className="wf-problem__code">
            {lines.map((line, index) => typeof line === "number" ? (
              <div key={`left ${index}`} className="wf-panel__line wf-panel__code-quiet"><span className="wf-panel__line-number">…</span><span style={{ paddingLeft: 20 }}>{line} lines</span></div>
            ) : (
              <div key={line.number} className={`wf-panel__line${isBad(line.number) ? " wf-problem__line--bad" : ""}`}>
                <span className="wf-panel__line-number">{line.number}</span>
                <span className="wf-panel__line-text" style={{ paddingLeft: Math.min((line.indent - (Number.isFinite(least) ? least : 0)) * 5, 80) }}>
                  {line.pieces.map((piece, at) => <span key={at} className={piece.kind ? `wf-panel__code-${piece.kind}` : undefined}>{piece.text}</span>)}
                </span>
              </div>
            ))}
          </div>
          {locks.length > 1 && <ul className="wf-problem__more">{locks.slice(1, 6).map((problem) => <li key={problem.span.from}>{problem.text}</li>)}</ul>}
          <div className="wf-problem__foot">
            <button type="button" className="wf-link" onClick={() => onOpenCode(first.line)}>Open in Code</button>
            {missing && <button type="button" className="wf-value-button wf-value-button--main" onClick={() => editor.closeBlock()}>{addWords(missing)}</button>}
          </div>
        </section>
        {since !== null && (
          <section className="wf-problem__part">
            <h4 className="wf-problem__heading">Last version that can be read</h4>
            <div className="wf-problem__back"><span>{standingWords(since)}</span><button type="button" className="wf-value-button" onClick={() => editor.goBack()}>Go back to it</button></div>
          </section>
        )}
      </div>
    </aside>
  );
}

const addWords = ({ end, after }: MissingEnd): string => `Add “${end}” after line ${after}`;

/** Beside the wrong line in the code. */
export function ProblemTip({ problem, missing, onAdd }: { problem: Problem; missing: MissingEnd | null; onAdd(): void }) {
  return (
    <div className="wf-tip wf-tip--bad">
      <Icon name="TriangleAlert" />
      <span>{missing ? `This “${missing.word}” is not closed` : problem.text}</span>
      {missing && <button type="button" className="wf-link" onClick={onAdd}>{addWords(missing)}</button>}
    </div>
  );
}

/**
 * Round the wrong step on the canvas: a red frame, and in one word what it lacks. `seen`: how much of a
 * wide block is in sight beside its left edge. The word stands in that, and not at an end nobody sees.
 */
export function WrongPlace({ area: { x, y, w, h }, isBlock, seen, problem }: { area: { x: number; y: number; w: number; h: number }; isBlock: boolean; seen: number; problem: Problem }) {
  return (
    <div className={`wf-wrong${isBlock ? " wf-wrong--block" : ""}`} style={{ left: x, top: y, width: w, height: h }}>
      <div className="wf-tip" style={isBlock ? { right: Math.max(0, w - seen) + 12 } : undefined}><Icon name="TriangleAlert" />{problem.end ? `“${problem.end}” is missing here` : "This cannot be read"}</div>
    </div>
  );
}
