/**
 * What one does with whole steps: choose them, fold them, delete, move, copy them.
 *
 * Each of these first writes what is being typed. Then it goes through one edit of the model and is one
 * entry of "Undo". What the model refuses changes nothing, and the footer says why.
 */
import { copyText, duplicate, insert, move, remove, removePart, removeSection } from "../model/edit.ts";
import { rootsOf } from "../model/edit-lines.ts";
import { itemOf, placeAfter } from "../model/identity.ts";
import { findStep, listsOf, walk } from "../model/read.ts";
import type { Edit, Place, Script } from "../model/types.ts";
import type { AddingActions } from "./adding.ts";
import { newId } from "./adding.ts";
import type { Core } from "./core.ts";
import { aroundIt, beyond, exists, nextTo, nudged, orderOf, partNamed, partOf } from "./places.ts";
import { isScript } from "./rows.ts";
import type { EditorState } from "./types.ts";
import type { TypingActions } from "./typing.ts";

/** How something is chosen: alone, one more (or one less), or everything from the first one up to it. */
export type How = "only" | "add" | "range";

/** The clipboard of the system. The page gives it, so that the tests need none. */
export interface Clipboard { read(): Promise<string>; write(text: string): Promise<void> }

export interface StepActions {
  choose(what: string | readonly string[] | null, how?: How): void;
  chooseNext(how?: "only" | "range"): void;
  choosePrevious(how?: "only" | "range"): void;
  chooseAll(): void;
  fold(id: string): void;
  unfold(id: string): void;
  foldAll(folded: boolean): void;
  remove(ids?: readonly string[]): boolean;
  duplicate(ids?: readonly string[]): boolean;
  move(ids: readonly string[], place: Place): boolean;
  /** One line up or down, also into a block and out of it. */
  nudge(by: 1 | -1): boolean;
  copy(ids?: readonly string[]): Promise<boolean>;
  cut(ids?: readonly string[]): Promise<boolean>;
  /** Behind the last chosen step, else at the end of the part. */
  paste(place?: Place, text?: string): Promise<boolean>;
  /** Any edit of the model. As a function it gets the script as it is once the typed value is written. */
  apply(edit: Edit | ((script: Script) => Edit), then?: "made" | "same"): boolean;
  openPart(id: string): boolean;
  removePart(id: string, lose?: boolean): boolean;
}

const counted = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);

export function stepActions(core: Core, typing: TypingActions, adding: AddingActions, clipboard: Clipboard | undefined): StepActions {
  /** Where a range begins. */
  let anchor: string | null = null;
  /** The last text that was copied here: it may go in again though it holds lines nobody understands. */
  let copied = "";

  const order = (): string[] => {
    const { script, part, folds, unfinished } = core.state();
    return orderOf(script, part, folds, unfinished);
  };
  const idsNow = (ids: readonly string[] | undefined): string[] => (ids ?? core.state().chosen).map((id) => core.idNow(id));
  const draftsIn = (ids: readonly string[]) => core.state().unfinished.filter((one) => ids.includes(one.id));

  const choose = (what: string | readonly string[] | null, how: How = "only"): void => {
    typing.depart();
    const { script, unfinished } = core.state();
    const ids = (what === null ? [] : typeof what === "string" ? [what] : [...what]).map((id) => core.idNow(id)).filter((id) => exists(script, unfinished, id));
    if (ids.length === 0) {
      if (what === null || how === "only") core.set({ chosen: [], cursor: null });
      return;
    }
    const target = ids[ids.length - 1];
    const part = partOf(script, unfinished, target) ?? core.state().part;
    if (part !== core.state().part) core.set({ part, chosen: [] });
    const { chosen } = core.state();
    const isStep = (id: string) => findStep(script, id) !== null || unfinished.some((one) => one.id === id);
    let next = ids;
    if (how === "add") next = chosen.includes(target) ? chosen.filter((id) => id !== target) : [...chosen, ...ids];
    if (how === "range") {
      const all = order();
      const [a, b] = [all.indexOf(anchor !== null && chosen.includes(anchor) ? anchor : (chosen[0] ?? target)), all.indexOf(target)];
      if (a >= 0 && b >= 0) next = all.slice(Math.min(a, b), Math.max(a, b) + 1);
    }
    // A heading and the start card are chosen alone: nothing can be done with them and with steps at once.
    if (next.length > 1) next = next.some(isStep) ? next.filter(isStep) : [target];
    if (next.length > 1) {
      const places = new Map(order().map((id, index) => [id, index]));
      next = [...new Set(next)].sort((a, b) => (places.get(a) ?? Infinity) - (places.get(b) ?? Infinity));
    }
    if (how !== "range" || anchor === null || !next.includes(anchor)) anchor = how === "range" ? (chosen[0] ?? target) : target;
    core.set({ chosen: next, cursor: next.includes(target) ? target : (next.at(-1) ?? null) });
  };

  const go = (by: 1 | -1, how: "only" | "range"): void => {
    typing.depart();
    const { cursor, chosen } = core.state();
    const all = order();
    const at = all.indexOf(cursor ?? chosen.at(-1) ?? "");
    const id = at < 0 ? all[0] : all[Math.min(Math.max(at + by, 0), all.length - 1)];
    if (id !== undefined) choose(id, how === "range" && at >= 0 ? "range" : "only");
  };

  const foldTo = (folds: Set<string>): void => {
    core.set({ folds });
    // What can not be seen any more is not chosen either: the block that hides it is.
    const { script, unfinished, chosen } = core.state();
    const hidden = (id: string): string => {
      const outer = aroundIt(script, unfinished, id).findLast((up) => folds.has(up));
      return outer === undefined ? id : (listsOf(script).get(outer)?.up?.id ?? outer);
    };
    const next = [...new Set(chosen.map(hidden))];
    if (next.some((id, index) => id !== chosen[index])) core.set({ chosen: next, folds });
  };

  const apply: StepActions["apply"] = (edit, then = "same") => {
    const { script } = core.state();
    typing.depart();
    const now = core.state().script;
    if (typeof edit !== "function" && now !== script && edit.ok) {
      core.say("The script has changed since. Nothing was done, try it again.");
      return false;
    }
    return core.write(typeof edit === "function" ? edit(now) : edit, { also: (_, made) => (then === "made" && made.length > 0 ? { chosen: made } : {}) });
  };

  const removeNow = (wanted: readonly string[]): boolean => {
    const { script, unfinished } = core.state();
    const ids = wanted.filter((id) => exists(script, unfinished, id));
    const drafts = draftsIn(ids);
    const steps = rootsOf(script, ids).map((step) => step.id);
    if (steps.length === 0 && drafts.length === 0) {
      const [id] = ids;
      if (id !== undefined && itemOf(script, id)?.item.type === "section") return core.write(removeSection(script, id), { also: (after) => ({ chosen: [nextTo(script, [id])].filter((one) => exists(after, [], one)) }) });
      core.say(id === undefined ? "Choose a step first." : "The start stays. A function or an event can be deleted from its menu.");
      return false;
    }
    const without = (change: Pick<EditorState, "unfinished" | "unsaved">): Partial<EditorState> => ({
      unfinished: change.unfinished.filter((one) => !drafts.includes(one) && !drafts.some((draft) => draft.id === one.id)), unsaved: change.unsaved.filter((one) => !drafts.some((draft) => draft.id === one.at.step)),
    });
    if (steps.length > 0) {
      const next = nextTo(script, steps);
      return core.write(remove(script, steps), {
        drops: true, also: () => ({ ...without(core.state()), chosen: [next] }),
        ...(drafts.length > 0 ? { label: `${counted(steps.length + drafts.length)} deleted` } : {}),
      });
    }
    const all = order();
    const at = all.indexOf(drafts[drafts.length - 1].id);
    const left = (id: string) => !ids.includes(id);
    const next = all.slice(at + 1).find(left) ?? all.slice(0, at).findLast(left) ?? core.state().part;
    const name = core.ctx().catalog.byId.get(drafts[0].entry)?.name ?? "Step";
    core.note(drafts.length === 1 ? `${name} deleted` : `${counted(drafts.length)} deleted`, { ...without(core.state()), chosen: [next] });
    return true;
  };

  const copyNow = (ids: readonly string[]): string | null => {
    const { script } = core.state();
    const text = copyText(script, ids);
    if (text !== "") return text;
    core.say(draftsIn(ids).length > 0 ? "This step is not finished yet. It can be copied when it is." : "Choose a step first.");
    return null;
  };

  const copy = async (ids: readonly string[] | undefined): Promise<{ ids: string[]; text: string } | null> => {
    const taken = core.act(() => {
      typing.depart();
      const now = idsNow(ids);
      const text = copyNow(now);
      return text === null ? null : { ids: now, text };
    });
    if (!taken) return null;
    try {
      await clipboard?.write(taken.text);
    } catch {
      core.act(() => core.say("The clipboard could not be used. Nothing was copied."));
      return null;
    }
    copied = taken.text;
    return taken;
  };

  return {
    choose, apply,
    chooseNext: (how = "only") => go(1, how),
    choosePrevious: (how = "only") => go(-1, how),
    chooseAll() {
      typing.depart();
      const [, ...steps] = order();
      if (steps.length > 0) core.set({ chosen: steps, cursor: steps[steps.length - 1] });
      anchor = steps[0] ?? null;
    },

    fold(id) {
      if (core.state().folds.has(id)) return;
      typing.depart();
      foldTo(new Set([...core.state().folds, core.idNow(id)]));
    },
    unfold(id) {
      const { folds } = core.state();
      if (folds.has(id)) core.set({ folds: new Set([...folds].filter((one) => one !== id)) });
    },
    foldAll(folded) {
      typing.depart();
      const { script, part, folds } = core.state();
      const next = new Set(folds);
      walk(partNamed(script, part), (step) => {
        for (const way of step.ways) next.delete(way.id);
        if (folded && step.ways.length > 0) next.add(step.id);
        else next.delete(step.id);
      });
      foldTo(next);
    },

    remove(ids) {
      typing.depart();
      return removeNow(idsNow(ids));
    },

    duplicate(ids) {
      typing.depart();
      const now = idsNow(ids);
      const drafts = draftsIn(now);
      const steps = now.filter((id) => findStep(core.state().script, id));
      if (steps.length > 0) return core.write(duplicate(core.state().script, steps), { also: (_, made) => ({ chosen: made }) });
      if (drafts.length === 0) {
        core.say("Choose a step first.");
        return false;
      }
      const again = drafts.map((one) => ({ ...one, id: newId(), around: [] }));
      core.note(`${counted(again.length)} duplicated`, { unfinished: [...core.state().unfinished, ...again], chosen: again.map((one) => one.id) });
      return true;
    },

    move(ids, wanted) {
      const place = adding.departTo(wanted);
      const now = idsNow(ids);
      const { script, unfinished } = core.state();
      const drafts = draftsIn(now);
      if (!listsOf(script).has(place.list)) {
        core.say(unfinished.some((one) => one.id === place.list) ? "This block is not finished yet. When it has what it needs, steps can go into it." : "This place is not there any more. Nothing was moved.");
        return false;
      }
      if (drafts.some((one) => one.around.length > 0)) {
        core.say("This block is not finished yet. It can be moved when it is.");
        return false;
      }
      const steps = now.filter((id) => findStep(script, id));
      const moved = (at: Place) => core.state().unfinished.filter((one) => !drafts.some((draft) => draft.id === one.id)).concat(drafts.map((one) => ({ ...one, place: at })));
      if (steps.length === 0) {
        if (drafts.length === 0) return false;
        core.note(`${counted(drafts.length)} moved`, { unfinished: moved(place), chosen: now });
        return true;
      }
      const last = steps[steps.length - 1];
      return core.write(move(script, steps, place), { also: (after) => ({ ...(drafts.length > 0 ? { unfinished: moved(placeAfter(after, last)!) } : {}), chosen: now }) });
    },

    nudge(by) {
      typing.depart();
      const { script, chosen, folds, unfinished } = core.state();
      const steps = rootsOf(script, chosen).map((step) => step.id);
      const [draft, more] = draftsIn(chosen);
      if (draft && steps.length === 0 && !more && draft.around.length === 0) {
        const next = beyond(script, draft.place, by, folds);
        if (next) core.note("1 step moved", { unfinished: unfinished.map((one) => (one === draft ? { ...one, place: next } : one)) });
        return next !== null;
      }
      const place = nudged(script, steps, by, folds);
      return place !== null && core.write(move(script, steps, place));
    },

    async copy(ids) {
      const taken = await copy(ids);
      if (taken) core.act(() => core.say(`${counted(rootsOf(core.state().script, taken.ids).length)} copied`));
      return taken !== null;
    },

    async cut(ids) {
      // Nothing is deleted before the clipboard has it.
      const taken = await copy(ids);
      return taken !== null && core.act(() => {
        typing.depart();
        const { script } = core.state();
        if (copyText(script, taken.ids) !== taken.text) {
          core.say("The step was changed while it was copied. It was not deleted.");
          return false;
        }
        return removeNow(taken.ids);
      });
    },

    async paste(place, given) {
      let text = given;
      if (text === undefined) {
        try {
          text = clipboard ? await clipboard.read() : copied;
        } catch {
          text = copied;
        }
      }
      const pasted = text;
      return core.act(() => {
        let at = place ? adding.departTo(place) : (typing.depart(), null);
        const { script, chosen, part, unfinished } = core.state();
        const last = chosen.at(-1);
        const own = partNamed(script, part).list;
        at ??= (last !== undefined && last !== part ? (placeAfter(script, last) ?? unfinished.find((one) => one.id === last)?.place) : undefined) ?? { list: own.id, at: own.items.length };
        if (pasted.trim() === "") {
          core.say("There is nothing to paste.");
          return false;
        }
        if (pasted !== copied && !isScript(core.ctx(), pasted)) {
          core.say("What was copied is no step of a workflow. Nothing was pasted.");
          return false;
        }
        return core.write(insert(script, at, pasted), { also: (_, made) => ({ chosen: made.filter((id) => findStep(core.state().script, id)) }) });
      });
    },

    openPart(id) {
      typing.depart();
      const { script, part } = core.state();
      if (!script.parts.some((one) => one.id === id)) return false;
      if (id !== part) core.set({ part: id, chosen: [], cursor: null });
      return true;
    },

    removePart(id, lose = false) {
      typing.depart();
      return core.write(removePart(core.state().script, id, { lose }), { drops: true });
    },
  };
}
