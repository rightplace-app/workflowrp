/**
 * The one place that holds the state of the editor and changes it.
 *
 * Three things go through here and nowhere else: a new script that the editor wrote (`write`), a script
 * that comes from the page (`receive`), and the way back (`undo`, `redo`). Whatever holds on to a step
 * is carried over to the new script in `carry`, so nothing can end up on another step.
 */
import { withFunctions } from "../model/catalog.ts";
import type { Catalog } from "../model/catalog.ts";
import { follow, thingsOf } from "../model/identity.ts";
import { listsOf, readScript } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Edit, Script } from "../model/types.ts";
import { added, back, EMPTY, memoOf, on, recall } from "./history.ts";
import type { Entry, History, Moment } from "./history.ts";
import { aroundIt, exists, hold } from "./places.ts";
import type { EditorState, Notice, Typing, Unsaved } from "./types.ts";
import { heldAt, shown, statementOf } from "./values.ts";
import type { Desk } from "./values.ts";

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

export interface Writing {
  /** What else belongs to the same thing, worked out on the new script. `made` are the ids of the new steps. */
  also?(after: Script, made: string[]): Partial<EditorState>;
  /** Unfinished steps in a block that is deleted go with it. */
  drops?: boolean;
  label?: string;
}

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
  /** Writes an edit of the model. When it was refused the footer says why, nothing else changes, and it gives false. */
  write(edit: Edit, how?: Writing): boolean;
  /** Something that can be undone, though the script stays as it is. */
  note(label: string, change: Partial<EditorState>, quiet?: boolean): void;
  receive(text: string, from?: "page" | "code"): void;
  undo(): boolean;
  redo(): boolean;
  /** The id a step has now: one that was unfinished got another one when it came into the script. */
  idNow(id: string): string;
  turn(from: string, to: string): void;
  setPanel(open: boolean): void;
  setCatalog(catalog: Catalog): void;
}

/** So long after it was written an own script may still come back from the disk. */
const LATE = 10_000;
const MOST_SENT = 50;

const isEqual = (a: unknown, b: unknown): boolean => Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((one, index) => Object.is(one, b[index])));

export function createCore(options: CoreOptions): Core {
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  const turned = new Map<string, string>();
  let base = options.catalog;
  let isPanelSet = options.panel !== undefined;
  let history: History = EMPTY;
  /** The last script that could be read, while the one that is there can not. What holds on to steps waits on it. */
  let good: { script: Script; part: string } | null = null;
  /** What `undo` asked about a change made elsewhere. A second press while this is still said means yes. */
  let asked: Notice | null = null;

  const first = readScript(options.script);
  const begin = first.parts.find((part) => part.id === options.part) ?? first.parts.find((part) => part.kind !== "main" && part.name === options.part) ?? first.parts[0];
  let state: EditorState = {
    script: first, part: begin.id, chosen: [], cursor: null, folds: new Set(), typing: null, unsaved: [], unfinished: [], adding: null, finding: null, notice: null,
    undo: null, redo: null, panel: options.panel ?? false, list: options.list ?? false,
  };

  /* ------------------------------------------------- telling the page */

  let depth = 0;
  let shownState = state;
  /** The script the page has. */
  let handed = first.text;
  /** What the editor wrote, the latest last. `back`: the page has handed it back, or a later one. */
  let sent: { text: string; at: number; back: boolean }[] = [];

  const flush = (): void => {
    if (state === shownState) return;
    shownState = state;
    const { text } = state.script;
    if (text !== handed) {
      handed = text;
      sent = [...sent.filter((one) => !one.back || now() - one.at < LATE).slice(-(MOST_SENT - 1)), { text, at: now(), back: false }];
      options.onChange(text);
    }
    for (const listener of [...listeners]) listener();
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

  /** Whether a script from the page is one the editor wrote itself, that only comes back late. */
  const isOwn = (text: string): boolean => {
    const index = sent.findLastIndex((one) => one.text === text && (!one.back || now() - one.at < LATE));
    if (index >= 0) sent = sent.map((one, place) => (place <= index ? { ...one, back: true } : one));
    return index >= 0;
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
  const desk = (): Desk => ({ ctx: ctxNow(), unfinished: state.unfinished });

  const say = (text: string, more: Partial<Notice> = {}): void => set({ notice: { text, undo: false, ...more } });
  const momentOf = (): Moment => ({ memo: memoOf(state.script), part: state.part, chosen: state.chosen, unfinished: state.unfinished, unsaved: state.unsaved });
  const labels = (): Partial<EditorState> => ({ undo: history.past.at(-1)?.label ?? null, redo: history.future[0]?.label ?? null });
  const record = (label: string, by: Entry["by"], before: Moment): void => {
    history = added(history, { label, by, before, after: momentOf() });
    set(labels());
  };

  /* -------------------------------------------- holding on to the steps */

  /** The value that is being typed, for a new script. What is typed stays; whether it may be written is another matter. */
  const typingFor = (typing: Typing | null, there: Desk, own: boolean): Typing | null => {
    if (!typing) return null;
    const statement = statementOf(there, typing.at);
    const held = statement === null ? null : heldAt(there, typing.at);
    if (typing.fresh) return statement === null || !held ? null : { ...typing, statement, was: held.text, text: shown(held) };
    if (statement === null || !held) return { ...typing, outside: "gone" };
    if (statement === typing.statement) return { ...typing, outside: null };
    return own && typing.outside === null ? { ...typing, statement } : { ...typing, outside: "changed" };
  };

  /** Everything that holds on to a step, carried from one script to the next. The state has the new script already. */
  const carry = (before: Script, own: boolean, drops = false): void => {
    const after = state.script;
    const lists = listsOf(after);
    const kept = drops ? state.unfinished.filter((one) => lists.has(one.place.list)) : state.unfinished;
    set({
      unfinished: kept.map((one) => {
        const place = hold(before, one.place, after);
        const around = one.around.filter((id) => exists(after, [], id));
        return isEqual(around, one.around) && place.list === one.place.list && place.at === one.place.at ? one : { ...one, place, around };
      }),
      ...(after.parts.some((part) => part.id === state.part) ? {} : { part: after.parts[0].id }),
      ...(state.adding ? { adding: { ...state.adding, place: hold(before, state.adding.place, after) } } : {}),
    });
    const there = desk();
    const unsaved = state.unsaved.flatMap((one): Unsaved[] => {
      const statement = statementOf(there, one.at);
      if (statement === null) return [];
      return [own && statement !== one.statement ? { ...one, statement } : one];
    });
    set({ chosen: state.chosen.filter((id) => exists(after, state.unfinished, id)), unsaved, typing: typingFor(state.typing, there, own) });
  };

  const lockOf = (script: Script): string | null => script.problems.find((problem) => problem.locks)?.text ?? null;
  const isLocked = (): boolean => {
    const lock = lockOf(state.script);
    if (lock !== null) say(`This has to be repaired in the code first: ${lock}`);
    return lock !== null;
  };

  const write = (edit: Edit, { also, drops, label }: Writing = {}): boolean => {
    if (!edit.ok) {
      say(edit.why);
      return false;
    }
    if (isLocked()) return false;
    const before = momentOf();
    const old = state.script;
    if (edit.text !== old.text) {
      set({ script: follow(old, readScript(edit.text), edit) });
      carry(old, true, drops);
    }
    const things = thingsOf(state.script);
    const made = edit.made.flatMap((from) => things.find((thing) => thing.lines.from === from)?.id ?? []);
    set(also?.(state.script, made) ?? {});
    if (state.script === old && state.unfinished === before.unfinished && state.unsaved === before.unsaved) return true;
    const said = label ?? edit.label;
    record(said, "canvas", before);
    const { left } = edit;
    if (!left) say(said, { undo: true });
    else say(`${said}. ${left.steps.length === 1 ? "One step still reads" : `${left.steps.length} steps still read`} ${left.name}`, { undo: true, left: { ...left, to: null } });
    return true;
  };

  const note = (label: string, change: Partial<EditorState>, quiet = false): void => {
    const before = momentOf();
    set(change);
    if (state.unfinished === before.unfinished && state.unsaved === before.unsaved) return;
    record(label, "canvas", before);
    if (!quiet) say(label, { undo: true });
  };

  /* ------------------------------------------------ from the page */

  const receive = (text: string, from: "page" | "code" = "page"): void => {
    if (text === state.script.text) {
      if (from === "page") isOwn(text);
      return;
    }
    if (from === "page" && isOwn(text)) return;
    act(() => {
      const before = momentOf();
      const old = good ?? { script: state.script, part: state.part };
      const read = follow(old.script, readScript(text));
      const lost = state.unsaved;
      if (lockOf(read) !== null) {
        // Half of a block is typed in the code, or somebody left it broken. Nothing lets go of its step meanwhile.
        good = lockOf(old.script) === null ? old : null;
        set({ script: read, adding: null, part: read.parts.some((part) => part.id === state.part) ? state.part : read.parts[0].id });
      } else {
        const waited = good !== null;
        good = null;
        set({ script: read, ...(waited && read.parts.some((part) => part.id === old.part) ? { part: old.part } : {}) });
        carry(old.script, from === "code");
      }
      record(from === "code" ? "Change in the code" : "Change made elsewhere", from === "code" ? "code" : "elsewhere", before);
      // "Undo" beside an older thing would now mean this change.
      set({ notice: null });
      const [gone] = lost.filter((one) => !state.unsaved.some((other) => other.at === one.at));
      if (gone) say(`A step with a value that was not saved is gone. The value was: ${gone.text}`);
      if (from === "page") handed = text;
    });
  };

  /* ---------------------------------------------------- back and on */

  const goTo = (moment: Moment): void => {
    const left = good ?? (lockOf(state.script) === null ? { script: state.script, part: state.part } : null);
    const isHere = memoOf(state.script) === moment.memo || (state.script.text === moment.memo.text && isEqual(memoOf(state.script).ids, moment.memo.ids));
    if (!isHere) set({ script: recall(moment.memo) });
    // Back to where half a block was typed in the code: all that holds on to steps waits there, as it did then.
    good = lockOf(state.script) === null ? null : left;
    set({ part: state.script.parts.some((part) => part.id === moment.part) ? moment.part : state.script.parts[0].id, unfinished: moment.unfinished, unsaved: moment.unsaved, adding: null });
    // While it could not be read some of what was chosen may not have been there.
    set({ chosen: moment.chosen.filter((id) => exists(good?.script ?? state.script, state.unfinished, id)), ...(good ? {} : { typing: typingFor(state.typing, desk(), false) }) });
  };

  const undo = (): boolean => {
    const step = back(history);
    if (!step) return false;
    const { entry } = step;
    if (entry.by === "elsewhere" && (asked === null || state.notice !== asked)) {
      say("The last change was made elsewhere. Undo once more to take it back, too.", { undo: true });
      asked = state.notice;
      return false;
    }
    history = step.history;
    goTo(entry.before);
    set(labels());
    say(`Undone: ${entry.label}`);
    return true;
  };

  const redo = (): boolean => {
    const step = on(history);
    if (!step) return false;
    history = step.history;
    goTo(step.entry.after);
    set(labels());
    say(`Done again: ${step.entry.label}`, { undo: true });
    return true;
  };

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    act, set, ctx: ctxNow, desk, say, isLocked, readable: () => good?.script ?? (lockOf(state.script) === null ? state.script : null), write, note, receive, undo, redo,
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
