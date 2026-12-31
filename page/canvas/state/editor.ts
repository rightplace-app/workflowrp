/**
 * The editor without its picture: what is chosen, folded, typed, not finished, and every action of a
 * person. The canvas, the step list, the panel and the keys all call the same functions here, so an
 * action does the same wherever it is started, and all of it can be tested without a page.
 *
 *     const editor = createEditor({ script, onChange: save, catalog });
 *     editor.subscribe(draw);
 *     editor.choose(id);
 *     editor.startTyping({ step: id, key: "arg:0" });
 *     editor.type("Hello");
 *     editor.leave(); // now it is in the script, and `save` got the new text
 *
 * The page has to give every script it holds back to `receive`, also those it got from here. It says `own`
 * for one it got from here, and `elsewhere` for one that somebody else wrote.
 */
import type { Catalog } from "../model/catalog.ts";
import {
  addPart, addSection, addValue, addWay, mendStep, missingEnd, moveValue, moveWay, purposeOf, removeWay, renameName, renamePart, renameReads, setMark, setParams, setSection, unwrap,
} from "../model/edit.ts";
import type { NewWay } from "../model/edit.ts";
import type { Ctx } from "../model/sentence.ts";
import { findStep } from "../model/read.ts";
import type { Place, Script } from "../model/types.ts";
import { addingActions, newId } from "./adding.ts";
import type { AddingActions } from "./adding.ts";
import { createCore, IS_RUNNING } from "./core.ts";
import type { CoreOptions, From, LastGood } from "./core.ts";
import { chosenIn, keep, unpack } from "./kept.ts";
import type { Kept } from "./kept.ts";
import { looked, markedIn } from "./outside.ts";
import { nextTo, partOf } from "./places.ts";
import type { PutKind } from "./statement.ts";
import { stepActions } from "./steps.ts";
import type { Clipboard, StepActions } from "./steps.ts";
import type { EditorState, Unsaved, ValueAt } from "./types.ts";
import { typingActions } from "./typing.ts";
import type { Then, TypingActions } from "./typing.ts";
import { isSame } from "./values.ts";
import { CHANGED, GONE, movedTo, nameOf, NOT_YET, putBefore, RAN_THEN, takenOut } from "./waiting.ts";
import type { Moves } from "./waiting.ts";

export type { Clipboard, How } from "./steps.ts";
export type { Preview, Then } from "./typing.ts";
export type { AddRow, ValueRow } from "./rows.ts";
export type { Kept } from "./kept.ts";
export type { From } from "./core.ts";

export interface EditorOptions extends CoreOptions {
  clipboard?: Clipboard;
  /** What `kept()` gave the last time. */
  kept?: unknown;
}

export interface CanvasEditor extends
  Pick<TypingActions, "startTyping" | "type" | "moveRow" | "openName" | "leave" | "keepTyped" | "useNew" | "rows" | "addRows" | "preview">,
  Pick<AddingActions, "openAdd" | "typeAdd" | "refuseAdd" | "pick" | "startGap">,
  StepActions {
  /** Stays the same object while nothing changed. */
  get(): EditorState;
  subscribe(listener: () => void): () => void;
  /** The script and the catalog with its functions, as `sentence`, `fieldsOf` and the layout want them. */
  ctx(): Ctx;
  setCatalog(catalog: Catalog): void;
  /**
   * The script the page has now. `own`: it came from `onChange`, and nothing is done with it, however late it
   * is. `elsewhere`: somebody else wrote it, and it counts, also when the editor wrote the same a moment ago.
   * Left out, the editor has to guess which of the two it is. `code`: the person changed it in the code view;
   * it is handed on to `onChange` from here.
   */
  /** `over`: the script on which somebody else made it, when that is not the one that is there. */
  receive(text: string, from?: From, over?: string | null): void;
  undo(): boolean;
  redo(): boolean;
  /** Takes back what somebody else did last. It asks nothing: whoever presses it has read what it is. */
  undoElsewhere(): boolean;
  /** Whether that is still the last thing that was done. */
  canUndoElsewhere(): boolean;
  /** Goes to the next step with a mark, behind the chosen one. False when there is none. */
  chooseChanged(): boolean;
  /** Takes the marks away, as if one had looked at all of them. */
  lookedAtAll(): void;

  /**
   * Takes a row of the list by its number, a text as the script writes it, or without either the marked
   * row, and goes on. False when it could not be written: then the reason stands in `unsaved`.
   */
  take(what?: string | number, then?: Then, seen?: ValueAt | null): boolean;
  /** "Esc": closes the field without writing, or the card for a new step. False when neither was open. */
  cancel(): boolean;
  /** Copies what was typed for a step or a value that is gone. */
  copyTyped(): Promise<boolean>;
  /** Copies a name or other words of a card. */
  copyWords(text: string): Promise<boolean>;

  /** Writes a value that was chosen and not typed; `null` takes it away. For a step in the script or an unfinished one. */
  setValue(id: string, key: string, text: string | null, path?: number[]): boolean;
  addValue(id: string, place: number, text: string): boolean;
  removeValue(id: string, key: string): boolean;
  moveValue(id: string, from: number, to: number): boolean;
  setNote(id: string, text: string | null): boolean;
  setTitle(id: string, text: string | null): boolean;
  setDescription(id: string, text: string | null): boolean;
  setMark(id: string, name: string, args: string | null): boolean;

  /** Puts steps into a block, or with "def" into a new function. */
  wrap(kind: PutKind, ids?: readonly string[]): boolean;
  unwrap(id: string, options?: { way?: number; lose?: boolean }): boolean;
  /** Without its condition an "Otherwise if" opens a field for it first. */
  addWay(id: string, kind: NewWay, text?: string): boolean;
  removeWay(id: string, way: number): boolean;
  moveWay(id: string, from: number, to: number): boolean;
  /** Writes a step the way the language wants it, where `canMend` says that this can be done. */
  mendStep(id: string): boolean;

  /** Another name for a value in all steps of the part that is shown. */
  rename(from: string, to: string): boolean;
  /** What the footer offers after a name was changed in one step only: the steps that read the old one get the new one. */
  renameLeft(): boolean;

  /** Adds the end word that is missing, when it is certain where: see `missingEnd`. The only thing that can be done while the script can not be read. */
  closeBlock(): boolean;
  /** Since when the script can not be read, in milliseconds; `null` when it can, or when it was like this from the start. */
  brokenSince(): number | null;
  /** The version before the script could not be read any more; `null` when there was none. */
  versionBefore(): LastGood | null;
  goBack(): boolean;

  addPart(kind: "def" | "on", name: string, params?: readonly string[]): boolean;
  renamePart(id: string, name: string): boolean;
  setParams(id: string, params: readonly string[]): boolean;
  addSection(place: Place, text: string): boolean;
  setSection(id: string, text: string): boolean;

  setPanel(open: boolean): void;
  /** While it runs nothing can be changed here. */
  setRunning(running: boolean): void;
  setList(open: boolean): void;
  /** Marks every step that makes or reads a name; `null` for none. */
  find(name: string | null): void;
  /** Closes the field or the card for a new step that is open, as choosing something else does. What was typed is not lost. */
  putAside(): void;
  /** Puts words into the footer, for something that could not be done. */
  say(text: string): void;
  /** Takes the words out of the footer. */
  hush(): void;

  /** What has to outlive the page: folds, unfinished steps, values that were not saved, what stands in the card for a new step. Plain JSON. */
  kept(): Kept;
  restore(kept: unknown): void;
  /** Chooses again what was chosen, as far as it is in the part that is shown. */
  chooseKept(kept: unknown): void;
}

export function createEditor(options: EditorOptions): CanvasEditor {
  const core = createCore(options);
  const { act, state } = core;
  // The two know each other: an unfinished step begins with typing, and the last typed value finishes it.
  const adding: AddingActions = addingActions(core, () => typing);
  const typing: TypingActions = typingActions(core, adding);
  const steps = stepActions(core, typing, adding, options.clipboard);

  /** Everything a person does runs as one: the page hears of it once, at its end. */
  const one = <A extends unknown[], R>(run: (...args: A) => R) => (...args: A): R => act(() => run(...args));
  /**
   * An edit of one step. The step may have come into the script only a moment ago, so its id is asked for late.
   * `moves` says which of its values get another place; what waits there to be saved goes along.
   */
  const editStep = <A extends unknown[]>(run: (script: Script, id: string, ...args: A) => ReturnType<typeof addValue>, moves?: (id: string, ...args: A) => Moves) =>
    one((id: string, ...args: A) => {
      typing.depart();
      const step = core.idNow(id);
      return core.write((script) => run(script, step, ...args), moves ? { moves: moves(step, ...args) } : {});
    });

  const put = (id: string, key: string, text: string | null, path?: number[]): boolean => {
    typing.depart();
    return !core.isLocked() && typing.put({ step: core.idNow(id), key, ...(path ? { path } : {}) }, text);
  };

  const write = async (text: string): Promise<boolean> => {
    try {
      await options.clipboard?.write(text);
    } catch {
      act(() => core.say("The clipboard could not be used. Nothing was copied."));
      return false;
    }
    return true;
  };

  /** What was kept, while the script can not be read: there are no steps yet to which it could go back. */
  let waiting: unknown = null;
  const restore = (kept: unknown): void => {
    if (core.readable() === null) {
      waiting = kept;
      return;
    }
    waiting = null;
    core.adopt(unpack(kept, state().script, newId));
  };

  const editor: CanvasEditor = {
    get: state,
    subscribe: core.subscribe,
    ctx: core.ctx,
    setCatalog: one(core.setCatalog),

    receive: one((text: string, from?: From, over?: string | null) => {
      core.receive(text, from, undefined, over);
      if (waiting !== null) restore(waiting);
    }),
    // What is just being typed is the last thing done: it is brought to an end, and taken back.
    undo: one(() => {
      if (!state().typing?.outside) typing.depart();
      return core.undo();
    }),
    redo: one(() => {
      if (!state().typing?.outside) typing.depart();
      return core.redo();
    }),

    undoElsewhere: one(() => {
      if (core.lastDone()?.by !== "elsewhere") return false;
      if (!state().typing?.outside) typing.depart();
      // What was typed and is written now was done after it.
      return core.lastDone()?.by === "elsewhere" && core.undo(true);
    }),
    canUndoElsewhere: () => core.lastDone()?.by === "elsewhere",
    chooseChanged: one(() => {
      const { elsewhere, script, chosen } = state();
      const ids = markedIn(elsewhere, script);
      const now = chosen.at(-1) ?? "";
      const next = ids[(ids.indexOf(now) + 1) % ids.length];
      if (next === undefined) return false;
      // It is the last one, and one is there already.
      if (next === now) core.set({ elsewhere: looked(elsewhere, now) });
      else steps.choose(next);
      return next !== now;
    }),
    lookedAtAll: one(() => core.set({ elsewhere: looked(state().elsewhere, null) })),

    startTyping: one(typing.startTyping),
    type: one(typing.type),
    moveRow: one(typing.moveRow),
    openName: one(typing.openName),
    take: one((what?: string | number, then?: Then, seen?: ValueAt | null) => (state().adding ? adding.pick(what) : typing.take(what, then, seen))),
    leave: one(typing.leave),
    putAside: one(typing.depart),
    keepTyped: one(typing.keepTyped),
    useNew: one(typing.useNew),
    cancel: one(() => typing.cancel() || adding.closeAdd()),
    copyTyped: () => write(state().typing?.text ?? ""),
    async copyWords(text) {
      const done = await write(text);
      if (done) act(() => core.say(`${text} copied`));
      return done;
    },
    rows: typing.rows,
    addRows: typing.addRows,
    preview: typing.preview,

    openAdd: one(adding.openAdd),
    typeAdd: one(adding.typeAdd),
    refuseAdd: one(adding.refuseAdd),
    pick: one(adding.pick),
    startGap: one((id: string, where?: "card" | "panel") => {
      typing.depart();
      return adding.startGap(core.idNow(id), where);
    }),
    wrap: one((kind: PutKind, ids?: readonly string[]) => {
      typing.depart();
      return adding.wrap(kind, (ids ?? state().chosen).map(core.idNow));
    }),

    choose: one(steps.choose), chooseNext: one(steps.chooseNext), choosePrevious: one(steps.choosePrevious), chooseAll: one(steps.chooseAll), box: one(steps.box),
    fold: one(steps.fold), unfold: one(steps.unfold), foldAll: one(steps.foldAll),
    remove: one(steps.remove), duplicate: one(steps.duplicate), move: one(steps.move), nudge: one(steps.nudge),
    copy: steps.copy, cut: steps.cut, paste: steps.paste, pasteOver: steps.pasteOver,
    apply: one(steps.apply), openPart: one(steps.openPart), removePart: one(steps.removePart),

    setValue: one(put),
    addValue: editStep(addValue, (id, place) => putBefore(id, "arg", place)),
    removeValue: one((id: string, key: string) => put(id, key, null)),
    moveValue: editStep(moveValue, (id, from, to) => movedTo(id, "arg", from, to)),
    setNote: one((id: string, text: string | null) => put(id, "note", text)),
    setTitle: one((id: string, text: string | null) => put(id, "title", text)),
    setDescription: one((id: string, text: string | null) => put(id, "desc", text)),
    setMark: editStep((script, id, name: string, args: string | null) => setMark(script, id, name, args)),

    unwrap: one((id: string, options?: { way?: number; lose?: boolean }) => {
      typing.depart();
      const step = core.idNow(id);
      const { script: before } = state();
      const inside = (findStep(before, step)?.ways ?? []).flatMap((way) => way.list.items.map((item) => item.id));
      // One had the block in hand, and goes on with what was in it.
      const also = (after: Script) => {
        const left = inside.filter((one) => findStep(after, one) !== null);
        return { chosen: left.length > 0 ? left : [nextTo(before, [step])] };
      };
      return core.write((script) => unwrap(script, step, options), { also });
    }),
    addWay: one((id: string, kind: NewWay, text?: string) => {
      const draft = state().unfinished.find((one) => one.id === id);
      if (draft) {
        // It has one way, and that one has no condition yet. So the condition is asked for.
        typing.depart();
        adding.startGap(core.idNow(id), "panel");
        core.say("First say when to go this way. Then it can have another one.");
        return false;
      }
      return kind === "elseif" && text === undefined ? typing.startTyping({ step: id, key: "elseif" }, "panel") : steps.apply((script) => addWay(script, core.idNow(id), kind, text));
    }),
    removeWay: one((id: string, way: number) => {
      typing.depart();
      const step = core.idNow(id);
      return core.write((script) => removeWay(script, step, way), { drops: true, moves: takenOut(step, "way", way) });
    }),
    moveWay: editStep(moveWay, (id, from, to) => movedTo(id, "way", from, to)),
    mendStep: editStep(mendStep),

    rename: one((from: string, to: string) => {
      typing.depart();
      const done = core.write((script) => renameName(script, state().part, from, to), { moves: "none" });
      if (done && state().finding === from) core.set({ finding: to });
      return done;
    }),
    renameLeft: one(() => {
      const left = state().notice?.left;
      if (!left?.to) return false;
      // Only these steps: what other steps made under the old name is another value, and keeps it.
      const { name, to, steps: ids } = left;
      return core.write((script) => renameReads(script, ids, name, to), { moves: "none", joined: true });
    }),

    addPart: one((kind: "def" | "on", name: string, params: readonly string[] = []) => {
      typing.depart();
      return core.write((script) => addPart(script, kind, name, params), { also: (_, made) => (made[0] === undefined ? {} : { part: made[0], chosen: [made[0]] }) });
    }),
    closeBlock: one(() => {
      const missing = missingEnd(state().script);
      if (!missing) return false;
      // Nothing on the canvas may be written while the script can not be read. This is the code, repaired.
      core.receive(missing.text, "code", `“${missing.end}” added`);
      core.say(`“${missing.end}” added after line ${missing.after}`, { undo: true });
      return true;
    }),
    brokenSince: () => core.lastGood()?.until ?? null,
    versionBefore: core.lastGood,
    goBack: one(() => {
      const last = core.lastGood();
      if (last === null) return false;
      core.receive(last.text, "code", "Back to the version before");
      core.say("Back to the version before", { undo: true });
      return true;
    }),
    renamePart: editStep((script, id, name: string) => renamePart(script, id, name), (_id, _name) => "none"),
    setParams: editStep(setParams),
    addSection: one((place: Place, text: string) => {
      const at = adding.departTo(place);
      return core.write((script) => addSection(script, at, text), { also: (after, made) => ({ chosen: made[0] !== undefined && purposeOf(after)?.id === made[0] ? [after.parts[0].id] : made.slice(0, 1) }) });
    }),
    setSection: editStep(setSection),

    setPanel: one((open: boolean) => {
      if (!open) typing.depart();
      core.setPanel(open);
    }),
    setRunning: one((running: boolean) => {
      const { running: was, unsaved } = core.state();
      if (was === running) return;
      // What was typed when it began was not written. Now it can be.
      core.set({ running, ...(running ? {} : { unsaved: unsaved.map((one) => (one.why === IS_RUNNING ? { ...one, why: RAN_THEN } : one)) }) });
    }),
    setList: one((open: boolean) => core.set({ list: open })),
    find: one((name: string | null) => core.set({ finding: name })),
    say: one((text: string) => core.say(text)),
    hush: one(() => core.set({ notice: null })),

    kept() {
      const { typing: typed, unsaved, adding: card, begun, ...rest } = state();
      const last: Unsaved[] = [];
      if (typed && !typed.fresh && (typed.outside !== "gone" || typed.text.trim() !== "")) {
        // The page may go away in the middle of a word.
        const { at, text, was, statement, id, stood, now, outside } = typed;
        const before = unsaved.find((other) => isSame(other.at, at));
        last.push({ at, text, was, statement, why: outside === "gone" ? GONE : NOT_YET, ...(id ? { id } : {}), ...(stood ? { stood } : {}), ...(now ? { now } : {}), ...(before?.ask && before.text === text ? { ask: true, why: before.why } : {}) });
      }
      const isLast = (other: Unsaved) => last.some((now) => isSame(now.at, other.at) || nameOf(now) === nameOf(other));
      // Half a block may be typed in the code just now. Then it is told by the script as it was before.
      const script = core.readable();
      if (script === null) return (waiting as Kept | null) ?? { version: 1, folds: [], unfinished: [], unsaved: [] };
      return keep({ ...rest, script, unsaved: [...unsaved.filter((other) => !isLast(other)), ...last], begun: card && card.text.trim() !== "" ? [...begun, { place: card.place, text: card.text }] : begun });
    },
    restore: one(restore),
    chooseKept: one((kept: unknown) => {
      if (core.readable() === null) return;
      const chosen = chosenIn(kept, state().script, state().part);
      if (chosen.length > 0) core.set({ chosen });
    }),
  };
  if (options.kept !== undefined) act(() => restore(options.kept));
  return editor;
}

/** "1 value not saved"; "" when everything is. What is just being typed counts only when it waits for an answer. */
export function notSaved({ unsaved, typing }: Pick<EditorState, "unsaved" | "typing">): string {
  const isAsked = typing !== null && typing.outside !== null && !unsaved.some((one) => isSame(one.at, typing.at));
  const count = unsaved.length + (isAsked ? 1 : 0);
  return count === 0 ? "" : count === 1 ? "1 value not saved" : `${count} values not saved`;
}

/** Why the first of them is not saved, with what was typed: "0.2.1: This is not a number …". */
export function whyNotSaved({ unsaved, typing }: Pick<EditorState, "unsaved" | "typing">): string {
  const [first] = unsaved;
  const isAsked = typing !== null && typing.outside !== null;
  const text = (isAsked ? typing.text : (first?.text ?? "")).replace(/\s+/g, " ").trim();
  const why = isAsked ? (typing.outside === "gone" ? GONE : CHANGED) : (first?.why ?? "");
  const typed = text.length > 60 ? `${text.slice(0, 59)}…` : text;
  return typed && why ? `${typed}: ${why}` : why;
}

/** "1 step not finished"; "" when there is none. */
export function notFinished({ unfinished }: Pick<EditorState, "unfinished">): string {
  return unfinished.length === 0 ? "" : unfinished.length === 1 ? "1 step not finished" : `${unfinished.length} steps not finished`;
}
