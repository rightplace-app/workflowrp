/**
 * Runs workflows, for one page. Without a screen: what the page shows, it reads here.
 *
 *     const runner = createRunner({ call, listen });
 *     runner.subscribe(draw);
 *     runner.start(workflow, script); // then runner.get(workflow) tells how it goes
 *     runner.stop(workflow);
 *
 * One program runs the workflows of all windows, and every page hears everything it says. So a page takes
 * only what belongs to its own runs, whose names have a random part, and stops a run by asking the program
 * to end that run. The program itself is ended only when it does not answer any more.
 *
 * Only what the program told is shown. Where it told nothing (it is gone, or it is silent), the run is
 * brought to an end here with words that say so; when its real end still comes, that one counts.
 */
import type { Script } from "../../canvas/model/types.ts";
import { bytesOf, lineOf, lineReader, pieceOf, readFrame, runLine, TEXT_MAX_BYTES } from "./frames.ts";
import type { Frame } from "./frames.ts";
import { onceEach } from "./hearing.ts";
import { createLog } from "./log.ts";
import type { Log } from "./log.ts";
import { isOver, refusalOf } from "./types.ts";
import type { LeftOut, Problem, Run, RunState } from "./types.ts";
import { stepAt } from "./where.ts";
import { notAvailable } from "./words.ts";
import { createWriter } from "./writer.ts";

export type Verb = "startRunner" | "sendToRunner" | "runnerStatus" | "stopRunner";

export interface RunnerOptions {
  /** A method of the backend. */
  call(verb: Verb, params: Record<string, unknown>): Promise<unknown>;
  /**
   * What ends it. That it resolves does not say that anything is heard: in its frame a page is not told when
   * RightPlace begins to listen for it, nor when it does not. So the page asks the program first (`reach`).
   */
  listen(heard: (payload: unknown) => void): Promise<() => void>;
  /** How long a workflow may run. */
  timeoutMs?: number;
  /** Runs it with the next picture of the screen. Many changes in between are told as one. */
  draw?(tell: () => void): void;
  /** Only the tests give another one. */
  clock?: Clock;
}

export interface Clock { now(): number; after(ms: number, run: () => void): void }

export interface Runner {
  /** The last run of a workflow. The same object while nothing changed. */
  get(workflow: string): Run | null;
  subscribe(listener: () => void): () => void;
  /** Runs it with the script as the editor shows it. False while the workflow still runs. */
  start(workflow: string, script: Pick<Script, "text"> & Partial<Script>, leftOut?: LeftOut): boolean;
  stop(workflow: string): void;
  /** For a workflow that was deleted. */
  forget(workflow: string): void;
  /** Ends what still runs. For a page that is closed, not for one that is only hidden. */
  close(): void;
}

export const TIMEOUT_MS = 60_000;
const LOOK_MS = 3_000;
/** One that is just ending is gone after three seconds. */
const AGAIN_MS = 300;
const AGAIN_TIMES = 20;
/** After "Stop", and after the time a run may take: until then its end should have come. */
const END_MS = 5_000;
/** The program answers in milliseconds. After so long a silence it does not answer any more. */
const SILENCE_MS = 3_000;
/** Before the first run of a page: so often, and for so long each time, it asks whether it hears the program. */
const REACH_MS = 500;
const REACH_TIMES = 20;
/** An answer to a step that could not be written is tried so often. */
const REPLY_TIMES = 4;
/** What was written before the program ended may still be on its way. */
const LATE_MS = 1_000;
/** A run that the program neither ends nor forgets is given up after asking so often, every five seconds. */
const ROUNDS = 12;

/** With these the program did not begin with the script (PROTOCOL.md, section 9). */
const NOT_BEGUN = new Set(["syntax_error", "busy", "bad_request"]);

const NOTHING_LEFT_OUT: LeftOut = { steps: 0, values: 0 };

interface Live {
  now: Omit<Run, "lines" | "hidden">;
  read: Pick<Script, "text"> & Partial<Script>;
  log: Log;
  /** Which start of the program it runs in. */
  program: string | null;
  isSent: boolean;
  /** Its end was concluded here and not told by the program. */
  isGuessed: boolean;
  /** The program does not know it (any more). */
  isUnknown: boolean;
  /** Its time was over, and we end it. */
  isLate: boolean;
  shown: Run;
}

const screen = (tell: () => void): void => {
  let isTold = false;
  const once = () => {
    if (!isTold) tell();
    isTold = true;
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(once);
  // A page that is hidden gets no pictures, but its footer still tells how it goes.
  setTimeout(once, 200);
};
const time: Clock = { now: () => Date.now(), after: (ms, run) => void setTimeout(run, ms) };

export function createRunner({ call, listen, timeoutMs = TIMEOUT_MS, draw = screen, clock = time }: RunnerOptions): Runner {
  const listeners = new Set<() => void>();
  const byWorkflow = new Map<string, Live>();
  const byId = new Map<string, Live>();
  const page = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  /** So begin the names of runs that nobody has. */
  const none = `${page}-none-`;
  let count = 0;
  let isClosed = false;

  /* ---------------------------------------------------------- what is shown */

  const changed = new Set<Live>();
  let isDrawing = false;
  const tell = () => {
    isDrawing = false;
    if (changed.size === 0) return;
    for (const live of changed) live.shown = pictureOf(live);
    changed.clear();
    for (const listener of [...listeners]) listener();
  };
  /** Log lines are told with the next picture; what a person waits for, at once. */
  const change = (live: Live, isUrgent = true) => {
    changed.add(live);
    if (isUrgent) tell();
    else if (!isDrawing) {
      isDrawing = true;
      draw(tell);
    }
  };

  const wait = async (ms: number): Promise<void> => {
    const from = clock.now();
    await new Promise<void>((done) => clock.after(ms, done));
    // The Mac slept, or the page was held: what the program said meanwhile comes only now.
    if (clock.now() - from > ms + 1_500) await new Promise<void>((done) => clock.after(ms, done));
  };

  /* -------------------------------------------------------------- the ends */

  const end = (live: Live, state: RunState, more: Partial<Run> = {}, isGuessed = false) => {
    Object.assign(live.now, { state, endedAt: clock.now(), problem: null, result: null }, more);
    live.isGuessed = isGuessed;
    change(live);
  };
  const problem = (code: string, message = ""): { problem: Problem } => ({ problem: { code, message, line: 0, column: 0, step: null } });
  /** The program told nothing, and nothing will come. */
  const giveUp = (live: Live, code: "program_ended" | "no_answer" | "unreachable") =>
    live.now.state === "stopping" ? end(live, "stopped", {}, true) : end(live, "failed", problem(code), true);

  /* ------------------------------------------------------------- listening */

  /** When the program was last heard, whatever it said and to whom. */
  let heardAt = 0;
  /** Whether an answer of the program ever came to this page. */
  let isHeard = false;
  let firstHeard = (): void => undefined;
  const heardOnce = new Promise<void>((done) => (firstHeard = done));
  const hear = (frame: Frame) => {
    if (frame.t === "error" && frame.run?.startsWith(none)) {
      isHeard = true;
      firstHeard();
    }
    const live = frame.run === null ? undefined : byId.get(frame.run);
    if (!live || (isOver(live.now) && !live.isGuessed)) return;
    if (frame.t === "error") {
      if (frame.code === "unknown_run") live.isUnknown = true;
      return;
    }
    if (live.now.state === "starting") {
      live.now.state = "running";
      change(live);
    }
    if (frame.t === "log") {
      live.log.add("log", frame.text);
      change(live, false);
    } else if (frame.t === "call") {
      const message = notAvailable(frame.name);
      live.log.add("warning", message);
      change(live, false);
      void reply(live, lineOf({ t: "reply", call: frame.call, err: { code: "not_available", message } }));
    } else if ("result" in frame) end(live, "done", { result: frame.result });
    else if (frame.error.code !== "cancelled") {
      const { code, line, column } = frame.error;
      end(live, NOT_BEGUN.has(code) ? "refused" : "failed", { problem: { ...frame.error, step: live.read.parts && line > 0 ? stepAt(live.read as Script, line, column) : null } });
    } else if (live.now.state === "stopping") end(live, "stopped");
    else if (live.isLate) end(live, "failed", problem("timeout"));
    // Nobody asked for it: the program cancels all runs when it is ended itself.
    else if (!isOver(live.now)) giveUp(live, "program_ended");
  };

  let listening: Promise<() => void> | null = null;
  const beListening = (): Promise<() => void> => {
    if (listening) return listening;
    const linesOf = lineReader();
    const isNew = onceEach(none);
    listening = listen((payload) => {
      const piece = pieceOf(payload);
      if (piece === null || isClosed || !isNew(piece)) return;
      heardAt = clock.now();
      for (const line of linesOf(piece)) {
        const frame = readFrame(line, (run) => byId.has(run));
        if (frame) hear(frame);
      }
    }).catch((error: unknown) => {
      listening = null;
      throw error;
    });
    return listening;
  };

  /* --------------------------------------------------------------- running */

  const write = createWriter((text) => call("sendToRunner", { text }));
  const cancel = (run: string) => void write(lineOf({ t: "cancel", run })).catch(() => undefined);
  /** Asks for a run nobody has. The program answers to that at once, also while all its runs are busy. */
  let asks = 0;
  const question = (): string => lineOf({ t: "cancel", run: `${none}${++asks}` });

  /**
   * Whether this page hears the program. Only then a run is sent: one that nobody hears would go on unseen, and
   * its silence would be taken for the program's, which is then ended for all windows.
   */
  const reach = async (): Promise<boolean> => {
    for (let tries = 0; !isHeard && !isClosed && tries < REACH_TIMES; tries++) {
      await write(question());
      if (!isHeard) await Promise.race([heardOnce, wait(REACH_MS)]);
    }
    return isHeard;
  };
  /** Asked once for all that begin meanwhile. */
  let reaching: Promise<boolean> | null = null;

  /** The script waits for it, and without it until its time is over. */
  const reply = async (live: Live, line: string): Promise<void> => {
    for (let tries = 1; tries <= REPLY_TIMES; tries++) {
      if (tries > 1) await wait(AGAIN_MS);
      if (isOver(live.now)) return;
      try {
        return await write(line);
      } catch (error) {
        // Whether the program ended is looked at anyway.
        if (refusalOf(error).code === "RUNNER_GONE") return;
      }
    }
    cancel(live.now.id);
    giveUp(live, "unreachable");
  };

  const begin = async (live: Live): Promise<void> => {
    const refuse = (code: string, message = "") => {
      if (isOver(live.now)) return;
      // When it was sent and the answer is a refusal, it may still have arrived: then its real end counts.
      if (live.now.state === "stopping") end(live, "stopped", {}, live.isSent);
      else end(live, "refused", problem(code, message), live.isSent);
    };
    const line = runLine(live.now.id, live.read.text, timeoutMs);
    if (bytesOf(line) > TEXT_MAX_BYTES) return refuse("too_long");
    void watchTime(live);
    try {
      const ear = beListening();
      await ear;
      for (let tries = 0; tries < AGAIN_TIMES; tries++) {
        if (tries > 0) await wait(AGAIN_MS);
        if (isOver(live.now)) return;
        const answer = (await call("startRunner", {})) as { running?: boolean; processKey?: string | null } | null;
        if (isOver(live.now)) return;
        if (!answer?.running) continue;
        try {
          if (!(await (reaching ??= reach().finally(() => (reaching = null))))) {
            // The next press listens anew.
            if (listening === ear) listening = null;
            void ear.then((unlisten) => unlisten());
            return refuse("not_heard");
          }
          if (isOver(live.now)) return;
          live.program = answer.processKey ?? null;
          live.isSent = true;
          live.now.startedAt = clock.now();
          void look();
          // How often each piece comes is counted anew with each run.
          const both = question() + line;
          await write(bytesOf(both) > TEXT_MAX_BYTES ? line : both);
        } catch (error) {
          // It ended between the two calls. Nothing of the run was taken, so it can begin again.
          if (refusalOf(error).code === "RUNNER_GONE" && live.now.state === "starting") {
            live.isSent = false;
            continue;
          }
          if (live.isSent) cancel(live.now.id);
          throw error;
        }
        if (live.now.state === "starting") {
          live.now.state = "running";
          change(live);
        }
        return;
      }
      refuse("not_started", "The program is still ending.");
    } catch (error) {
      const { message, reason } = refusalOf(error);
      refuse(reason ?? "not_started", message);
    }
  };

  /** While something runs: does the program still run? Asking also keeps the program from ending on its own. */
  let isLooking = false;
  const look = async (): Promise<void> => {
    if (isLooking) return;
    isLooking = true;
    for (;;) {
      await wait(LOOK_MS);
      const running = [...byId.values()].filter((live) => live.isSent && !isOver(live.now)).map((live) => ({ live, program: live.program }));
      if (running.length === 0 || isClosed) break;
      let answer: { running?: boolean; processKey?: string | null } | null;
      try {
        answer = (await call("runnerStatus", {})) as typeof answer;
      } catch {
        continue; // This says nothing about the program. The next look may.
      }
      const gone = running.filter(({ live, program }) => live.program === program && (!answer?.running || (answer.processKey ?? null) !== program));
      if (gone.length > 0) void goodbye(gone.map(({ live }) => live));
    }
    isLooking = false;
  };
  const goodbye = async (lives: Live[]) => {
    // Not for ever: it may be the next program that is heard, with the runs of another window.
    for (let times = 0; times < 10; times++) {
      await wait(LATE_MS);
      if (clock.now() - heardAt >= LATE_MS) break;
    }
    for (const live of lives) if (!isOver(live.now)) giveUp(live, "program_ended");
  };

  /** The program ends a run after its time by itself. This is for when that does not happen, or is not heard. */
  const watchTime = async (live: Live) => {
    // Counted, and not read from the clock: while the Mac sleeps, the time of the program stands still too.
    for (let left = timeoutMs + END_MS; left > 0; left -= live.isSent ? END_MS : 0) {
      if (isOver(live.now) || isClosed) return;
      await wait(END_MS);
    }
    live.isLate = true;
    await insist(live);
  };
  const insist = async (live: Live): Promise<void> => {
    for (let round = 1; !isOver(live.now) && !isClosed; round++) {
      const askedAt = clock.now();
      let isGone = false;
      cancel(live.now.id);
      write(question()).catch((error: unknown) => (isGone = refusalOf(error).code === "RUNNER_GONE"));
      await wait(SILENCE_MS);
      if (isOver(live.now)) return;
      if (isGone) return giveUp(live, "program_ended");
      if (heardAt < askedAt) {
        await call("stopRunner", {}).catch(() => undefined);
        for (const other of byId.values()) if (other.isSent && other.program === live.program && !isOver(other.now)) giveUp(other, "no_answer");
        return;
      }
      // It answers, and does not know the run any more. Its end is lost, or still behind many lines of others.
      if (live.isUnknown && (round > 2 || clock.now() - heardAt >= LATE_MS)) return giveUp(live, "no_answer");
      if (round > ROUNDS) return giveUp(live, "no_answer");
      await wait(END_MS - SILENCE_MS);
    }
  };

  const drop = (live: Live) => {
    byId.delete(live.now.id);
    changed.delete(live);
  };
  const stopLive = (live: Live) => {
    if (isOver(live.now) || live.now.state === "stopping") return;
    // Nothing was sent yet, and nothing will be.
    if (!live.isSent) return end(live, "stopped");
    live.now.state = "stopping";
    change(live);
    cancel(live.now.id);
    void wait(END_MS).then(() => insist(live));
  };

  return {
    get: (workflow) => byWorkflow.get(workflow)?.shown ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start(workflow, script, leftOut = NOTHING_LEFT_OUT) {
      const before = byWorkflow.get(workflow);
      if (isClosed || (before && !isOver(before.now))) return false;
      if (before) drop(before);
      const now: Live["now"] = { id: `${page}-${++count}`, workflow, state: "starting", script: script.text, leftOut, startedAt: clock.now(), endedAt: null, result: null, problem: null };
      const live: Live = { now, read: script, log: createLog(), program: null, isSent: false, isGuessed: false, isUnknown: false, isLate: false, shown: { ...now, lines: [], hidden: 0 } };
      byWorkflow.set(workflow, live);
      byId.set(now.id, live);
      change(live);
      void begin(live);
      return true;
    },
    stop(workflow) {
      const live = byWorkflow.get(workflow);
      if (live) stopLive(live);
    },
    forget(workflow) {
      const live = byWorkflow.get(workflow);
      if (!live) return;
      if (!isOver(live.now)) {
        if (live.isSent) cancel(live.now.id);
        live.now.state = "stopped";
      }
      byWorkflow.delete(workflow);
      drop(live);
      for (const listener of [...listeners]) listener();
    },
    close() {
      if (isClosed) return;
      for (const live of byId.values()) stopLive(live);
      isClosed = true;
      void listening?.then((unlisten) => unlisten(), () => undefined);
      listeners.clear();
    },
  };
}

const pictureOf = ({ now, log }: Live): Run => ({ ...now, lines: log.lines(), hidden: log.hidden() });
