/** The log of one run: the newest lines, within a ceiling, however many the workflow writes. */
import { beginningOf, EMPTY_OBJECT } from "./result.ts";

export interface LogLine {
  /** 1 for the first line of the run. Lines that are gone are counted. */
  number: number;
  /** `warning`: not written by the workflow, but by us, because a step asked for something that is not there. */
  kind: "log" | "warning";
  text: string;
  /** Only the beginning of a very long line is kept. */
  isCut: boolean;
}

export const LINES_MAX = 2_000;
/** Of all lines together, in characters. */
export const TEXT_MAX = 1_000_000;
export const LINE_MAX = 20_000;

export interface Log {
  add(kind: LogLine["kind"], text: string): void;
  /** A new list, which does not change any more. */
  lines(): LogLine[];
  /** How many lines before these are not kept. */
  hidden(): number;
}

/** `before`: the lines of a run that is continued, and how many were not kept. */
export function createLog(before: { lines: readonly LogLine[]; hidden: number } = { lines: [], hidden: 0 }): Log {
  const kept: LogLine[] = [...before.lines];
  /** The first of `kept` that still counts. Taking the first line off a list each time would be slow. */
  let first = 0;
  let count = before.hidden + kept.length;
  let length = kept.reduce((sum, line) => sum + line.text.length, 0);
  return {
    add(kind, written) {
      const text = written.replaceAll(EMPTY_OBJECT, "{}");
      kept.push({ number: ++count, kind, text: beginningOf(text, LINE_MAX), isCut: text.length > LINE_MAX });
      length += kept[kept.length - 1].text.length;
      while (kept.length - first > LINES_MAX || length > TEXT_MAX) length -= kept[first++].text.length;
      if (first > LINES_MAX) {
        kept.splice(0, first);
        first = 0;
      }
    },
    lines: () => kept.slice(first),
    hidden: () => count - (kept.length - first),
  };
}
