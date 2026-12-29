/**
 * The log in pieces of neighbouring lines. A run can write hundreds of lines between two pictures of the
 * screen, and 2,000 are kept: so a piece in which nothing changed is not even looked at again.
 */
import type { LogLine } from "../../../lib/run/log.ts";

export interface Chunk {
  key: number;
  lines: readonly LogLine[];
  /** The numbers of its first and its last line. A line never changes, so these two say whether the piece did. */
  first: number;
  last: number;
}

export const CHUNK = 100;

/** A line stays in its piece while those before it are dropped. */
export function chunksOf(lines: readonly LogLine[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (let from = 0; from < lines.length; ) {
    const key = Math.floor((lines[from].number - 1) / CHUNK);
    const to = Math.min(lines.length, from + (key + 1) * CHUNK - lines[from].number + 1);
    chunks.push({ key, lines: lines.slice(from, to), first: lines[from].number, last: lines[to - 1].number });
    from = to;
  }
  return chunks;
}
