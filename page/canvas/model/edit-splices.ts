/**
 * Replacements of text: carrying them out, making one round of them out of two, and finding a letter
 * of the old text again in the new one.
 */
import type { Splice } from "./types.ts";

/** The text after the replacements. They have to be in the order of the text and may not overlap. */
export function applySplices(text: string, splices: readonly Splice[]): string {
  let out = "";
  let at = 0;
  for (const { span, text: added } of splices) {
    out += text.slice(at, span.from) + added;
    at = span.to;
  }
  return out + text.slice(at);
}

/** In the order of the text. Where several begin at one place, those that only put something in come first, in the order they were given. */
export function inTextOrder(splices: readonly Splice[]): Splice[] {
  return [...splices].sort((a, b) => a.span.from - b.span.from || a.span.to - b.span.to);
}

/** Text that was kept, by its old place, or text that is new. */
type Piece = { from: number; to: number } | string;

const sizeOf = (piece: Piece): number => (typeof piece === "string" ? piece.length : piece.to - piece.from);

function piecesOf(length: number, splices: readonly Splice[]): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const { span, text } of splices) {
    if (span.from > at) pieces.push({ from: at, to: span.from });
    if (text !== "") pieces.push(text);
    at = span.to;
  }
  if (length > at) pieces.push({ from: at, to: length });
  return pieces;
}

/** Two rounds as one: `second` speaks of the text that `first` left behind, the result of the text before both. */
export function joinSplices(length: number, first: readonly Splice[], second: readonly Splice[]): Splice[] {
  const middle = piecesOf(length, first);
  const pieces: Piece[] = [];
  let index = 0;
  let start = 0;
  const copy = (from: number, to: number) => {
    while (index < middle.length && start + sizeOf(middle[index]) <= from) start += sizeOf(middle[index++]);
    for (let next = index, begin = start; next < middle.length && begin < to; begin += sizeOf(middle[next++])) {
      const piece = middle[next];
      const a = Math.max(from - begin, 0);
      const b = Math.min(to - begin, sizeOf(piece));
      if (a < b) pieces.push(typeof piece === "string" ? piece.slice(a, b) : { from: piece.from + a, to: piece.from + b });
    }
  };
  let at = 0;
  for (const { span, text } of second) {
    copy(at, span.from);
    if (text !== "") pieces.push(text);
    at = span.to;
  }
  copy(at, Infinity);

  const joined: Splice[] = [];
  let old = 0;
  let text = "";
  const close = (to: number) => {
    if (to > old || text !== "") joined.push({ span: { from: old, to }, text });
    text = "";
  };
  for (const piece of pieces) {
    if (typeof piece === "string") text += piece;
    else {
      close(piece.from);
      old = piece.to;
    }
  }
  close(length);
  return joined;
}

export interface Found {
  at: number;
  /** False when the letter itself was replaced, and this is where the text that replaced it begins. */
  sure: boolean;
}

/**
 * Tells where a letter of the old text stands in the new one; `null` when it is gone. What is put in
 * exactly before the letter moves it on.
 */
export function carrier(splices: readonly Splice[]): (at: number) => Found | null {
  const grown: number[] = [];
  let sum = 0;
  for (const { span, text } of splices) grown.push((sum += text.length - (span.to - span.from)));
  return (at) => {
    let low = 0;
    let high = splices.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (splices[middle].span.from <= at) low = middle + 1;
      else high = middle;
    }
    if (low === 0) return { at, sure: true };
    const { span, text } = splices[low - 1];
    if (at >= span.to) return { at: at + grown[low - 1], sure: true };
    return at === span.from && text !== "" ? { at: at + grown[low - 1] - text.length + (span.to - span.from), sure: false } : null;
  };
}
