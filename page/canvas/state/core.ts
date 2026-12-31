/**
 * The one place that holds the state of the editor and changes it.
 *
 * Three things go through here and nowhere else: a new script that the editor wrote (`write`), a script
 * that comes from the page (`receive`), and the way back (`undo`, `redo`). Whatever holds on to a step
 * is carried over to the new script in `carry`, so nothing can end up on another step.
 *
 * Where a script comes from is best said by the page: `own` is one that the editor wrote and that comes back,
 * `elsewhere` one that somebody else wrote. A page that does not know says `page`. Then the editor compares
 * it with what it wrote itself, and can only guess when somebody else goes back to one of those texts.
 */
import { withFunctions } from "../model/catalog.ts";
import type { Catalog } from "../model/catalog.ts";
import { follow, placeBefore, thingsOf } from "../model/identity.ts";
import { listsOf, readScript } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Edit, Place, Script } from "../model/types.ts";
import { added, back, EMPTY, forgotten, memoOf, on, recall, waitingAfter } from "./history.ts";
import type { Entry, History, Moment } from "./history.ts";
import { changedIn } from "./changed.ts";
import { heldBetween, inOrder } from "./drafts.ts";
import { joined, looked, resumed, settled, touched } from "./outside.ts";
import { aroundIt, exists, hold } from "./places.ts";
import { sumOf } from "./sum.ts";
import type { Begun, EditorState, Notice, Typing, Unfinished, Unsaved, ValueAt } from "./types.ts";
import { heldAt, isSame, shown, statementOf } from "./values.ts";
import type { Desk } from "./values.ts";
import { carried, goneWords, isCertain, isGone, lostWords, nameOf, stoodOf, told } from "./waiting.ts";
import type { Carried, Moves } from "./waiting.ts";

export interface CoreOptions {
  script: string;
  /** Gets every script the editor writes. The page hands it back through `receive`, at once or later. */
  onChange(text: string): void;
  catalog: Catalog;
  /** The name of the workflow. */
  title?: string;
  /** The part to begin with: its id, or the name of a function or an event. */
  part?: string;
  /** Whether the panel was open the last time. Left out, it opens with the first chosen step. */
  panel?: boolean;
  list?: boolean;
  /** The time in milliseconds; only the tests give another one. */
  now?: () => number;
}

/**
 * Where a script comes from. `own`: the editor wrote it, and it comes back. `elsewhere`: somebody else wrote it.
 * `tab`: that was this app in another tab or window. `page`: the page does not know. `code`: the person changed
 * it in the code view.
 */
export type From = "page" | "own" | "elsewhere" | "tab" | "code";

export interface Writing {
  /** What else belongs to the same thing, worked out on the new script. `made` are the ids of the new steps. */
  also?(after: Script, made: string[]): Partial<EditorState>;
  /** Unfinished steps in a block that is deleted go with it. */
  drops?: boolean;
  label?: string;
  /** The value that is written. What waited there to be saved is settled with it. */
  at?: ValueAt;
  /** It belongs to what was done just before: one "Undo" takes back both. */
  joined?: boolean;
  /** Which values get another place. Left out, it is told by what stands beside them. */
  moves?: Moves;
  /** The steps that are moved. What stood beside them stays where it is. */
  went?: readonly string[];
  /** One value that was typed or chosen: when nothing else comes of it, there is nothing to say below. */
  seen?: boolean;
}

/** A place that is needed only later. Until then it goes along with the steps around it. */
export interface Pin { free(): Place }

export interface Core {
  state(): EditorState;
  subscribe(listener: () => void): () => void;
  /** Runs one thing a person does. The page hears of it once, when all of it is done. */
  act<T>(run: () => T): T;
  set(change: Partial<EditorState>): void;
  ctx(): Ctx;
  desk(): Desk;
  /** What the footer says. */
  say(text: string, more?: Partial<Notice>): void;
  /** Says so, and gives true, while the script can not be read. */
  isLocked(): boolean;
  /** The last script that could be read. While the one that is there can not, everything holds on to the steps of this one. */
  readable(): Script | null;
  /**
   * Writes an edit of the model. When it was refused the footer says why, nothing else changes, and it gives
   * false. As a function the edit is only worked out when the script can be read: in half a block it could not be.
   */
  write(edit: Edit | ((script: Script) => Edit), how?: Writing): boolean;
  /** Something that can be undone, though the script stays as it is. `at`: the value that is settled with it. */
  note(label: string, change: Partial<EditorState>, how?: { quiet?: boolean; at?: ValueAt }): void;
  /** What was not saved there is answered: it stands in the script already. Undo does not bring it back. */
  forget(at: ValueAt): void;
  pin(place: Place): Pin;
  /** Takes in what was kept the last time. */
  adopt(kept: Pick<EditorState, "folds" | "unfinished" | "unsaved" | "begun">): void;
  /** `over`: the script on which somebody else made this one, when that is not the one that is there. */
  receive(text: string, from?: From, label?: string, over?: string | null): void;
  /** What one can go back to while the script can not be read. */
  lastGood(): LastGood | null;
  /** `sure`: a change that was made elsewhere is taken back without asking first. */
  undo(sure?: boolean): boolean;
  redo(): boolean;
  /** The last thing that was done. */
  lastDone(): Entry | null;
  /** As if this had never been done, nor what was only typed since. False when something else was done after it. */
  takeBack(done: Entry): boolean;
  /** The id a step has now: one that was unfinished got another one when it came into the script. */
  idNow(id: string): string;
  turn(from: string, to: string): void;
  setPanel(open: boolean): void;
  setCatalog(catalog: Catalog): void;
}

/** A script that could be read. `until`: when it stopped being the one that is there. `others`: somebody else has changed the script since, and that would go, too. */
export interface LastGood { text: string; until: number; others: boolean }

/** What the footer says to somebody who wants to change something meanwhile. */
export const IS_RUNNING = "The workflow is running. Stop it to change it";

/** So long after another one took its place a script may still come back from the disk. */
const LATE = 10_000;

const isEqual = (a: unknown, b: unknown): boolean => Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((one, index) => Object.is(one, b[index])));

export function createCore(options: CoreOptions): Core {
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  const turned = new Map<string, string>();
  let base = options.catalog;
  let isPanelSet = options.panel !== undefined;
  let history: History = EMPTY;
  /** The last script that could be read, while the one that is there can not. What holds on to steps waits on it. */
  let good: { script: Script; part: string; /** When it stopped being the one that is there. */ until: number } | null = null;
  /** What `undo` asked about a change made elsewhere. A second press while this is still said means yes. */
  let asked: Notice | null = null;

  const first = readScript(options.script);
  const begin = first.parts.find((part) => part.id === options.part) ?? first.parts.find((part) => part.kind !== "main" && part.name === options.part) ?? first.parts[0];
  let state: EditorState = {
    script: first, part: begin.id, chosen: [], cursor: null, boxed: null, back: null, folds: new Set(), typing: null, unsaved: [], unfinished: [], adding: null, begun: [], finding: null, notice: null, elsewhere: null,
    undo: null, redo: null, panel: options.panel ?? false, list: options.list ?? false, running: false,
  };

  /* ------------------------------------------------- telling the page */

  let depth = 0;
  let shownState = state;
  /** The script the page has. */
  let handed = first.text;
  /**
   * Every script the page has had, told by its sum: which one it was, and since when it is an old one. Those
   * the editor wrote are counted from 1; one that came from the page has 0. None of them is ever forgotten.
   */
  const known = new Map<string, { order: number; at: number }>();
  let order = 0;
  /** The latest own one that came back. What was written before that has been read by the page, too. */
  let answered = 0;
  const keyOf = (text: string): string => `${text.length} ${sumOf(text)}`;

  const hand = (text: string): void => {
    const before = handed;
    const old = known.get(keyOf(before));
    known.set(keyOf(before), { order: old?.order ?? 0, at: now() });
    known.set(keyOf(text), { order: ++order, at: now() });
    handed = text;
    try {
      options.onChange(text);
    } catch (error) {
      // The page did not take it. It gets it again with the next thing that happens.
      if (handed === text) handed = before;
      throw error;
    }
  };

  const flush = (): void => {
    const { text } = state.script;
    if (state === shownState && text === handed) return;
    const isNew = state !== shownState;
    shownState = state;
    // One that fails keeps nobody else from hearing of it.
    const failed: unknown[] = [];
    const tell = (run: () => void): void => {
      try {
        run();
      } catch (error) {
        failed.push(error);
      }
    };
    if (text !== handed) tell(() => hand(text));
    if (isNew) for (const listener of [...listeners]) tell(listener);
    if (failed.length > 0) throw failed[0];
  };
  const act = <T>(run: () => T): T => {
    depth++;
    try {
      return run();
    } finally {
      depth--;
      if (depth === 0) flush();
    }
  };

  /** Whether a script from the page is one it has had before, that only comes late. */
  const isOwn = (text: string, from: From): boolean => {
    const one = known.get(keyOf(text));
    if (!one || from === "elsewhere" || from === "tab") return false;
    const isLate = now() - one.at < LATE;
    // A page that answers at all still owes the answer to this one. One that never does is not waited for.
    const isOwed = one.order > answered && answered > 0;
    if (from !== "own" && !isLate && !isOwed) return false;
    answered = Math.max(answered, one.order);
    return true;
  };

  /* -------------------------------------------------------- the state */

  const set = (change: Partial<EditorState>): void => {
    const next = { ...state, ...change };
    if (change.chosen && !isEqual(change.chosen, state.chosen)) {
      if (!("cursor" in change)) next.cursor = state.cursor !== null && next.chosen.includes(state.cursor) ? state.cursor : (next.chosen.at(-1) ?? null);
      if (next.chosen.length > 0 && !isPanelSet) next.panel = true;
      // What is chosen has to be in sight.
      const hiding = next.folds.size === 0 ? [] : next.chosen.flatMap((id) => aroundIt(next.script, next.unfinished, id)).filter((id) => next.folds.has(id));
      if (hiding.length > 0) next.folds = new Set([...next.folds].filter((id) => !hiding.includes(id)));
      // One had this step alone before oneself, and goes on: it was looked at.
      if (state.chosen.length === 1 && !next.chosen.includes(state.chosen[0])) next.elsewhere = looked(next.elsewhere, state.chosen[0]);
    }
    for (const key of ["chosen", "unfinished", "unsaved"] as const) if (isEqual(next[key], state[key])) (next as Record<string, unknown>)[key] = state[key];
    if ((Object.keys(next) as (keyof EditorState)[]).some((key) => !Object.is(next[key], state[key]))) state = next;
  };

  let ctx: Ctx | null = null;
  let catalog: { said: string; base: Catalog; made: Catalog } | null = null;
  /** The catalog with the functions of the script. It stays the same one while they do. */
  const catalogNow = (): Catalog => {
    const own = state.script.parts.filter((part) => part.kind === "def").map((part) => ({ name: part.name, params: part.params.map((param) => param.name), ...(part.note ? { help: part.note.text } : {}) }));
    const said = JSON.stringify(own);
    if (catalog?.said !== said || catalog.base !== base) catalog = { said, base, made: withFunctions(base, own) };
    return catalog.made;
  };
  const ctxNow = (): Ctx => {
    if (ctx?.script !== state.script) ctx = { script: state.script, catalog: catalogNow(), ...(options.title === undefined ? {} : { title: options.title }) };
    return ctx;
  };
  const deskOf = (script: Script, unfinished: readonly Unfinished[]): Desk => ({ ctx: script === state.script ? ctxNow() : { ...ctxNow(), script }, unfinished });
  const desk = (): Desk => deskOf(state.script, state.unfinished);

  const say = (text: string, more: Partial<Notice> = {}): void => set({ notice: { text, undo: false, ...more } });
  const momentOf = (): Moment => ({
    memo: memoOf(state.script), part: state.part, chosen: state.chosen, unfinished: state.unfinished, unsaved: state.unsaved, elsewhere: state.elsewhere,
    ...(good ? { waits: { memo: memoOf(good.script), part: good.part, at: good.until } } : {}),
  });
  const labels = (): Partial<EditorState> => ({ undo: history.past.at(-1)?.label ?? null, redo: history.future[0]?.label ?? null });
  const record = (label: string, by: Entry["by"], before: Moment, isAlone = false): void => {
    history = added(history, { label, by, before, after: momentOf(), ...(isAlone ? { isAlone } : {}) });
    // "Undo" beside the words about an older thing would now mean this one.
    set({ ...labels(), notice: null, ...(by === "elsewhere" ? {} : { elsewhere: settled(state.elsewhere, readable()) }) });
  };

  /* -------------------------------------------- holding on to the steps */

  /** Whether somebody else wrote into the step what waits here to be written. Then there is nothing to choose between. */
  const isWritten = (there: Desk, { one, is }: Pick<Carried<Typing | Unsaved>, "one" | "is">): boolean => {
    const held = is === "changed" && isCertain(one) ? heldAt(there, one.at) : null;
    return held !== null && one.text !== "" && shown(held) === one.text;
  };

  /** The value that is being typed, for a new script. What is typed stays; whether it may be written is another matter. */
  const typingFor = (typing: Typing | null, was: Desk | null, there: Desk, moves?: Moves): Typing | null => {
    if (!typing) return null;
    const { one, is } = carried(typing, was, there, moves);
    if (!typing.fresh && isWritten(there, { one, is })) return { ...one, statement: statementOf(there, one.at)!, was: heldAt(there, one.at)!.text, stood: stoodOf(there, one.at), outside: null };
    if (!typing.fresh) return { ...one, outside: is === "right" ? null : is === "gone" ? "gone" : "changed" };
    const [held, statement] = is === "gone" ? [null, null] : [heldAt(there, one.at), statementOf(there, one.at)];
    return held && statement !== null ? { ...one, statement, was: held.text, text: shown(held), stood: stoodOf(there, one.at) } : null;
  };

  const draftFor = (before: Script, after: Script, went?: readonly string[]) => (one: Unfinished): Unfinished => {
    const around = one.around.length === 0 ? one.around : heldBetween(before, after, one.around);
    const place = (around.length > 0 && placeBefore(after, around[0])) || hold(before, one.place, after, went);
    return isEqual(around, one.around) && place.list === one.place.list && place.at === one.place.at ? one : { ...one, place, around };
  };

  const pins = new Set<{ place: Place }>();
  /** The places that wait for something: an answer of the clipboard, or that one goes on writing. */
  const carryPlaces = (before: Script, after: Script, went?: readonly string[]): void => {
    for (const pin of pins) pin.place = hold(before, pin.place, after, went);
    set({
      ...(state.adding ? { adding: { ...state.adding, place: hold(before, state.adding.place, after, went) } } : {}),
      ...(state.begun.length > 0 ? { begun: state.begun.map((one): Begun => ({ ...one, place: hold(before, one.place, after, went) })) } : {}),
    });
  };

  /**
   * Everything that holds on to a step, carried from one script to the next. The state has the new script
   * already; `was` is what there was before. A text that loses its step goes with it when the person did that
   * here. When somebody else did, it stays, and `gone` tells of it.
   */
  const carry = (was: Desk, isHere: boolean, drops = false, moves?: Moves, went?: readonly string[]): Unsaved[] => {
    const { script: before } = was.ctx;
    const after = state.script;
    const lists = listsOf(after);
    const kept = drops ? state.unfinished.filter((one) => lists.has(one.place.list)) : state.unfinished;
    set({ unfinished: inOrder(inOrder(kept).map(draftFor(before, after, went))), ...(after.parts.some((part) => part.id === state.part) ? {} : { part: after.parts[0].id }) });
    carryPlaces(before, after, went);
    const there = desk();
    const gone: Unsaved[] = [];
    const unsaved = state.unsaved.flatMap((one): Unsaved[] => {
      const next = carried(one, isHere ? was : null, there, moves);
      const isNew = next.is === "gone" && !isGone(was, one);
      if (isNew) gone.push(one);
      // Somebody else wrote the very same there: nothing is left to save.
      if (!isHere && isWritten(there, next)) return [];
      return isNew && isHere ? [] : [told(next)];
    });
    set({ chosen: state.chosen.filter((id) => exists(after, state.unfinished, id)), unsaved, typing: typingFor(state.typing, isHere ? was : null, there, moves) });
    return gone;
  };

  /** What was typed for an unfinished step goes with that step. */
  const dropWithDrafts = (before: Moment): void => {
    const isDropped = (id: string) => before.unfinished.some((one) => one.id === id) && !state.unfinished.some((one) => one.id === id);
    set({ unsaved: state.unsaved.filter((one) => !isDropped(one.at.step)) });
  };
  /** What to say about texts that went away with something else. */
  const lostSince = (before: Moment, at?: ValueAt): string => {
    const lost = before.unsaved.filter((one) => !(at && isSame(one.at, at)) && !state.unsaved.some((other) => nameOf(other) === nameOf(one)));
    return lost.length === 0 ? "" : `. ${lostWords(lost.map((one) => one.text))}`;
  };

  const isRunning = (): boolean => {
    if (state.running) say(IS_RUNNING);
    return state.running;
  };
  const lockOf = (script: Script): string | null => script.problems.find((problem) => problem.locks)?.text ?? null;
  const readable = (): Script | null => good?.script ?? (lockOf(state.script) === null ? state.script : null);
  const isLocked = (): boolean => {
    if (isRunning()) return true;
    const lock = lockOf(state.script);
    if (lock !== null) say(`This has to be repaired in the code first: ${lock}`);
    return lock !== null;
  };

  const write: Core["write"] = (what, { also, drops, label, at, moves, went, joined, seen = false } = {}) => {
    if (isLocked()) return false;
    const edit = typeof what === "function" ? what(state.script) : what;
    if (!edit.ok) {
      say(edit.why);
      return false;
    }
    const before = momentOf();
    const was = desk();
    const old = state.script;
    if (at) set({ unsaved: state.unsaved.filter((one) => !isSame(one.at, at)) });
    if (edit.text !== old.text) set({ script: follow(old, readScript(edit.text), edit) });
    // Two values that say the same can change places, too: only what waits there to be saved shows it.
    if (edit.text !== old.text || moves) carry(was, true, drops, moves, went);
    const things = thingsOf(state.script);
    const made = edit.made.flatMap((from) => things.find((thing) => thing.lines.from === from)?.id ?? []);
    set(also?.(state.script, made) ?? {});
    set({ unfinished: inOrder(state.unfinished) });
    dropWithDrafts(before);
    if (state.script === old && state.unfinished === before.unfinished && isEqual(state.unsaved, before.unsaved)) return true;
    const said = label ?? edit.label;
    const last = joined ? history.past.at(-1) : undefined;
    if (last) history = { past: history.past.slice(0, -1), future: [] };
    record(said, "canvas", last?.before ?? before);
    const lost = lostSince(before, at);
    const { left, hint } = edit;
    if (!left) say(`${said}${hint ? `. ${hint}` : ""}${lost}`, { undo: true, ...(seen && !hint && lost === "" ? { seen } : {}) });
    else say(`${said}. ${left.steps.length === 1 ? "One step still reads" : `${left.steps.length} steps still read`} ${left.name}${lost}`, { undo: true, left: { ...left, to: null } });
    return true;
  };

  const note: Core["note"] = (label, change, { quiet = false, at } = {}) => {
    const before = momentOf();
    set(change);
    if (at) set({ unsaved: state.unsaved.filter((one) => !isSame(one.at, at)) });
    dropWithDrafts(before);
    if (state.unfinished === before.unfinished && isEqual(state.unsaved, before.unsaved)) return;
    record(label, "canvas", before);
    if (!quiet) say(`${label}${lostSince(before, at)}`, { undo: true });
  };

  const forget = (at: ValueAt): void => {
    const names = state.unsaved.filter((one) => isSame(one.at, at)).map(nameOf);
    if (names.length === 0) return;
    const isIt = (one: Unsaved) => names.includes(nameOf(one));
    set({ unsaved: state.unsaved.filter((one) => !isIt(one)) });
    history = forgotten(history, isIt);
    set(labels());
  };

  /* ------------------------------------------------ from the page */

  const receive = (text: string, from: From = "page", label?: string, over: string | null = null): void => {
    if (text === state.script.text) {
      if (from === "code") return;
      answered = Math.max(answered, known.get(keyOf(text))?.order ?? 0);
      handed = text;
      return;
    }
    if (from !== "code" && isOwn(text, from)) return;
    act(() => {
      const before = momentOf();
      const old = good ?? { script: state.script, part: state.part, until: now() };
      const { elsewhere } = state;
      const was = deskOf(old.script, state.unfinished);
      // What the person had changed since is not the work of whoever wrote this one: it is compared with the script it was made on.
      const made = over === null ? null : readScript(over);
      const ground = made && lockOf(made) === null ? follow(old.script, made) : old.script;
      const ctxBefore = deskOf(ground, state.unfinished).ctx;
      const read = follow(ground, readScript(text));
      let gone: Unsaved[] = [];
      if (lockOf(read) !== null) {
        // Half of a block is typed in the code, or somebody left it broken. Nothing lets go of its step meanwhile.
        good = lockOf(old.script) === null ? old : null;
        set({ script: read, part: read.parts.some((part) => part.id === state.part) ? state.part : read.parts[0].id });
      } else {
        const waited = good !== null;
        good = null;
        set({ script: read, ...(waited && read.parts.some((part) => part.id === old.part) ? { part: old.part } : {}) });
        gone = carry(was, false);
      }
      if (from !== "code") {
        const who = from === "tab" ? "tab" : "agent";
        // From a script that cannot be read nobody can tell which steps are others.
        const isKnown = lockOf(old.script) === null && good === null;
        set({ elsewhere: isKnown ? joined(elsewhere, ctxBefore, ctxNow(), who, now()) : touched(elsewhere, who, now()) });
      }
      record(label ?? (from === "code" ? "Change in the code" : "Change made elsewhere"), from === "code" ? "code" : "elsewhere", before, label !== undefined);
      if (gone.length > 0) say(goneWords(gone.map(({ text: typed, at }) => ({ text: typed, isStep: !exists(state.script, state.unfinished, at.step) }))));
      if (from !== "code") handed = text;
    });
  };

  /* ---------------------------------------------------- back and on */

  /** To one end of an entry of the history: `from` is the end one stands at. */
  const goTo = (from: Moment, to: Moment): void => {
    const left = good ?? (lockOf(state.script) === null ? { script: state.script, part: state.part, until: now() } : null);
    const isHere = memoOf(state.script) === to.memo || (state.script.text === to.memo.text && isEqual(memoOf(state.script).ids, to.memo.ids));
    if (!isHere) set({ script: recall(to.memo) });
    // Back to where half a block was typed in the code: all that holds on to steps waits there, as it did then.
    good = lockOf(state.script) === null ? null : to.waits ? { script: recall(to.waits.memo), part: to.waits.part, until: to.waits.at } : left;
    const script = good?.script ?? state.script;
    const isMoved = left !== null && left.script !== script;
    const unfinished = waitingAfter(from.unfinished, to.unfinished, state.unfinished, (one) => one.id, isMoved ? draftFor(left.script, script) : (one) => one);
    if (isMoved) carryPlaces(left.script, script);
    const there = deskOf(script, unfinished);
    const unsaved = waitingAfter(from.unsaved, to.unsaved, state.unsaved, nameOf, (one) => told(carried(one, null, there)));
    set({ part: state.script.parts.some((part) => part.id === to.part) ? to.part : state.script.parts[0].id, unfinished: inOrder(unfinished), unsaved });
    // While it could not be read some of what was chosen may not have been there.
    set({ chosen: to.chosen.filter((id) => exists(script, state.unfinished, id)), ...(good ? {} : { typing: typingFor(state.typing, null, desk()) }) });
  };

  /** To one end of an entry, and says what has changed by it. */
  const goBack = (from: Moment, to: Moment, elsewhere: () => EditorState["elsewhere"]): void => {
    const before = { script: state.script, unfinished: state.unfinished };
    goTo(from, to);
    set({ ...labels(), elsewhere: elsewhere(), back: changedIn(before, state, [...from.chosen, ...to.chosen]) });
  };

  const undo = (sure = false): boolean => {
    if (isRunning()) return false;
    const step = back(history);
    if (!step) return false;
    const { entry } = step;
    if (entry.by === "elsewhere" && !sure && (asked === null || state.notice !== asked)) {
      // The footer has room for 48 letters.
      say("The last change is not yours. Undo it, too?", { undo: true });
      asked = state.notice;
      return false;
    }
    history = step.history;
    const { elsewhere } = state;
    goBack(entry.after, entry.before, () => (entry.by === "elsewhere" ? resumed(entry.before.elsewhere ?? null, elsewhere) : settled(state.elsewhere, readable())));
    say(`Undone: ${entry.label}`);
    return true;
  };

  const redo = (): boolean => {
    if (isRunning()) return false;
    const step = on(history);
    if (!step) return false;
    history = step.history;
    const { by, after } = step.entry;
    goBack(step.entry.before, after, () => (by === "elsewhere" ? (after.elsewhere ?? null) : settled(state.elsewhere, readable())));
    say(`Done again: ${step.entry.label}`, { undo: true });
    return true;
  };

  const takeBack = (done: Entry): boolean => {
    const at = history.past.indexOf(done);
    if (at < 0 || history.past.slice(at + 1).some((entry) => entry.by !== "canvas" || entry.before.memo.text !== entry.after.memo.text)) return false;
    const { after } = history.past.at(-1)!;
    history = { past: history.past.slice(0, at), future: [] };
    goTo(after, done.before);
    set({ ...labels(), notice: null });
    return true;
  };

  const lastGood = (): LastGood | null => {
    if (!good) return null;
    // Where it stopped to be readable: from there on every moment waits on the last good one.
    const at = history.past.findLastIndex(({ before }) => before.waits === undefined);
    const entry = history.past[at] as Entry | undefined;
    // While a line is typed in the code it can be read for a moment again and again, half as it is. One goes back to where it was not begun.
    const text = entry?.by === "code" ? entry.before.memo.text : good.script.text;
    // Several changes by somebody else are one entry. It may have begun with a script that could not be read, been right for a moment, and be broken again: then no entry begins with a good one.
    return { text, until: good.until, others: history.past.slice(Math.max(at, 0)).some(({ by }) => by === "elsewhere") };
  };

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    act, set, ctx: ctxNow, desk, say, isLocked, lastGood, readable, write, note, forget, receive, undo, redo, takeBack, lastDone: () => history.past.at(-1) ?? null,
    pin(place) {
      const pin = { place };
      pins.add(pin);
      return {
        free() {
          pins.delete(pin);
          return pin.place;
        },
      };
    },
    adopt({ folds, unfinished, unsaved, begun }) {
      set({ folds, unfinished: [...state.unfinished, ...unfinished], begun: [...state.begun, ...begun] });
      const there = desk();
      set({ unsaved: [...state.unsaved, ...unsaved.map((one) => told(carried(one, null, there)))] });
    },
    idNow: (id) => {
      let is = id;
      // Undo makes it unfinished again, under its first id.
      while (turned.has(is) && !exists(state.script, state.unfinished, is)) is = turned.get(is)!;
      return is;
    },
    turn: (from, to) => void turned.set(from, to),
    setPanel(open) {
      isPanelSet = true;
      set({ panel: open });
    },
    setCatalog(next) {
      base = next;
      ctx = null;
      set({ script: { ...state.script } });
    },
  };
}
