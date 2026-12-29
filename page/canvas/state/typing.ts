/**
 * Typing into a field. There is one draft at most, and the card and the panel both show it.
 *
 * What was typed is written to the step it was typed for, or nowhere. It is written at once when one
 * leaves the field, in whatever way; there is no timer that could fire when another step is open. A text
 * that can not stand in the script stays in its field, with the reason, until somebody changes it.
 */
import { renameName } from "../model/edit.ts";
import type { Edit } from "../model/edit.ts";
import { BAD_NAME } from "../model/edit-text.ts";
import type { Adding, Typing, Unsaved, ValueAt } from "./types.ts";
import type { Core } from "./core.ts";
import { nextField, nextGap } from "./fields.ts";
import { partOf } from "./places.ts";
import { addRows, firstRow, partOfStep, valueRows } from "./rows.ts";
import type { AddRow, ValueRow } from "./rows.ts";
import { editOf, heldAt, isNamePlace, isSame, nameFrom, readings, shown, statementOf } from "./values.ts";
import type { Held } from "./values.ts";

/** Where one goes after a value was taken: nowhere, to the next value, or to the next one that is empty. */
export type Then = "stay" | "next" | "gap";

/** What is to be written: `null` takes the value away. For a name: in all steps, or only here. */
interface Choice { text: string | null; how: "value" | "rename" | "here" }
type Outcome = "same" | "written" | "unsaved";

/** What typing needs from the steps that are not finished. */
export interface Drafts {
  /** Puts a value into an unfinished step, and the step into the script when it was the last one. Why it could not, or `null`. */
  fill(id: string, key: string, text: string | null): string | null;
}

export interface TypingActions {
  startTyping(at: ValueAt, where?: "card" | "panel"): boolean;
  type(text: string): void;
  moveRow(by: 1 | -1): void;
  openName(name: string | null): void;
  take(what?: string | number, then?: Then): boolean;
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
}

const MISSING = "A value is missing here.";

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

  const without = (at: ValueAt): Unsaved[] => core.state().unsaved.filter((one) => !isSame(one.at, at));

  /** Keeps a text that could not be written. It is one more thing that undo takes back. */
  const keepUnsaved = (typing: Typing, why: string): void => {
    const { unsaved } = core.state();
    const { at, text, was, statement } = typing;
    if (unsaved.some((one) => isSame(one.at, at) && one.text === text && one.why === why && one.statement === statement)) return;
    core.note("What was typed", { unsaved: [...without(at), { at, text, why, was, statement }] }, true);
    core.set({ notice: null });
  };

  /* --------------------------------------------------------- writing it */

  /** What leaving the field writes: a choice, nothing (`null`), or the reason why it can not be written. */
  const meant = (typing: Typing, held: Held): Choice | null | string => {
    const { text, at } = typing;
    if (text === shown(held)) return null;
    if (text.trim() === "") return held.text === "" ? null : held.removable ? { text: null, how: "here" } : held.plain ? { text: "", how: "value" } : MISSING;
    if (held.plain) return { text, how: "value" };
    if (isNamePlace(held)) {
      const name = nameFrom(text, at.key);
      if (name === null) return BAD_NAME;
      const row = valueRows(core.desk(), typing).find((one) => one.text === name);
      return name === held.text ? null : { text: name, how: row?.kind === "rename" ? "rename" : "here" };
    }
    const { first, why } = readings(text, held);
    return first ? { text: first.text, how: "value" } : why;
  };

  /** Writes to a step of the script or to an unfinished one. Gives the reason when that can not be. */
  const send = (at: ValueAt, held: Held, { text, how }: Choice): string | null => {
    if (core.state().unfinished.some((one) => one.id === at.step)) return drafts.fill(at.step, at.key, text);
    const ctx = core.ctx();
    const lock = ctx.script.problems.find((problem) => problem.locks);
    if (lock) return `The script can not be read right now: ${lock.text}`;
    const edit: Edit = how === "rename" && text !== null && !at.key.startsWith("param:") ? renameName(ctx.script, partOfStep(ctx, at.step), held.text, text) : editOf(ctx, at, text);
    if (!edit.ok) return edit.why;
    core.write(edit, { also: () => ({ unsaved: without(at), ...(how === "rename" && core.state().finding === held.text ? { finding: text } : {}) }) });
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
      if (!typing.fresh || choice) core.set({ unsaved: without(typing.at) });
      return "same";
    }
    const why = typeof what === "string" ? what : send(typing.at, held, what);
    if (why === null) return "written";
    keepUnsaved(choice?.text ? { ...typing, text: shown({ text: choice.text, plain: held.plain }) } : typing, why);
    return "unsaved";
  };

  /* ---------------------------------------------------------- the field */

  const begin = (at: ValueAt, where: "card" | "panel"): boolean => {
    const desk = core.desk();
    const held = heldAt(desk, at);
    const statement = statementOf(desk, at);
    if (!held || statement === null) {
      core.say("There is nothing to fill in here.");
      return false;
    }
    // What could not be saved is there again, and one is asked when the step says something else by now.
    const again = core.state().unsaved.find((one) => isSame(one.at, at));
    const typing: Typing = {
      at, where, text: again ? again.text : shown(held), was: again ? again.was : held.text, statement: again ? again.statement : statement, fresh: !again, row: -1,
      outside: again && again.statement !== statement ? "changed" : null, open: null,
    };
    const { chosen } = core.state();
    if (chosen.length !== 1 || chosen[0] !== at.step) core.set({ chosen: [at.step], part: partOf(desk.ctx.script, desk.unfinished, at.step) ?? core.state().part });
    core.set({ adding: null, typing: { ...typing, row: firstRow(desk, typing, rowsFor(typing)) } });
    return true;
  };

  const leave = (): void => {
    const { typing } = core.state();
    // The bar asks what to do with it. A press on its buttons leaves the field, too, and is no answer yet.
    if (!typing || typing.outside) return;
    settle(typing);
    core.set({ typing: null });
  };

  const depart = (): void => {
    leave();
    const { typing, adding } = core.state();
    if (typing?.outside === "changed") {
      keepUnsaved(typing, "The step was changed elsewhere while this was typed.");
      core.set({ typing: null });
    } else if (typing) {
      core.set({ typing: null });
      if (typing.text.trim() !== "") core.say(`The step is gone. What was typed: ${typing.text}`);
    }
    if (adding) core.set({ adding: null });
  };

  const goOn = (typing: Typing, then: Then): void => {
    const at = { ...typing.at, step: core.idNow(typing.at.step) };
    const next = then === "stay" ? null : then === "next" ? nextField(core.desk(), at, typing.where) : nextGap(core.desk(), at.step, at.key);
    core.set({ typing: null });
    if (next) begin(next, typing.where);
  };

  return {
    begin, leave, depart, addRows: addRowsNow,
    rows: () => {
      const { typing } = core.state();
      return typing ? rowsFor(typing) : [];
    },

    startTyping(at, where = "card") {
      const { typing } = core.state();
      if (typing && isSame(typing.at, at)) {
        // From the card into the panel or back: the same text goes on.
        core.set({ typing: { ...typing, where } });
        return true;
      }
      depart();
      if (core.isLocked()) return false;
      return begin({ ...at, step: core.idNow(at.step) }, where);
    },

    type(text) {
      const { typing } = core.state();
      if (!typing) return;
      const next: Typing = { ...typing, text, fresh: false, open: null };
      core.set({ typing: { ...next, row: firstRow(core.desk(), next, rowsFor(next)) } });
    },

    moveRow(by) {
      const { typing, adding } = core.state();
      const count = typing ? rowsFor(typing).length : addRowsNow().length;
      if (count === 0) return;
      const step = (row: number) => (row < 0 ? (by > 0 ? 0 : count - 1) : (row + by + count) % count);
      if (typing) core.set({ typing: { ...typing, row: step(typing.row) } });
      else if (adding) core.set({ adding: { ...adding, row: step(adding.row) } });
    },

    openName(name) {
      const { typing } = core.state();
      if (!typing) return;
      const next = { ...typing, open: typing.open === name ? null : name };
      core.set({ typing: { ...next, row: name === null ? typing.row : rowsFor(next).findIndex((row) => row.text === name && row.part === undefined) } });
    },

    take(what, then = "gap") {
      const { typing } = core.state();
      if (!typing || typing.outside) return false;
      const rows = rowsFor(typing);
      const held = heldAt(core.desk(), typing.at);
      if (!held) return false;
      let choice: Choice | undefined;
      const row = typeof what === "number" ? rows[what] : what === undefined && (!typing.fresh || typing.row !== firstRow(core.desk(), typing, rows)) ? rows[typing.row] : undefined;
      if (typeof what === "number" && !row) return false;
      if (row) choice = { text: row.text, how: row.kind === "rename" ? "rename" : row.kind === "here" || row.kind === "keep" ? "here" : "value" };
      else if (typeof what === "string" && !held.plain && !isNamePlace(held)) choice = { text: what, how: "value" };
      const now = typeof what === "string" && !choice ? { ...typing, text: what, fresh: false } : typing;
      const outcome = settle(now, choice);
      if (outcome === "unsaved" && then !== "next") {
        // One stays in the field, with the reason below it.
        core.set({ typing: { ...now, text: core.state().unsaved.find((one) => isSame(one.at, typing.at))?.text ?? now.text, fresh: false } });
        return false;
      }
      // Enter in a field nobody touched only closes it.
      goOn(typing, now.fresh && !choice && then === "gap" ? "stay" : then);
      return outcome !== "unsaved";
    },

    cancel() {
      const { typing } = core.state();
      if (!typing) return false;
      const rest = without(typing.at);
      core.set({ typing: null });
      if (rest.length < core.state().unsaved.length) core.note("What was typed was dropped", { unsaved: rest }, true);
      return true;
    },

    keepTyped() {
      const { typing } = core.state();
      if (typing?.outside !== "changed") return false;
      const desk = core.desk();
      const [held, statement] = [heldAt(desk, typing.at), statementOf(desk, typing.at)];
      if (!held || statement === null) return false;
      const now: Typing = { ...typing, outside: null, statement, was: held.text, fresh: false };
      core.set({ typing: now });
      if (settle(now) === "unsaved") return false;
      core.set({ typing: null });
      return true;
    },

    useNew() {
      const { typing } = core.state();
      if (!typing?.outside) return;
      core.set({ typing: null });
      const rest = without(typing.at);
      if (rest.length < core.state().unsaved.length) core.note("What was typed was dropped", { unsaved: rest }, true);
      if (typing.outside === "changed") begin(typing.at, typing.where);
    },

    put(at, text) {
      const held = heldAt(core.desk(), at);
      if (!held) {
        core.say("There is nothing to fill in here.");
        return false;
      }
      if ((text ?? "") === held.text) {
        core.set({ unsaved: without(at) });
        return true;
      }
      const why = send(at, held, { text, how: "here" });
      if (why !== null) core.say(why);
      return why === null;
    },
  };
}
