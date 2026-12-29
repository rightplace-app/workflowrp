/**
 * Where a field stands when a value is changed on its card, and how wide it is. The card keeps its size
 * while one types: the field takes what its line has left. Then nothing below it jumps with every letter.
 */
import type { Atom } from "../../model/sentence.ts";
import type { Box, Measure, TextLine, Word } from "../../layout/types.ts";
import type { ValueAt } from "../../state/types.ts";

export interface FieldSpot {
  /** Of the field, counted like everything in the box. */
  x: number; y: number; w: number;
  /** The room it has in its line. The field can be wider, then it lies over the words beside it. */
  room: number;
  /** How far the field begins before its place in the line: 0, or less when the edge of the card is near. */
  shift: number;
  /** The word whose place it takes. */
  word: Word;
}

/** A field is never narrower than this, whatever else stands in its line. */
const LEAST = 76;
/** Beside the text in a field: its padding, and the button "$" for names. */
const ROUND = 44;
/** What the head of a frame keeps free at its right: the arrow, the menu, the sign, the number of steps. */
const FOLD = 70, SIGN = 20;
/** The arrow alone: it is never covered, one folds with it. */
const ARROW = 36;

const isAt = (word: Atom, at: ValueAt): boolean => word.key === at.key && (word.path ?? []).join() === (at.path ?? []).join();

const wanted = (word: Word, text: string, measure: Measure): number =>
  Math.ceil(Math.max(word.t === "g" ? word.w - 12 + ROUND : LEAST, measure(text, false) + ROUND));

/**
 * In a sentence. `right(line)`: how far the words of this line go. `most`: how far a field may go that is
 * wider than its room. It rather lies over a button or a count beside the sentence than over the words before it.
 */
function inLines(lines: readonly TextLine[], at: ValueAt, text: string, measure: Measure, right: (line: TextLine) => number, most: number): FieldSpot | null {
  for (const line of lines) {
    let x = line.x;
    for (const [index, word] of line.words.entries()) {
      if (index > 0 && !word.tight) x += 4;
      if (isAt(word, at)) {
        const after = line.words.slice(index + 1).reduce((sum, one) => sum + one.w + (one.tight ? 0 : 4), 0);
        const end = right(line);
        const want = wanted(word, text, measure);
        const room = Math.min(want, Math.max(word.w, end - x - after));
        const w = Math.max(room, Math.min(want, LEAST));
        const shift = Math.min(0, Math.max(most, end) - x - w);
        return { x: x + shift, y: line.y, w, room, shift, word };
      }
      x += word.w;
    }
  }
  return null;
}

const alone = (x: number, y: number, w: number, word: Word): FieldSpot => ({ x, y, w, room: w, shift: 0, word });

/** The field for this value in this box, or `null` when the box does not show the value. */
export function fieldIn(box: Box, at: ValueAt, text: string, measure: Measure): FieldSpot | null {
  switch (box.kind) {
    case "card": {
      const inSentence = inLines(box.lines, at, text, measure, (line) => box.w - 2 - (line.y === 7 ? 28 : 10), box.w - 8);
      if (inSentence) return inSentence;
      const row = box.rows.find((one) => isAt(one.word, at));
      if (row) return alone(40 + row.labelW, row.y + 2, box.w - 52 - row.labelW, row.word);
      return box.result && isAt(box.result.word, at) ? alone(35, box.result.y + 4, box.w - 49, box.result.word) : null;
    }
    case "set": {
      const row = box.rows.find((one) => one.id === at.step);
      if (!row) return null;
      if (isAt(row.name, at)) return alone(40, row.y + 2, Math.max(100, row.nameW), row.name);
      return isAt(row.value, at) ? alone(48 + row.nameW, row.y + 2, box.w - 60 - row.nameW, row.value) : null;
    }
    case "frame":
      return inLines(box.lines, at, text, measure, (line) => box.w - 2 - (line.y === 7 ? FOLD + (box.sign ? SIGN : 0) + (box.count ? measure(box.count, false) + 8 : 0) : 10), box.w - ARROW);
    case "folded":
      return inLines(box.lines, at, text, measure, (line) => box.w - 2 - (line.y === 7 ? FOLD - 8 + (box.sign ? SIGN : 0) : 10), box.w - ARROW);
    // A label is only as wide as its words. The field may go on to the edge of the way below it, and a little
    // into the room beside it: the last value of a label that fills its way would else lie over the word before it.
    case "way":
      return inLines(box.lines, at, text, measure, () => Math.max(box.w - 28, (box.w + box.room) / 2 - 8), Math.max(box.w, (box.w + box.room) / 2) + 24);
    default:
      return null;
  }
}
