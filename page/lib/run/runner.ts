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
 * A step that asks a person ends the run in the program. With the answer the script is started again, with all
 * answers it had so far, and goes on where it asked (PROTOCOL.md, section 15). That is the same way whether
 * RightPlace was closed meanwhile or not. What waits is kept by the `Keeper`.
 *
 * Only what the program told is shown. Where it told nothing (it is gone, or it is silent), the run is
 * brought to an end here with words that say so; when its real end still comes, that one counts.
 */
import type { Script } from "../../canvas/model/types.ts";
import { bytesOf, lineOf, lineReader, pastLines, pieceOf, readFrame, runLine, TEXT_MAX_BYTES } from "./frames.ts";
import type { Frame, PastCall, Place } from "./frames.ts";
import { varsOf, withTitles } from "../saved-runs.ts";
import type { RunValue } from "../saved-runs.ts";
import { onceEach } from "./hearing.ts";
import { createLog } from "./log.ts";
import type { Log } from "./log.ts";
import type { Keeper, Waiting } from "./keeper.ts";
import { isOver, refusalOf } from "./types.ts";
import type { Asking, LeftOut, Problem, Question, Reached, Run, RunState } from "./types.ts";
import { placeOf, stepAt } from "./where.ts";
import { NO_AGENT, NOT_A_PERSON, NOT_ANSWERED, NOT_ASKED_OTHER, NOT_KEPT, notAvailable, mayStillFinish, TOOL_REFUSED, TOOL_TOO_LARGE } from "./words.ts";
import { callOf, callsTools, isTool, TOOL_LOOK_MS, TOOL_TIMEOUT_MS, toolWords } from "./tools.ts";
import type { ToolCaller, ToolSaid } from "./tools.ts";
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
  /** Keeps the runs that wait for a person. Without it no step can ask one. */
  keeper?: Keeper;
  /** Whether it is a person who answers an approval now. Rejects when it is an agent that presses the buttons of the page. */
  confirmPerson?(): Promise<unknown>;
  /** Told once more for one that was given up and then heard of after all. */
  onEnd?(run: Run): void;
  /** Brings questions to agents. It needs the keeper, too. */
  asker?: Asker;
  /** Calls the tools of Applets. It needs the keeper, too: what they answered is kept with a run that waits. */
  tools?: ToolCaller;
  /** How long a workflow may run. */
  timeoutMs?: number;
  /** Runs it with the next picture of the screen. Many changes in between are told as one. */
  draw?(tell: () => void): void;
  /** Only the tests give another one. */
  clock?: Clock;
}

export interface Clock { now(): number; after(ms: number, run: () => void): void }

export interface Asker {
  /** Sends a question, once, however often it is called. */
  ask(id: string, workflow: string, text: string, to: Asking): Promise<Reached>;
  /** The answers that are there. */
  answers(ids: string[]): Promise<Record<string, unknown>>;
  drop(id: string): Promise<unknown>;
}

/** The one question that a person saw. An answer counts for no other one. */
export interface Asked { run: string; askedAt: number; /** `Asking.turn` */ turn?: number }

export interface Runner {
  /** The last run of a workflow. The same object while nothing changed. */
  get(workflow: string): Run | null;
  subscribe(listener: () => void): () => void;
  /** Runs it with the script as the editor shows it. False while the workflow still runs. */
  start(workflow: string, script: Pick<Script, "text"> & Partial<Script>, leftOut?: LeftOut, how?: StartHow): boolean;
  /** Whether a run can begin in the middle: there is a last run, and it has come to an end. */
  hasLast(workflow: string): boolean;
  stop(workflow: string): void;
  /** Goes on with a run that waits. False when it does not wait with this question any more, or when another window answered first. */
  answer(workflow: string, asked: Asked, answer: unknown): Promise<boolean>;
  askOther(workflow: string, asked: Asked, agent: string): Promise<void>;
  /** The runs that wait for a person or an agent, the oldest question first. The same list while nothing changed. */
  waiting(): readonly Run[];
  /** Takes in what the keeper has: runs that wait since before this page, or that another window has asked for or answered. */
  recall(judge?: (workflow: string) => Promise<Verdict>): Promise<void>;
  /** For a workflow that was deleted. */
  forget(workflow: string): void;
  /** Ends what still runs. For a page that is closed, not for one that is only hidden. */
  close(): void;
}

/** Whether a kept run is one of ours: `gone`: its workflow or saved run was deleted, so it ends. `later`: nobody can say here, so it is left as it is. */
export type Verdict = "here" | "gone" | "later";

export interface StartHow {
  /** The step to begin with, with what the last run had come to before it. */
  from?: string;
  /** What the script begins with. Left out, a run from the middle has the values of the last one. */
  values?: readonly RunValue[];
  by?: "page" | "widget";
}

export const TIMEOUT_MS = 60_000;
const LOOK_MS = 3_000;
/** Long before another page takes up a run that was answered (`LEFT_LOOKS`). */
const RENEW_MS = 30_000;
/** So often it is looked whether an agent has answered. */
const TEND_MS = 2_000;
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
const NOT_BEGUN = new Set(["syntax_error", "busy", "bad_request", "from_not_kept", "from_not_reached"]);

/** It goes on after an answer: steps of it ran before. */
const hasBegun = (live: Live): boolean => live.leg !== live.now.id;

const NOTHING_LEFT_OUT: LeftOut = { steps: 0, values: 0 };

interface Live {
  /** The name of the run in the program. It has another one each time it is continued. */
  leg: string;
  seed: string;
  /** The program told where it is. One that does not can not begin in the middle either (before 0.3.0). */
  isTraced: boolean;
  /** Rejects when it is an agent that began it with what a person had answered. */
  person: Promise<unknown> | null;
  /** Where it begins anew, until it has come there. `past` is that of the run before until then. */
  from: Place | null;
  /** The calls that were answered so far. */
  past: PastCall[];
  /** The call it waits with. */
  open: Pick<PastCall, "mark" | "key" | "isPersons" | "clock"> | null;
  /** The keeper has it. */
  isKept: boolean;
  /** The keeper may still have the question before this one, with its answer: nobody may go on from there. */
  isStale: boolean;
  /** Ends when the question is written, or could not be. */
  saving: Promise<void> | null;
  /** When it asked for the last time. */
  askedAt: number;
  reached: Reached;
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
  /** The Resources a person chose in it, with their names. */
  chosen: RunValue[];
  /** When it was said for the last time that this page works on it. */
  renewedAt: number;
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

export function createRunner({ call, listen, keeper, asker, tools, confirmPerson, onEnd, timeoutMs = TIMEOUT_MS, draw = screen, clock = time }: RunnerOptions): Runner {
  const listeners = new Set<() => void>();
  const byWorkflow = new Map<string, Live>();
  const byId = new Map<string, Live>();
  const page = randomHex();
  /** So begin the names of runs that nobody has. */
  const none = `${page}-none-`;
  let count = 0;
  let isClosed = false;

  /* ---------------------------------------------------------- what is shown */

  const changed = new Set<Live>();
  let isDrawing = false;
  let waitingNow: readonly Run[] = [];
  const tell = () => {
    isDrawing = false;
    if (changed.size === 0) return;
    for (const live of changed) live.shown = pictureOf(live);
    changed.clear();
    lookWho();
    for (const listener of [...listeners]) listener();
  };
  const lookWho = () => {
    const next = [...byWorkflow.values()].map((live) => live.shown).filter((run) => run.state === "waiting").sort((a, b) => a.question!.askedAt - b.question!.askedAt);
    if (next.length !== waitingNow.length || next.some((run, at) => run !== waitingNow[at])) waitingNow = next;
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
    const asked = live.now.question;
    Object.assign(live.now, { state, endedAt: clock.now(), problem: null, result: null, question: null, tool: null, ...(state === "waiting" ? {} : { at: null }) }, more);
    live.isGuessed = isGuessed;
    // One that a closed page leaves behind goes on when it is opened again.
    if (state !== "waiting" && !isClosed) letGo(live);
    if (state !== "waiting" && asked?.to && !isClosed) takeBack(live.now.id, asked);
    change(live);
    if (state !== "waiting") onEnd?.(live.shown);
  };
  /** The name of one question. It is no other one's, whatever is asked later. */
  const questionOf = (run: string, { askedAt, to }: Question): string => `${run}-${askedAt}${to?.turn ? `-${to.turn}` : ""}`;
  const takeBack = (run: string, question: Question) => void asker?.drop(questionOf(run, question)).catch(() => undefined);
  /** What came to its end here, and may still be in the keeper: it is never gone on with. */
  const ended = new Set<string>();
  const letGo = (live: Live) => {
    if (!live.isKept && !live.isStale) return;
    live.isKept = live.isStale = false;
    ended.add(live.now.id);
    // When this fails, the next look at what is kept does it.
    void keeper?.drop(live.now.id, undefined, live.askedAt).catch(() => undefined);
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
    if (frame.t === "at") {
      live.isTraced = true;
      // While it is being ended for a question, it is at the step that asks.
      if (live.now.state === "waiting") return;
      live.now.at = { line: frame.line, column: frame.column };
      change(live, false);
    } else if (frame.t === "from") {
      // Of the run before only what stands before the step is still true, and it has other marks in this one.
      live.past = frame.calls.flatMap((call, at) => (live.past[at] ? [{ ...live.past[at], ...call }] : []));
      live.from = null;
    } else if (frame.t === "log") {
      live.log.add("log", frame.text);
      change(live, false);
    } else if (frame.t === "call" && frame.name === "approve" && frame.mark !== null && keeper) {
      const [text, detail, choose] = frame.args;
      const titles = [...(live.now.values ?? []), ...live.chosen];
      void ask(live, { mark: frame.mark, key: frame.key, isPersons: true, clock: frame.clock }, { text: withTitles(String(text ?? ""), titles), detail: withTitles(String(detail ?? ""), titles), ...(typeof choose === "string" ? { choose } : {}) });
    } else if (frame.t === "call" && isTool(frame.name) && frame.mark !== null && tools && keeper) {
      void useTool(live, { ...frame, mark: frame.mark });
    } else if (frame.t === "call" && frame.name === "ask" && frame.mark !== null && keeper && asker && typeof frame.args[1] === "string") {
      const [text, agent, format, like] = frame.args;
      void ask(live, { mark: frame.mark, key: frame.key, clock: frame.clock }, { text: String(text ?? ""), detail: "", to: { agent: agent as string, format: format as Asking["format"], like: like ?? null } });
    } else if (frame.t === "call") {
      const message = frame.name === "ask" && asker && frame.mark !== null ? NO_AGENT : notAvailable(frame.name);
      if (frame.mark !== null) live.past.push({ mark: frame.mark, key: frame.key, clock: frame.clock, err: { code: "not_available", message } });
      live.log.add("warning", message);
      change(live, false);
      void reply(live, lineOf({ t: "reply", call: frame.call, err: { code: "not_available", message } }));
    } else if ("result" in frame) end(live, "done", { result: frame.result });
    else if (frame.error.code !== "cancelled") {
      const { code, line, column } = frame.error;
      end(live, NOT_BEGUN.has(code) && !hasBegun(live) ? "refused" : "failed", { problem: { ...frame.error, step: live.read.parts && line > 0 ? stepAt(live.read as Script, line, column) : null } });
    } else if (live.now.state === "stopping") end(live, "stopped");
    else if (live.isLate) end(live, "failed", problem("timeout"));
    // Nobody asked for it: the program cancels all runs when it is ended itself.
    else if (!isOver(live.now)) giveUp(live, "program_ended");
  };

  /** Calls the tool of an Applet, when the person has allowed it or does so now, and tells the script what came of it. */
  const useTool = async (live: Live, frame: Extract<Frame, { t: "call" }> & { mark: string }): Promise<void> => {
    const facts = tools!.factsOf?.(frame.name);
    const words = toolWords(frame.name, facts);
    const n = live.past.length;
    const isGone = () => isOver(live.now) || live.now.state === "stopping" || live.isLate || isClosed;
    // It was stopped, and this was on its way already.
    if (isGone()) return;
    const tell = (said: { ok: unknown } | { err: { code: string; message: string } }) => {
      live.now.tool = null;
      if (isGone()) return change(live);
      live.past.push({ mark: frame.mark, key: frame.key, clock: frame.clock, ...said });
      change(live);
      void reply(live, lineOf({ t: "reply", call: frame.call, ...said }));
    };
    const fails = (code: string, message: string) => tell({ err: { code, message: `${facts?.applet.name ?? frame.name}: ${message}` } });
    const call = callOf(frame.name, frame.args, facts);
    if (typeof call === "string") return fails("bad_fields", call);
    live.now.tool = { words, asks: false };
    change(live, false);
    for (let isFirst = true; ; isFirst = false) {
      let said: ToolSaid;
      try {
        said = await tools!.call({ id: live.now.id, workflow: live.now.workflow, script: live.read.text }, n, call, isFirst, isGone);
      } catch (error) {
        const { code, message } = refusalOf(error);
        return fails(code || "tool_failed", message || "It did not work");
      }
      if (isGone()) return void (live.now.tool = null);
      if (said.state === "refused") return fails("tool_refused", TOOL_REFUSED);
      if (said.state === "done") {
        if (said.tooLarge) live.log.add("warning", `${words}: ${TOOL_TOO_LARGE}`);
        return tell({ ok: said.answer ?? null });
      }
      if (!live.now.tool.asks) {
        live.now.tool = { words, asks: true };
        change(live);
      }
      await wait(TOOL_LOOK_MS);
      if (isGone()) return void (live.now.tool = null);
    }
  };

  /** When this fails, too, it is tried again with each look, and at its end. */
  const dropStale = (live: Live): Promise<void> => keeper!.drop(live.now.id).then(() => void (live.isStale = false), () => undefined);

  /** The run ends in the program, and is there again when the person has answered. */
  const ask = async (live: Live, open: Pick<PastCall, "mark" | "key" | "isPersons" | "clock">, question: Omit<Question, "askedAt">): Promise<void> => {
    if (live.now.state === "stopping" || live.isLate) return;
    live.open = open;
    cancel(live.leg);
    // No two questions of a run have the same time: it is what tells them apart.
    const askedAt = Math.max(clock.now(), live.askedAt + 1);
    live.askedAt = askedAt;
    let isWritten = (): void => undefined;
    live.saving = new Promise<void>((done) => (isWritten = done));
    // Until this question is written, what is kept is the one before.
    live.isStale ||= live.isKept;
    live.isKept = false;
    end(live, "waiting", { endedAt: null, question: { ...question, askedAt } });
    try {
      await keeper!.save(recordOf(live));
      // It was stopped while it was written.
      if (live.now.state !== "waiting" || byWorkflow.get(live.now.workflow) !== live) {
        ended.add(live.now.id);
        return void keeper!.drop(live.now.id, askedAt).catch(() => undefined);
      }
      live.isKept = true;
      live.isStale = false;
    } catch {
      if (live.isStale) await dropStale(live);
      if (live.now.state !== "waiting") return;
      live.log.add("warning", NOT_KEPT);
      change(live);
    } finally {
      isWritten();
    }
    void tend();
  };

  /** Brings the questions of the runs that wait here to their agents, and the answers back, until none waits. */
  let isTending = false;
  const tend = async (): Promise<void> => {
    if (isTending || !asker) return;
    isTending = true;
    for (;;) {
      const lives = [...byWorkflow.values()].filter((live) => live.now.state === "waiting" && live.now.question?.to);
      if (lives.length === 0 || isClosed) break;
      await Promise.all(lives.map((live) => tendOne(live).catch(() => undefined)));
      if (isClosed) break;
      const waiting = lives.filter((live) => live.now.state === "waiting" && live.reached === "sent");
      const found = waiting.length === 0 ? {} : await asker.answers(waiting.map((live) => questionOf(live.now.id, live.now.question!))).catch((): Record<string, unknown> => ({}));
      for (const live of lives) {
        const { question } = live.now;
        if (!question?.to) continue;
        const id = questionOf(live.now.id, question);
        const asked = { run: live.now.id, askedAt: question.askedAt, turn: question.to.turn };
        if (Object.hasOwn(found, id)) await answer(live.now.workflow, asked, found[id]);
      }
      await wait(TEND_MS);
    }
    isTending = false;
  };
  const tendOne = async (live: Live): Promise<void> => {
    const { question, workflow } = live.now;
    if (live.reached === "sent" || !question?.to) return;
    const reached = await asker!.ask(questionOf(live.now.id, question), workflow, question.text, question.to);
    // Meanwhile it may have been put to another one.
    if (live.now.question !== question || reached === live.reached) return;
    live.reached = reached;
    change(live);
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
    cancel(live.leg);
    giveUp(live, "unreachable");
  };

  /** How long this run may take. */
  const timeOf = (live: Live): number => (tools && callsTools(live.read.text) ? Math.max(timeoutMs, TOOL_TIMEOUT_MS) : timeoutMs);

  const begin = async (live: Live): Promise<void> => {
    const refuse = (code: string, message = "") => {
      if (isOver(live.now)) return;
      // When it was sent and the answer is a refusal, it may still have arrived: then its real end counts.
      if (live.now.state === "stopping") end(live, "stopped", {}, live.isSent);
      else end(live, hasBegun(live) ? "failed" : "refused", problem(code, message), live.isSent);
    };
    const line = runLine(live.leg, live.read.text, timeOf(live), live.seed, live.past.length, { ...(live.now.values ? { vars: varsOf(live.now.values) } : {}), ...(live.from ? { from: live.from } : {}) });
    const before = pastLines(live.leg, live.past);
    if ([line, ...before].some((one) => bytesOf(one) > TEXT_MAX_BYTES)) return refuse("too_long");
    if (live.person) {
      try {
        await live.person;
      } catch {
        return refuse("not_a_person");
      }
      if (isOver(live.now)) return;
    }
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
          if (live.past.length === 0) live.now.startedAt = clock.now();
          void look();
          // How often each piece comes is counted anew with each run.
          for (const one of before) await write(one);
          const both = question() + line;
          await write(bytesOf(both) > TEXT_MAX_BYTES ? line : both);
        } catch (error) {
          // It ended between the two calls. Nothing of the run was taken, so it can begin again.
          if (refusalOf(error).code === "RUNNER_GONE" && live.now.state === "starting") {
            live.isSent = false;
            continue;
          }
          if (live.isSent) cancel(live.leg);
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
      for (const { live } of running) {
        if (!live.isKept || clock.now() - live.renewedAt < RENEW_MS) continue;
        live.renewedAt = clock.now();
        void keeper?.renew(live.now.id).catch(() => undefined);
      }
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
    for (let left = timeOf(live) + END_MS; left > 0; left -= live.isSent ? END_MS : 0) {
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
      cancel(live.leg);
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
    byId.delete(live.leg);
    changed.delete(live);
  };
  const stopLive = (live: Live) => {
    if (live.now.state === "waiting" && !isClosed) return end(live, "stopped");
    if (isOver(live.now) || live.now.state === "stopping") return;
    // Nothing was sent yet, and nothing will be.
    if (!live.isSent) return end(live, "stopped");
    // Whatever the program says to it: when RightPlace is closed now, it must not go on later.
    if (!isClosed) letGo(live);
    live.now.state = "stopping";
    if (live.now.tool && !live.now.tool.asks) live.log.add("warning", mayStillFinish(live.now.tool.words));
    change(live);
    cancel(live.leg);
    void wait(END_MS).then(() => insist(live));
  };

  const freshOf = (now: Live["now"], read: Live["read"], log: Log, seed: string, past: PastCall[]): Live => {
    const live: Live = { now, read, log, seed, past, isTraced: false, person: null, from: null, leg: now.id, open: null, isKept: false, isStale: false, saving: null, askedAt: 0, reached: "asking", program: null, isSent: false, isGuessed: false, isUnknown: false, isLate: false, chosen: [], renewedAt: clock.now(), shown: { ...now, lines: [], hidden: 0 } };
    live.shown = pictureOf(live);
    return live;
  };
  const go = (live: Live) => {
    byWorkflow.set(live.now.workflow, live);
    byId.set(live.leg, live);
    change(live);
    void begin(live);
  };
  /** The next leg of a run that waited. It is a thing of its own, so that nothing that still watches the last one takes it for that. */
  const goOn = (live: Live, answer: unknown) => {
    drop(live);
    const next = freshOf({ ...live.now, state: "starting", question: null, endedAt: null }, live.read, live.log, live.seed, [...live.past, { ...live.open!, ok: answer }]);
    next.leg = `${page}-${++count}`;
    next.isKept = live.isKept;
    next.isStale = live.isStale;
    next.isTraced = live.isTraced;
    next.askedAt = live.askedAt;
    // What is asked later says the name of what was chosen here, and not its id.
    const title = live.now.question?.choose && typeof answer === "string" ? tools?.nameOf?.(answer) : null;
    next.chosen = [...live.chosen, ...(title ? [{ name: "", kind: "resource" as const, value: answer as string, title }] : [])];
    go(next);
  };
  const forgetLive = (workflow: string, live: Live) => {
    byWorkflow.delete(workflow);
    drop(live);
    lookWho();
    for (const listener of [...listeners]) listener();
  };
  const liveOf = ({ id, workflow, script, leftOut, seed, past, open, question, startedAt, lines, hidden, values, by, at, chosen }: Waiting): Live => {
    const now: Live["now"] = { id, workflow, state: "waiting", script, leftOut, startedAt, endedAt: null, result: null, problem: null, question, at: at ?? null, ...(values ? { values, by } : {}) };
    return { ...freshOf(now, { text: script }, createLog({ lines, hidden }), seed, past), open, isKept: true, askedAt: question.askedAt, isTraced: at !== undefined, chosen: chosen ?? [] };
  };

  const answer = async (workflow: string, asked: Asked, given: unknown): Promise<boolean> => {
      const live = byWorkflow.get(workflow);
      const isIt = () => !isClosed && live !== undefined && byWorkflow.get(workflow) === live && live.now.state === "waiting" && live.now.id === asked.run && live.now.question?.askedAt === asked.askedAt && live.now.question.to?.turn === asked.turn;
      if (!live || !isIt()) return false;
      // At once: RightPlace says who presses now, and a moment later that can be somebody else.
      if (!live.now.question!.to && confirmPerson) {
        try {
          await confirmPerson();
        } catch {
          if (!isIt()) return false;
          live.log.add("warning", NOT_A_PERSON);
          change(live);
          return false;
        }
        if (!isIt()) return false;
      }
      // Without this it would go on here, and be written as one that waits a moment later.
      await live.saving;
      if (!isIt()) return false;
      if (live.isKept) {
        let isOurs: boolean;
        try {
          isOurs = await keeper!.take(live.now.id, asked, given);
        } catch {
          live.log.add("warning", NOT_ANSWERED);
          change(live);
          return false;
        }
        // Stopped meanwhile, or pressed twice.
        if (!isIt()) return false;
        if (!isOurs) {
          // Answered in another window; or put to another agent there, and then it still waits.
          if (!live.now.question!.to) forgetLive(workflow, live);
          return false;
        }
      }
      if (live.now.question!.to) takeBack(live.now.id, live.now.question!);
      goOn(live, given);
      return true;
  };

  return {
    waiting: () => waitingNow,
    answer,
    async askOther(workflow, asked, agent) {
      const live = byWorkflow.get(workflow);
      const isIt = () => !isClosed && live !== undefined && byWorkflow.get(workflow) === live && live.now.state === "waiting" && live.now.id === asked.run && live.now.question?.askedAt === asked.askedAt && live.now.question.to?.turn === asked.turn;
      if (!live || !isIt()) return;
      await live.saving;
      if (!isIt()) return;
      const question = live.now.question!;
      const next: Question = { ...question, to: { ...question.to!, agent, turn: (question.to!.turn ?? 0) + 1 } };
      // First where all windows see it: of two that do this at once, one counts.
      if (live.isKept) {
        try {
          if (!(await keeper!.change({ ...recordOf(live), question: next }))) return;
        } catch {
          live.log.add("warning", NOT_ASKED_OTHER);
          return change(live);
        }
      }
      if (!isIt()) return;
      takeBack(live.now.id, question);
      live.now.question = next;
      live.reached = "asking";
      change(live);
      void tend();
    },
    async recall(judge = async () => "here") {
      if (!keeper || isClosed) return;
      for (const live of byWorkflow.values()) if (live.isStale && live.now.state === "waiting") void live.saving?.then(() => (live.isStale && live.now.state === "waiting" ? dropStale(live) : undefined));
      // Those that waited then already. One that asks meanwhile is not in what is read now.
      const before = new Set([...byWorkflow.values()].filter((live) => live.isKept && live.now.state === "waiting"));
      const kept = await keeper.load();
      if (isClosed) return;
      // One that came to its end, or whose workflow was deleted while no page was open.
      const verdicts = new Map<string, Verdict>();
      for (const workflow of new Set([...kept.open, ...kept.left.map((one) => one.record)].map((one) => one.workflow))) verdicts.set(workflow, await judge(workflow));
      if (isClosed) return;
      const isDead = ({ id, workflow }: Waiting) => ended.has(id) || verdicts.get(workflow) === "gone";
      const isOurs = (one: Waiting) => !isDead(one) && verdicts.get(one.workflow) === "here";
      const dead = [...kept.open, ...kept.left.map((one) => one.record)].filter(isDead);
      for (const one of dead) {
        void keeper.drop(one.id, undefined, one.question.askedAt).catch(() => undefined);
        if (one.question.to) takeBack(one.id, one.question);
      }
      const open = kept.open.filter(isOurs);
      const left = kept.left.filter((one) => isOurs(one.record));
      keeper.ring(open);
      const known = new Set(kept.open.filter((one) => !isDead(one)).map((one) => one.id));
      for (const [workflow, live] of [...byWorkflow]) if (before.has(live) && live.isKept && live.now.state === "waiting" && !known.has(live.now.id)) forgetLive(workflow, live);
      const isFree = (workflow: string) => {
        const live = byWorkflow.get(workflow);
        return !live || (isOver(live.now) && live.now.state !== "waiting");
      };
      for (const one of open) {
        const here = byWorkflow.get(one.workflow);
        // Another window put the question to another agent.
        const { question } = here?.now ?? {};
        if (here && here.now.id === one.id && question?.to && one.question.to && question.askedAt === one.question.askedAt && (question.to.turn ?? 0) < (one.question.to.turn ?? 0)) {
          here.now.question = one.question;
          here.reached = "asking";
          change(here);
        }
        // It was answered in another window and has asked once more since: here is still the question before.
        const isBehind = here !== undefined && here.isKept && here.now.id === one.id && here.now.state === "waiting" && here.now.question!.askedAt < one.question.askedAt;
        if (!isBehind && !isFree(one.workflow)) continue;
        const live = liveOf(one);
        const last = byWorkflow.get(one.workflow);
        if (last) drop(last);
        byWorkflow.set(one.workflow, live);
        change(live);
      }
      // Answered, and then RightPlace was closed before it came to its end.
      for (const { record, answer: given, claim } of left) if (isFree(record.workflow) && (await claim()) && isFree(record.workflow) && !isClosed) goOn(liveOf(record), given);
      void tend();
    },
    get: (workflow) => byWorkflow.get(workflow)?.shown ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    hasLast(workflow) {
      const live = byWorkflow.get(workflow);
      return live !== undefined && isOver(live.now) && live.now.state !== "waiting" && live.isTraced && live.past.every((call) => call.key);
    },
    start(workflow, script, leftOut = NOTHING_LEFT_OUT, { from, values: given, by } = {}) {
      const before = byWorkflow.get(workflow);
      if (isClosed || (before && (!isOver(before.now) || before.now.state === "waiting"))) return false;
      const place = from === undefined || !script.parts ? null : placeOf(script as Script, from);
      if (from !== undefined && (!place || !this.hasLast(workflow))) return false;
      if (before) drop(before);
      const values = given ?? (place ? before!.now.values : undefined);
      const now: Live["now"] = { id: `${page}-${++count}`, workflow, state: "starting", script: script.text, leftOut, startedAt: clock.now(), endedAt: null, result: null, problem: null, question: null, at: null, from: from ?? null, ...(values ? { values, by } : {}) };
      const next = freshOf(now, script, createLog(), place ? before!.seed : randomHex(), place ? before!.past : []);
      next.from = place;
      // The steps may be others since the person approved. Whether a person begins it is asked at once, as for an answer.
      if (place && confirmPerson && next.past.some((call) => call.isPersons)) {
        next.person = confirmPerson();
        next.person.catch(() => undefined);
      }
      // When it does not come to its step it still has the calls of the run before, so it can be tried again.
      next.isTraced = place !== null;
      go(next);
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
        if (live.isSent) cancel(live.leg);
        live.now.state = "stopped";
      }
      letGo(live);
      forgetLive(workflow, live);
    },
    close() {
      if (isClosed) return;
      isClosed = true;
      for (const live of [...byId.values()]) {
        stopLive(live);
        // Nobody hears its end here any more. One that is kept goes on elsewhere.
        if (live.now.state !== "stopping" || live.isKept) continue;
        if (live.isStale) void dropStale(live);
        end(live, "stopped");
      }
      void listening?.then((unlisten) => unlisten(), () => undefined);
      listeners.clear();
    },
  };
}

const randomHex = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** So much of the log is kept with a run that waits. */
const KEPT_LINES = 500;
const KEPT_TEXT = 100_000;
const recordOf = ({ now, seed, past, open, log, chosen }: Live): Waiting => {
  const all = log.lines();
  let from = all.length;
  for (let length = 0; from > 0 && all.length - from < KEPT_LINES && (length += all[from - 1].text.length) <= KEPT_TEXT; ) from--;
  const { id, workflow, script, leftOut, startedAt, values, by, at } = now;
  return { ...(values ? { values, by } : {}), ...(at ? { at } : {}), ...(chosen.length > 0 ? { chosen } : {}), id, workflow, script, leftOut, startedAt, seed, past, open: open!, question: now.question!, lines: all.slice(from), hidden: log.hidden() + from };
};

const pictureOf = ({ now, log, reached }: Live): Run => ({ ...now, ...(now.question?.to ? { reached } : {}), lines: log.lines(), hidden: log.hidden() });
