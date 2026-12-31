/**
 * The lines between this page and the program that runs workflows (RightPlace's sidecar `rightplace.robinpath`).
 *
 * What the program writes comes in pieces of text, in the order it was written. A piece can end anywhere,
 * also in the middle of a line, and every open page of the Applet hears all of it: also what belongs to the
 * runs of another window. The protocol: robinpath-project/apps/robinpath-rs/rp-robinpath-host/PROTOCOL.md.
 */
import { resultOf, RETURNED } from "./result.ts";
import type { Result } from "./result.ts";

/** As the backend starts it (`backend/src/run.rs`). */
export const EVENT = "@rightplace/workflow.runFrame";
const KEY = "host";
/** What the backend takes at once, in bytes of UTF-8, with the line feeds. */
export const TEXT_MAX_BYTES = 60_000;
/** The program writes no longer line. What is longer is not from it. */
const LINE_MAX = 16 * 1024 * 1024 + 1024;

export type Frame =
  | { t: "log"; run: string; text: string }
  /** The script wants something that the language does not do itself, and waits for an answer. */
  | { t: "call"; run: string; call: number; name: string; args: unknown[]; /** Names the call when the run is continued. A program before 0.2.0 has none: its runs can not be. */ mark: string | null; /** Names it whatever the script around it is. */ key: string; clock: number[] }
  /** The statement it is at. */
  | { t: "at"; run: string; line: number; column: number }
  /** It came to the step it began anew with. `calls`: those before it, as they are in this run. */
  | { t: "from"; run: string; calls: { mark: string; clock: number[] }[] }
  | { t: "done"; run: string; result: Result }
  | { t: "done"; run: string; error: RunError }
  /** A line of ours that was not carried out. */
  | { t: "error"; code: string; run: string | null };

export interface RunError { code: string; message: string; /** From 1; 0 when it has no place. */ line: number; /** From 1, in bytes. */ column: number }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const number = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

const clockIn = (value: unknown): number[] => (Array.isArray(value) ? value.map(number) : []);

/** The text in one event; `null` when it is not the program's output. */
export function pieceOf(payload: unknown): string | null {
  return isRecord(payload) && payload.key === KEY && payload.stream === "stdout" && typeof payload.chunk === "string" ? payload.chunk : null;
}

/** Puts pieces together to lines. Gives the lines that are complete; the rest waits for its line feed. */
export function lineReader(max = LINE_MAX): (piece: string) => string[] {
  let begun: string[] = [];
  let length = 0;
  return (piece) => {
    const lines: string[] = [];
    let from = 0;
    for (let end = piece.indexOf("\n"); end >= 0; end = piece.indexOf("\n", from)) {
      if (length + end - from <= max) lines.push(begun.join("") + piece.slice(from, end));
      begun = [];
      length = 0;
      from = end + 1;
    }
    if (from < piece.length) {
      length += piece.length - from;
      // Nothing can use a line that long, so it is not kept either.
      if (length > max) begun = [];
      else begun.push(piece.slice(from));
    }
    return lines;
  };
}

/** The program writes `t` and `run` first, and the ids of our runs need no escapes. */
const HEAD = /^\{"t":"(?:log|at|from|call|done)","run":"([^"\\]*)"/;

/**
 * A line as a frame. `null` for what this page has nothing to do with: runs that are not `mine`, the
 * program's greeting, and a line that is none, as when the page began to listen in the middle of one.
 */
export function readFrame(line: string, mine: (run: string) => boolean): Frame | null {
  // Another window may log a hundred thousand lines. They are left alone after a look at the id.
  const head = HEAD.exec(line);
  if (head && !mine(head[1])) return null;
  let frame: unknown;
  try {
    frame = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(frame)) return null;
  const run = typeof frame.run === "string" ? frame.run : null;
  if (frame.t === "error") return { t: "error", code: String(frame.code), run };
  if (run === null || !mine(run)) return null;
  if (frame.t === "log" && typeof frame.text === "string") return { t: "log", run, text: frame.text };
  if (frame.t === "call" && Number.isInteger(frame.call)) return { t: "call", run, call: frame.call as number, name: String(frame.name), args: Array.isArray(frame.args) ? frame.args : [], mark: typeof frame.mark === "string" ? frame.mark : null, key: typeof frame.key === "string" ? frame.key : "", clock: clockIn(frame.clock) };
  if (frame.t === "at") return { t: "at", run, line: number(frame.line), column: number(frame.column) };
  if (frame.t === "from") return { t: "from", run, calls: (Array.isArray(frame.calls) ? frame.calls : []).map((call: unknown) => (isRecord(call) ? { mark: String(call.mark), clock: clockIn(call.clock) } : { mark: "", clock: [] })) };
  if (frame.t !== "done") return null;
  if (!isRecord(frame.err)) return { t: "done", run, result: resultOf(line, frame.ok, String(frame.type)) };
  const { code, message, line: at, column } = frame.err;
  // Every real error has the line of its step, also one whose own message is "return".
  if (code === "script_error" && message === "return" && number(at) === 0) return { t: "done", run, result: RETURNED };
  return { t: "done", run, error: { code: String(code), message: String(message), line: number(at), column: number(column) } };
}

const encoder = new TextEncoder();
export const bytesOf = (text: string): number => encoder.encode(text).length;

/** A frame of ours as the line that is written. */
export const lineOf = (frame: Record<string, unknown>): string => `${JSON.stringify(frame)}\n`;

/**
 * The line that starts a run. A half character, which an editor can leave behind when an emoji is cut in
 * two, would make the program refuse the line without saying for which run.
 */
export const runLine = (run: string, script: string, timeoutMs: number, seed: string, past = 0, { vars, from }: RunHow = {}): string =>
  lineOf({ t: "run", run, script: script.replace(/\p{Surrogate}/gu, "\uFFFD"), timeoutMs, seed, trace: true, ...(vars && Object.keys(vars).length > 0 ? { vars } : {}), ...(past > 0 ? { past } : {}), ...(from ? { from } : {}) });

export interface RunHow {
  /** The values the script begins with, by their names without "$". */
  vars?: Record<string, unknown>;
  /** The place of the step to begin with, for a run that goes on from what the last one had come to. */
  from?: Place;
}
export interface Place { line: number; column: number }

/** A call that was answered, as the program takes it back (PROTOCOL.md, section 15). */
export type PastCall = { mark: string; key?: string; /** A person gave the answer: nobody else may use it for another run. */ isPersons?: true; clock: number[] } & ({ ok: unknown } | { err: { code: string; message: string } });

/** The lines that go before the one of a run that is continued: its answered calls, as many in each as fit. */
export function pastLines(run: string, past: readonly PastCall[]): string[] {
  const lines: string[] = [];
  let calls: PastCall[] = [];
  for (const { isPersons: _, ...call } of past) {
    if (calls.length > 0 && bytesOf(lineOf({ t: "past", run, calls: [...calls, call] })) > TEXT_MAX_BYTES) {
      lines.push(lineOf({ t: "past", run, calls }));
      calls = [];
    }
    calls.push(call);
  }
  return calls.length === 0 ? lines : [...lines, lineOf({ t: "past", run, calls })];
}
