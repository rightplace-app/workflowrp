/**
 * Typing into a field. There is one draft at most, and the card and the panel both show it.
 *
 * What was typed is written to the step it was typed for, or nowhere. It is written at once when one
 * leaves the field, in whatever way; there is no timer that could fire when another step is open. A text
 * that can not stand in the script stays in its field, with the reason, until somebody changes it.
 */
import { renameName } from "../model/edit.ts";
import type { Edit } from "../model/edit.ts";
import type { Splice } from "../model/types.ts";
import { findStep } from "../model/read.ts";
import type { Adding, Typing, Unsaved, ValueAt } from "./types.ts";
import { IS_RUNNING } from "./core.ts";
import type { Core } from "./core.ts";
import type { Entry as Done } from "./history.ts";
import { looked } from "./outside.ts";
import { nextField, nextGap } from "./fields.ts";
import { partOf } from "./places.ts";
import { addRows, firstRow, partOfStep, valueRows } from "./rows.ts";
import type { AddRow, ValueRow } from "./rows.ts";
import { editOf, emptied, heldAt, isNamePlace, isNothing, isSame, nameFrom, readings, shown, statementOf, whyNoNameFrom, whyNotInside, wholeWith } from "./values.ts";
import type { Held } from "./values.ts";
import { CHANGED, GONE, isCertain, keyAfter, LOCKED, stoodOf, takenOut, UNSURE, waitingId } from "./waiting.ts";
import type { Moves } from "./waiting.ts";

/** Where one goes after a value was taken: nowhere, to the next value, to the one before, or to the next one that is empty. */
export type Then = "stay" | "next" | "back" | "gap";

const isTab = (then: Then): boolean => then === "next" || then === "back";

/** What is to be written: `null` takes the value away. For a name: in all steps, or only here. */
interface Choice { text: string | null; how: "value" | "rename" | "here" }
type Outcome = "same" | "written" | "unsaved";

/** What would stand in the script if one left the field now. */
export interface Preview {
  /** At this place; "" when the value is taken away. */
  text: string;
  /** At the key of the field: the whole list or condition, when it is one value inside of it. */
  whole: string;
  /** What changes in the script. None for a step that is not in it yet. */
  splices: readonly Splice[];
}

/** What typing needs from the steps that are not finished. */
export interface Drafts {
  /** Puts a value into an unfinished step, and the step into the script when it was the last one. Why it could not, or `null`. */
  fill(id: string, key: string, text: string | null): string | null;
  /** The card for the step that comes next: below this one, or in it when it is a block with nothing in it yet. */
  openBelow(id: string): boolean;
}

export interface TypingActions {
  /** `isNew`: the value was only written a moment ago to have a field for it, such as the 0 of another kind. "Esc" takes that back, too. */
  startTyping(at: ValueAt, where?: "card" | "panel", isNew?: boolean): boolean;
  type(text: string): void;
  moveRow(by: 1 | -1): void;
  openName(name: string | null): void;
  /** `seen`: the field that a person sees as the next one, where that is known; `null` when there is none. */
  take(what?: string | number, then?: Then, seen?: ValueAt | null): boolean;
  leave(): void;
  cancel(): boolean;
  keepTyped(): boolean;
  useNew(): void;
  /** Before anything else is done: writes what was typed and closes the field and the card for a new step. */
  depart(): void;
  /** Opens a field without leaving another one first. */
  begin(at: ValueAt, where: "card" | "panel"): boolean;
  /** Writes a value that was chosen, not typed. */
  put(at: ValueAt, text: string | null): boolean;
  rows(): ValueRow[];
  addRows(): AddRow[];
  /** `null` while leaving the field would change nothing, also when what was typed can not be written: the old value stays then. */
  preview(): Preview | null;
}

export function typingActions(core: Core, drafts: Drafts): TypingActions {
  /** The list under the field, worked out once for what is typed. */
  let listed: { typing: Typing; script: unknown; unfinished: unknown; rows: ValueRow[] } | null = null;
  const rowsFor = (typing: Typing): ValueRow[] => {
    const { script, unfinished } = core.state();
    const isSameList = listed && listed.script === script && listed.unfinished === unfinished && isSame(listed.typing.at, typing.at) && listed.typing.text === typing.text && listed.typing.fresh === typing.fresh && listed.typing.open === typing.open;
    if (!isSameList) listed = { typing, script, unfinished, rows: valueRows(core.desk(), typing) };
    return listed!.rows;
  };
  let found: { adding: Adding; ctx: unknown; rows: AddRow[] } | null = null;
  const addRowsNow = (): AddRow[] => {
    const { adding } = core.state();
    if (!adding) return [];
    if (found?.adding.text !== adding.text || found.ctx !== core.ctx()) found = { adding, ctx: core.ctx(), rows: addRows(core.ctx(), adding) };
    return found.rows;
  };

  const waitsAt = (at: ValueAt): Unsaved | undefined => core.state().unsaved.find((one) => isSame(one.at, at));
  const without = (at: ValueAt): Unsaved[] => core.state().unsaved.filter((one) => !isSame(one.at, at));

  /** Keeps a text that could not be written. It is one more thing that undo takes back. */
  const keepUnsaved = (typing: Typing, why: string, ask = false): void => {
    const { at, text, was, statement, stood, now } = typing;
    const old = waitsAt(at);
    const id = old?.id ?? typing.id ?? waitingId();
    if (old && old.text === text && old.why === why && old.statement === statement && (old.ask ?? false) === ask) return;
    core.note("What was typed", { unsaved: [...without(at), { at, text, why, was, statement, id, ...(stood ? { stood } : {}), ...(now ? { now } : {}), ...(ask ? { ask } : {}) }] }, { quiet: true });
  };

  /* --------------------------------------------------------- writing it */

  /** What leaving the field writes: a choice, nothing (`null`), or the reason why it can not be written. */
  const meant = (typing: Typing, held: Held): Choice | null | string => {
    const { text, at } = typing;
    if (text === shown(held)) return null;
    if (isNothing(text, held)) {
      const what = held.text === "" ? null : emptied(held);
      return what === null || typeof what === "string" ? what : { text: what.text, how: what.text === null ? "here" : "value" };
    }
    if (held.plain) return { text, how: "value" };
    if (isNamePlace(held)) {
      const name = nameFrom(text, at.key);
      if (name === null) return whyNoNameFrom(text, at.key);
      const row = valueRows(core.desk(), typing).find((one) => one.text === name);
      return name === held.text ? null : { text: name, how: row?.kind === "rename" ? "rename" : "here" };
    }
    const { first, why } = readings(text, held);
    return first ? { text: first.text, how: "value" } : why;
  };

  /** The values behind one that is taken away get another number. */
  const movesWithout = ({ step, key }: ValueAt): Moves | undefined => {
    const [, row, index] = /^(arg|param):(\d+)$/.exec(key) ?? [];
    return row === "arg" || row === "param" ? takenOut(step, row, Number(index)) : undefined;
  };

  /** How many values stand in the row of this one. */
  const valuesOf = ({ step, key }: ValueAt): number => {
    const { script } = core.ctx();
    return key.startsWith("param:") ? (script.parts.find((part) => part.id === step)?.params.length ?? 0) : (findStep(script, step)?.slots.filter((slot) => slot.key.startsWith("arg:")).length ?? 0);
  };

  const isDraft = (id: string): boolean => core.state().unfinished.some((one) => one.id === id);

  /** The edit that writes it to a step of the script. */
  const editFor = (at: ValueAt, held: Held, { text, how }: Choice): Edit => {
    const ctx = core.ctx();
    return how === "rename" && text !== null && !at.key.startsWith("param:") ? renameName(ctx.script, partOfStep(ctx, at.step), held.text, text) : editOf(ctx, at, text);
  };

  /** Writes to a step of the script or to an unfinished one. Gives the reason when that can not be. */
  const send = (at: ValueAt, held: Held, { text, how }: Choice): string | null => {
    if (isDraft(at.step)) {
      if (!at.path?.length) return drafts.fill(at.step, at.key, text);
      const next = wholeWith(heldAt(core.desk(), { step: at.step, key: at.key }), at.path, text);
      return next === null ? whyNotInside(text) : drafts.fill(at.step, at.key, next);
    }
    // It began to run while one was typing. What is typed waits as not saved.
    if (core.state().running) return IS_RUNNING;
    const lock = core.state().script.problems.find((problem) => problem.locks);
    if (lock) return `${LOCKED} ${lock.text}`;
    const edit = editFor(at, held, { text, how });
    if (!edit.ok) return edit.why;
    // Another name for what a function gets is changed in all its steps, however it was chosen.
    const moves = how === "rename" || (at.key.startsWith("param:") && text !== null && held.text !== "") ? "none" : text === null ? movesWithout(at) : undefined;
    core.write(edit, { at, ...(moves ? { moves } : {}), seen: text !== null && how !== "rename", also: () => (how === "rename" && core.state().finding === held.text ? { finding: text } : {}) });
    const { notice } = core.state();
    if (notice?.left) core.set({ notice: { ...notice, left: { ...notice.left, to: text } } });
    return null;
  };

  /** Brings what was typed to an end: it is written, or it is kept as not saved, or there was nothing. */
  const settle = (typing: Typing, choice?: Choice): Outcome => {
    const held = heldAt(core.desk(), typing.at);
    if (!held) return "same";
    const what = choice ?? (typing.fresh ? null : meant(typing, held));
    if (what === null || (typeof what !== "string" && what.text === (held.text === "" ? null : held.text))) {
      // Back to what stands there: nothing is left that was not saved.
      if (!typing.fresh || choice) core.forget(typing.at);
      return "same";
    }
    const why = typeof what === "string" ? what : send(typing.at, held, what);
    if (why === null) return "written";
    keepUnsaved(choice?.text ? { ...typing, text: shown({ text: choice.text, plain: held.plain }) } : typing, why);
    return "unsaved";
  };

  const previewOf = (typing: Typing): Preview | null => {
    const { at } = typing;
    const held = heldAt(core.desk(), at);
    const what = held && meant(typing, held);
    if (what === null || typeof what === "string") return null;
    const text = what.text ?? "";
    const whole = at.path?.length ? wholeWith(heldAt(core.desk(), { step: at.step, key: at.key }), at.path, what.text) : text;
    if (whole === null) return null;
    if (isDraft(at.step)) return { text, whole, splices: [] };
    // The script itself has the last word: it is tried, as it will be when one leaves.
    const edit = editFor(at, held!, what);
    return edit.ok ? { text, whole, splices: edit.splices } : null;
  };
  /** Worked out once for what is typed: the card and the panel both ask. */
  let previewed: { of: Pick<Typing, "at" | "text">; script: unknown; unfinished: unknown; preview: Preview | null } | null = null;

  /* ---------------------------------------------------------- the field */

  /** What was written to have this field. */
  let made: { at: ValueAt; done: Done | null } | null = null;

  const begin = (at: ValueAt, where: "card" | "panel"): boolean => {
    made = null;
    const draft = core.state().unfinished.find((one) => one.id === at.step);
    // Steps that were put into it are its steps already, and nothing else was meant to come.
    if (draft) filling = draft.around.length === 0 ? draft.id : null;
    else if (filling !== null && core.idNow(filling) !== at.step) filling = null;
    const desk = core.desk();
    const held = heldAt(desk, at);
    const statement = statementOf(desk, at);
    // What could not be saved is there again, and one is asked when the step says something else by now.
    const again = waitsAt(at);
    const kept = again && { text: again.text, was: again.was, statement: again.statement, ...(again.id ? { id: again.id } : {}), ...(again.stood ? { stood: again.stood } : {}), ...(again.now ? { now: again.now } : {}) };
    if (!held || statement === null) {
      if (kept) core.set({ adding: null, typing: { at, where, ...kept, fresh: false, row: -1, outside: "gone", open: null } });
      else core.say("There is nothing to fill in here.");
      return kept !== undefined;
    }
    const typing: Typing = {
      at, where, text: shown(held), was: held.text, statement, id: waitingId(), stood: stoodOf(desk, at), ...kept, fresh: !kept, row: -1, outside: kept && kept.statement !== statement ? "changed" : null, open: null,
    };
    const { chosen } = core.state();
    if (chosen.length !== 1 || chosen[0] !== at.step) core.set({ chosen: [at.step], part: partOf(desk.ctx.script, desk.unfinished, at.step) ?? core.state().part });
    core.set({ adding: null, typing: { ...typing, row: firstRow(desk, typing, rowsFor(typing)) } });
    return true;
  };

  /** A text of which nobody knows whether it belongs here is only written when somebody says so. */
  const isAsked = (typing: Typing): boolean => {
    const waits = waitsAt(typing.at);
    return waits?.ask === true && waits.text === typing.text;
  };

  const leave = (): void => {
    const { typing } = core.state();
    // The bar asks what to do with it. A press on its buttons leaves the field, too, and is no answer yet.
    if (!typing || typing.outside) return;
    if (!isAsked(typing)) settle(typing);
    core.set({ typing: null });
  };

  const depart = (): void => {
    leave();
    const { typing, adding, begun } = core.state();
    if (typing) {
      // Going elsewhere is no answer. The text is not written, and it is not lost.
      if (typing.outside === "changed" || typing.text.trim() !== "") keepUnsaved(typing, typing.outside === "gone" ? GONE : CHANGED);
      core.set({ typing: null });
    }
    if (!adding) return;
    const { place, text } = adding;
    core.set({ adding: null, ...(text.trim() === "" ? {} : { begun: [...begun.filter((one) => one.place.list !== place.list || one.place.at !== place.at), { place, text }] }) });
    if (text.trim() !== "") core.say(`The new step is not written yet. It is there again when the same place is pressed: ${text.trim()}`);
  };

  /** The new step that is just being filled in, also when its last value has put it into the script already. */
  let filling: string | null = null;

  const goOn = (typing: Typing, then: Then, next?: ValueAt | null, isRefused = false): void => {
    const at = { ...typing.at, step: core.idNow(typing.at.step) };
    const to = next !== undefined ? next : then === "stay" ? null : isTab(then) ? nextField(core.desk(), at, typing.where, then === "back" ? -1 : 1) : nextGap(core.desk(), at.step, at.key);
    core.set({ typing: null });
    if (to) return void begin({ ...to, step: core.idNow(to.step) }, typing.where);
    // Behind the last value of a new step comes the next step. A new function has opened its own card.
    const isNew = filling !== null && core.idNow(filling) === at.step;
    if (then === "next" && typing.where === "card" && isNew && !isRefused && !core.state().adding) drafts.openBelow(at.step);
  };

  /** Where a field stands now that the value at this place was taken away: all behind it moved up by one. */
  const movedUp = (gone: ValueAt, field: ValueAt | null): ValueAt | null => {
    const moves = movesWithout(gone);
    if (!field || !moves || field.step !== gone.step) return field;
    const key = keyAfter(moves, field.key);
    return key === null ? null : { ...field, key };
  };

  return {
    begin, leave, depart, addRows: addRowsNow,
    rows: () => {
      const { typing } = core.state();
      return typing ? rowsFor(typing) : [];
    },
    preview: () => {
      const { typing, script, unfinished } = core.state();
      if (!typing || typing.fresh || typing.outside || isAsked(typing)) return null;
      const isKnown = previewed && previewed.script === script && previewed.unfinished === unfinished && isSame(previewed.of.at, typing.at) && previewed.of.text === typing.text;
      if (!isKnown) previewed = { of: typing, script, unfinished, preview: previewOf(typing) };
      return previewed!.preview;
    },

    startTyping(at, where = "card", isNew = false) {
      const { typing } = core.state();
      if (typing && isSame(typing.at, at)) {
        // From the card into the panel or back: the same text goes on.
        core.set({ typing: { ...typing, where } });
        return true;
      }
      depart();
      if (core.isLocked()) return false;
      const place = { ...at, step: core.idNow(at.step) };
      filling = null;
      const isOpen = begin(place, where);
      if (isOpen && isNew) made = { at: place, done: core.lastDone() };
      return isOpen;
    },

    type(text) {
      const { typing } = core.state();
      if (!typing) return;
      const next: Typing = { ...typing, text, fresh: false, open: null, picked: false };
      core.set({ typing: { ...next, row: firstRow(core.desk(), next, rowsFor(next)) } });
    },

    moveRow(by) {
      const { typing, adding } = core.state();
      const count = typing ? rowsFor(typing).length : addRowsNow().length;
      if (count === 0) return;
      const step = (row: number) => (row < 0 ? (by > 0 ? 0 : count - 1) : (row + by + count) % count);
      if (typing) core.set({ typing: { ...typing, row: step(typing.row), picked: true } });
      else if (adding) core.set({ adding: { ...adding, row: step(adding.row) } });
    },

    openName(name) {
      const { typing } = core.state();
      if (!typing) return;
      const next = { ...typing, open: typing.open === name ? null : name };
      core.set({ typing: { ...next, picked: true, row: name === null ? typing.row : rowsFor(next).findIndex((row) => row.text === name && row.part === undefined) } });
    },

    take(what, then = "gap", seen) {
      const { typing } = core.state();
      if (!typing || typing.outside) return false;
      const rows = rowsFor(typing);
      const held = heldAt(core.desk(), typing.at);
      if (!held) return false;
      let choice: Choice | undefined;
      // A row that is only found marked is taken where nothing stands yet. "Tab" goes on without it.
      const isMeant = !typing.fresh || typing.row !== firstRow(core.desk(), typing, rows) || (held.text === "" && !isTab(then));
      const row = typeof what === "number" ? rows[what] : what === undefined && isMeant ? rows[typing.row] : undefined;
      if (typeof what === "number" && !row) return false;
      if (row) choice = { text: row.text, how: row.kind === "rename" ? "rename" : row.kind === "here" || row.kind === "keep" ? "here" : "value" };
      else if (typeof what === "string" && !held.plain && !isNamePlace(held)) choice = { text: what, how: "value" };
      const now = typeof what === "string" && !choice ? { ...typing, text: what, fresh: false } : typing;
      // "Tab" only goes on. It is no word about where the text belongs.
      if (isTab(then) && !choice && isAsked(now)) {
        goOn(typing, then, seen);
        return false;
      }
      const before = seen === undefined && isTab(then) ? nextField(core.desk(), typing.at, typing.where, then === "back" ? -1 : 1) : seen;
      const count = valuesOf(typing.at);
      const outcome = settle(now, choice);
      if (outcome === "unsaved" && !isTab(then)) {
        // One stays in the field, with the reason below it.
        core.set({ typing: { ...now, text: core.state().unsaved.find((one) => isSame(one.at, typing.at))?.text ?? now.text, fresh: false } });
        return false;
      }
      // Enter in a field nobody touched only closes it.
      goOn(typing, now.fresh && !choice && then === "gap" ? "stay" : then, before !== undefined && valuesOf(typing.at) < count ? movedUp(typing.at, before) : seen, outcome === "unsaved");
      return outcome !== "unsaved";
    },

    cancel() {
      const { typing } = core.state();
      if (!typing) return false;
      const rest = without(typing.at);
      const old = made && isSame(made.at, typing.at) ? made.done : null;
      made = null;
      core.set({ typing: null });
      if (old && core.takeBack(old)) return true;
      if (rest.length < core.state().unsaved.length) core.note("What was typed was dropped", { unsaved: rest }, { quiet: true });
      return true;
    },

    keepTyped() {
      const { typing } = core.state();
      if (typing?.outside !== "changed") return false;
      const desk = core.desk();
      const [held, statement] = [heldAt(desk, typing.at), statementOf(desk, typing.at)];
      if (!held || statement === null) return false;
      const { now: _now, ...rest } = typing;
      const now: Typing = { ...rest, outside: null, statement, was: held.text, stood: stoodOf(desk, typing.at), fresh: false };
      core.set({ typing: now });
      if (!isCertain(typing)) {
        // Another value may stand at its number now. So one sees the field first.
        keepUnsaved(now, UNSURE, true);
        return false;
      }
      if (settle(now) === "unsaved") return false;
      // What somebody else wrote there is gone, and one has read it before.
      core.set({ typing: null, elsewhere: looked(core.state().elsewhere, typing.at.step) });
      return true;
    },

    useNew() {
      const { typing } = core.state();
      if (!typing?.outside) return;
      core.set({ typing: null });
      const rest = without(typing.at);
      if (rest.length < core.state().unsaved.length) core.note("What was typed was dropped", { unsaved: rest }, { quiet: true });
      if (typing.outside === "changed") begin(typing.at, typing.where);
    },

    put(at, text) {
      const held = heldAt(core.desk(), at);
      if (!held) {
        core.say("There is nothing to fill in here.");
        return false;
      }
      if ((text ?? "") === held.text) {
        core.forget(at);
        return true;
      }
      const why = send(at, held, { text, how: "here" });
      if (why !== null) core.say(why);
      return why === null;
    },
  };
}
