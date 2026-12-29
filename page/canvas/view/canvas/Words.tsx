/** The words of a sentence: bold, plain, and the values as pills. One of them can be a field with the cursor. */
import { memo } from "react";
import type { Box, TextLine, Word } from "../../layout/types.ts";
import type { Typing } from "../../state/types.ts";
import { ValueInput } from "../values/ValueInput.tsx";
import { useDesk } from "./context.ts";
import { fieldIn } from "./field-spot.ts";
import type { FieldSpot } from "./field-spot.ts";
import { markOf } from "./marks.ts";
import type { Marked } from "./marks.ts";

const PILL = { n: "wf-pill--name", v: "wf-pill--value", g: "wf-pill--gap" };

/** What holds for all words of a step. */
export interface WordsOf {
  /** The step is the only one chosen: a press on a value begins to type there. */
  open: boolean;
  marked: Marked;
  /** The first card of a function: its names are what it gets. */
  inputs?: boolean;
  typing: Typing | null;
  spot: FieldSpot | null;
}

/** Where the field stands in this box, when one types on the card. When one types in the panel, the card says there what is typed. */
export function useSpot(box: Box, typing: Typing | null): FieldSpot | null {
  const { measure } = useDesk();
  return typing ? fieldIn(box, typing.at, typing.text, measure) : null;
}

function titleOf(word: Word, mark: "" | "made" | "read"): string | undefined {
  const why = mark === "made" ? "Made here, for the chosen step" : mark === "read" ? "Comes from the chosen step" : "";
  return [word.full ?? "", why].filter(Boolean).join("\n") || undefined;
}

export function WordView({ word, of }: { word: Word; of: WordsOf }) {
  const { typing, spot, open, marked, inputs } = of;
  if (typing && spot?.word === word) {
    if (typing.where === "card") return <FieldInPlace typing={typing} spot={spot} />;
    // What was changed elsewhere meanwhile is what the script says now. The panel asks which of the two counts.
    if (!typing.fresh && !typing.outside && typing.text.trim() !== "" && word.key) return <TypedInPlace typing={typing} spot={spot} />;
  }
  const tight = word.tight ? " wf-word--tight" : "";
  if (word.t === "b") return <span className={`wf-word wf-word--bold${tight}`}>{word.s}</span>;
  if (word.t === "w" && !word.key) return <span className={`wf-word${tight}`}>{word.s}</span>;
  const mark = markOf(word, marked, inputs);
  // The panel has the cursor: the card shows which value it is.
  const isTyped = typing?.where === "panel" && typing.at.key === word.key && (typing.at.path ?? []).join() === (word.path ?? []).join();
  const press = open && word.key !== undefined ? { role: "button", "aria-label": word.t === "g" ? `Fill in: ${word.s}` : `Change ${word.full ?? word.s}` } : {};
  return (
    <span
      className={(word.t === "w" ? "wf-word" : `wf-pill ${PILL[word.t]}`) + tight + (mark ? ` wf-pill--${mark}` : "") + (isTyped ? " wf-pill--typed" : "")}
      data-key={word.key} data-path={word.path?.join()} title={titleOf(word, mark)} {...press}
    >
      {word.s}
    </span>
  );
}

/** The field keeps the room of its value. When it is wider, it lies over what stands beside it. */
function FieldInPlace({ typing, spot }: { typing: Typing; spot: FieldSpot }) {
  const { editor } = useDesk();
  return (
    <span className="wf-spot" style={{ width: spot.room }} data-own>
      <ValueInput editor={editor} ctx={editor.ctx()} at={typing.at} where="card" className="wf-spot__field" style={{ left: spot.shift, width: spot.w }} placeholder={spot.word.t === "g" ? spot.word.s : undefined} />
    </span>
  );
}

/** One text, shown in two places: the words beside it stay where they are, so a longer one lies over them. */
function TypedInPlace({ typing, spot: { word, w, shift } }: { typing: Typing; spot: FieldSpot }) {
  const { editor, measure } = useDesk();
  const text = editor.rows()[typing.row]?.text ?? typing.text;
  const isLonger = measure(text, false) + 12 > word.w;
  return (
    <span className="wf-spot" style={{ width: word.w }}>
      <span className="wf-pill wf-pill--typed wf-spot__typed" style={{ left: isLonger ? shift : 0, maxWidth: isLonger ? Math.max(w, word.w) : undefined }} title={text}><span>{text}</span></span>
    </span>
  );
}

export function LineView({ line, of }: { line: TextLine; of: WordsOf }) {
  return (
    <div className={line.quiet ? "wf-line wf-line--quiet" : "wf-line"} style={{ left: line.x, top: line.y }}>
      {line.words.map((word, index) => <WordView key={index} word={word} of={of} />)}
    </div>
  );
}

export const Lines = ({ lines, of }: { lines: readonly TextLine[]; of: WordsOf }) => lines.map((line, index) => <LineView key={index} line={line} of={of} />);

/** The rails beside tests in brackets. */
export const Rails = memo(function Rails({ rails }: { rails: readonly { x: number; y: number; h: number }[] }) {
  return rails.map((rail, index) => <div key={index} className="wf-rail" style={{ left: rail.x, top: rail.y, height: rail.h }} />);
});
