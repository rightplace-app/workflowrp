/**
 * What one does with whole steps: choose them, fold them, delete, move, copy them.
 *
 * Each of these first writes what is being typed. Then it goes through one edit of the model and is one
 * entry of "Undo". What the model refuses changes nothing, and the footer says why.
 *
 * The clipboard answers when it wants to. Meanwhile the script may change, and one may go on working. So the
 * place is fixed when the key is pressed, and nothing that was opened since is closed by the answer.
 */
import { copyText, duplicate, insert, move, pasteOver, remove, removePart, removeSection } from "../model/edit.ts";
import { rootsOf } from "../model/edit-lines.ts";
import { applySplices } from "../model/edit-splices.ts";
import { itemOf, placeAfter, placeBefore } from "../model/identity.ts";
import { countWith, doneTo } from "../model/names.ts";
import { findStep, listsOf, walk } from "../model/read.ts";
import type { Edit, Place, Script } from "../model/types.ts";
import type { AddingActions } from "./adding.ts";
import { newId } from "./adding.ts";
import type { Core } from "./core.ts";
import { heldAfterMove, nudgedTo, partedBy, placeAbove, placeBelow, putAmong } from "./drafts.ts";
import { aroundIt, countChosen, exists, nextTo, orderOf, partNamed, partOf } from "./places.ts";
import { isScript } from "./rows.ts";
import type { EditorState, Unfinished } from "./types.ts";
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
  /** A box is being drawn over these. `null`: no more. */
  box(ids: readonly string[] | null): void;
  fold(id: string): void;
  unfold(id: string): void;
  foldAll(folded: boolean): void;
  remove(ids?: readonly string[]): boolean;
  /** Behind each of them, or all at one place. */
  duplicate(ids?: readonly string[], place?: Place): boolean;
  move(ids: readonly string[], place: Place): boolean;
  /** One line up or down, also into a block and out of it. */
  nudge(by: 1 | -1): boolean;
  copy(ids?: readonly string[]): Promise<boolean>;
  cut(ids?: readonly string[]): Promise<boolean>;
  /** Behind the last chosen step, else at the end of the part. */
  paste(place?: Place, text?: string): Promise<boolean>;
  /** Where the chosen steps are, and those go. */
  pasteOver(ids?: readonly string[], text?: string): Promise<boolean>;
  /**
   * Any edit of the model. As a function it gets the script as it is once the typed value is written. One that
   * was worked out before is only written when the script is still the one it was made for.
   */
  apply(edit: Edit | ((script: Script) => Edit), then?: "made" | "same"): boolean;
  openPart(id: string): boolean;
  removePart(id: string, lose?: boolean): boolean;
}

const counted = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);
const leftOut = (count: number): string => (count === 1 ? "1 step that is not finished was left out" : `${count} steps that are not finished were left out`);

/** A copy of these steps at a place. */
export function copyAt(script: Script, steps: readonly string[], place: Place): Edit {
  const edit = insert(script, place, copyText(script, steps));
  return edit.ok ? { ...edit, label: doneTo(script, rootsOf(script, steps), "Copied") } : edit;
}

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
  /** The unfinished steps that stand inside of one of these blocks. */
  const draftsInside = (blocks: readonly string[]): Unfinished[] => {
    const { script, unfinished } = core.state();
    return unfinished.filter((one) => aroundIt(script, unfinished, one.id).some((id) => blocks.includes(id)));
  };
  /** One more sentence behind what the footer says already. */
  const sayAlso = (text: string): void => {
    const { notice } = core.state();
    if (notice) core.set({ notice: { ...notice, text: `${notice.text}. ${text}` } });
  };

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
    // Only one part is in sight. What would be chosen in another one would be deleted without being seen.
    const here = ids.filter((id) => (partOf(script, unfinished, id) ?? part) === part);
    const { chosen } = core.state();
    const isStep = (id: string) => findStep(script, id) !== null || unfinished.some((one) => one.id === id);
    let next = here;
    if (how === "add") next = chosen.includes(target) ? chosen.filter((id) => id !== target) : [...chosen, ...here];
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
    typing.depart();
    const { text } = core.state().script;
    if (typeof edit !== "function" && edit.ok && applySplices(text, edit.splices) !== edit.text) {
      core.say("The script has changed since. Nothing was done, try it again.");
      return false;
    }
    return core.write(edit, { also: (_, made) => (then === "made" && made.length > 0 ? { chosen: made } : {}) });
  };

  const removeNow = (wanted: readonly string[]): boolean => {
    const { script, unfinished } = core.state();
    const ids = wanted.filter((id) => exists(script, unfinished, id));
    const drafts = draftsIn(ids);
    const steps = rootsOf(script, ids).map((step) => step.id);
    if (steps.length === 0 && drafts.length === 0) {
      const [id] = ids;
      if (id !== undefined && itemOf(script, id)?.item.type === "section") return core.write((now) => removeSection(now, id), { also: (after) => ({ chosen: [nextTo(script, [id])].filter((one) => exists(after, [], one)) }) });
      core.say(id === undefined ? "Choose a step first." : "The start stays. A function or an event can be deleted from its menu.");
      return false;
    }
    const without = () => ({ unfinished: core.state().unfinished.filter((one) => !drafts.some((draft) => draft.id === one.id)) });
    if (steps.length > 0) {
      const next = nextTo(script, steps);
      return core.write((now) => remove(now, steps), {
        drops: true, also: () => ({ ...without(), chosen: [next] }),
        ...(drafts.length > 0 ? { label: `Deleted ${counted(countChosen(script, ids))}` } : {}),
      });
    }
    const all = order();
    const at = all.indexOf(drafts[drafts.length - 1].id);
    const left = (id: string) => !ids.includes(id);
    const next = all.slice(at + 1).find(left) ?? all.slice(0, at).findLast(left) ?? core.state().part;
    const name = core.ctx().catalog.byId.get(drafts[0].entry)?.name ?? "Step";
    core.note(`Deleted ${drafts.length === 1 ? `“${name}”` : counted(drafts.length)}`, { ...without(), chosen: [next] });
    return true;
  };

  /** To a place of the script as it is now. */
  const moveTo = (now: readonly string[], place: Place): boolean => {
    const { script, unfinished } = core.state();
    if (core.isLocked()) return false;
    // A block that is not in the script yet goes there by the steps it stands round.
    const steps = rootsOf(script, [...now, ...draftsIn(now).flatMap((one) => one.around)]).map((step) => step.id);
    // One that stands in a block that is moved goes with it anyway, and stays in it.
    const inside = draftsInside(steps);
    const drafts = draftsIn(now).filter((one) => one.around.length === 0 && !inside.includes(one));
    if (!listsOf(script).has(place.list)) {
      core.say(unfinished.some((one) => one.id === place.list) ? "This block is not finished yet. When it has what it needs, steps can go into it." : "This place is not there any more. Nothing was moved.");
      return false;
    }
    if (steps.length === 0) {
      if (drafts.length === 0) return false;
      core.note(`Moved ${counted(drafts.length)}`, { unfinished: putAmong(unfinished, drafts.map((one) => ({ ...one, place })), place.before), chosen: [...now] });
      return true;
    }
    // An unfinished step stays behind the step it stood behind, among those that are moved.
    const reading = orderOf(script, partOf(script, unfinished, steps[0]) ?? core.state().part, new Set(), unfinished);
    const ahead = new Map(drafts.map((draft) => [draft.id, steps.findLast((id) => reading.indexOf(id) >= 0 && reading.indexOf(id) < reading.indexOf(draft.id))]));
    const placeOf = (after: Script) => (draft: Unfinished): Place => {
      const id = ahead.get(draft.id);
      return (id === undefined ? placeBefore(after, steps[0]) : placeAfter(after, id))!;
    };
    const also = (after: Script): Partial<EditorState> => {
      const parted = partedBy(steps, after, place, unfinished.filter((one) => !drafts.includes(one)), core.state().unfinished);
      const held = parted.map((one) => {
        const around = heldAfterMove(script, after, place, steps, unfinished.find((other) => other.id === one.id) ?? one);
        return isSameList(around, one.around) ? one : { ...one, around };
      });
      const all = held.every((one, index) => one === parted[index]) ? parted : held;
      return { unfinished: drafts.length === 0 ? all : putAmong(all, drafts.map((one) => ({ ...one, place: placeOf(after)(one) })), place.before), chosen: [...now] };
    };
    return core.write((now) => move(now, steps, place), { also, went: steps });
  };

  interface Taken { steps: string[]; text: string; left: number; chosen: readonly string[] }

  /** Puts steps on the clipboard. What is not finished is no step of the script yet, so it can not go along. */
  const take = async (ids: readonly string[] | undefined, isCut = false): Promise<Taken | null> => {
    const taken = core.act((): Taken | null => {
      typing.depart();
      if (isCut && core.isLocked()) return null;
      const { script, chosen } = core.state();
      const now = idsNow(ids);
      const steps = rootsOf(script, now).map((step) => step.id);
      const text = copyText(script, steps);
      const left = new Set([...draftsIn(now), ...draftsInside(steps)]).size;
      if (text !== "") return { steps, text, left, chosen };
      core.say(left > 0 ? "This step is not finished yet. It can be copied when it is." : "Choose a step first.");
      return null;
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

  const isSameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((one, index) => one === b[index]);

  /** Deletes what the clipboard has now, and nothing else. */
  const removeTaken = ({ steps, text, left, chosen: before }: Taken): boolean => {
    const { script, typing: open, chosen, unfinished } = core.state();
    if (core.isLocked()) return false;
    if (copyText(script, steps) !== text) {
      core.say("The step was changed while it was copied. It was not deleted.");
      return false;
    }
    const isIn = (id: string) => steps.includes(id) || aroundIt(script, unfinished, id).some((up) => steps.includes(up));
    if (open && !open.fresh && isIn(open.at.step)) {
      core.say("Something is being typed into this step. It was copied, but not deleted.");
      return false;
    }
    // Whoever went elsewhere in the meantime stays there.
    const isHere = isSameList(before, chosen) ? !open || isIn(open.at.step) : chosen.length > 0 && chosen.every(isIn);
    const next = nextTo(script, steps);
    const done = core.write((now) => remove(now, steps), { label: doneTo(script, rootsOf(script, steps), "Cut"), also: () => (isHere ? { chosen: [next] } : {}) });
    if (done && left > 0) sayAlso(leftOut(left));
    return done;
  };

  /** Where something that is pasted goes: behind the last chosen step, else to the end of the part. */
  const placeToPaste = (): Place => {
    const { script, chosen, part, unfinished } = core.state();
    const last = chosen.at(-1);
    const own = partNamed(script, part).list;
    return (last !== undefined && last !== part ? placeBelow(script, unfinished, last) : null) ?? { list: own.id, at: own.items.length };
  };

  /** What is on the clipboard. When the system does not say it, what was copied here last. */
  const clip = async (given: string | undefined): Promise<string> => {
    if (given !== undefined) return given;
    try {
      return clipboard ? await clipboard.read() : copied;
    } catch {
      return copied;
    }
  };
  /** Whether it can go into the script; if not, the footer says why. */
  const canPaste = (text: string): boolean => {
    if (core.isLocked()) return false;
    if (text.trim() === "") core.say("There is nothing to paste.");
    else if (text !== copied && !isScript(core.ctx(), text)) core.say("What was copied is no step of a workflow. Nothing was pasted.");
    else return true;
    return false;
  };
  /** Whoever went elsewhere while the clipboard was asked stays there. */
  const stayed = (pressed: { chosen: readonly string[]; part: string }): boolean => {
    const { chosen, part, typing: open, adding: card } = core.state();
    return part === pressed.part && isSameList(chosen, pressed.chosen) && !open && !card;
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

    box(ids) {
      const { boxed } = core.state();
      if (ids === boxed || (ids && boxed && isSameList(ids, boxed))) return;
      core.set({ boxed: ids });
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

    duplicate(ids, wanted) {
      const place = wanted ? adding.departTo(wanted) : (typing.depart(), undefined);
      const now = idsNow(ids);
      const drafts = draftsIn(now);
      const { script, unfinished } = core.state();
      const steps = rootsOf(script, now).map((step) => step.id);
      if (steps.length > 0) {
        const left = new Set([...drafts, ...draftsInside(steps)]).size;
        const done = core.write((now) => (place ? copyAt(now, steps, place) : duplicate(now, steps)), {
          also: (after, made) => ({ ...(place ? { unfinished: partedBy(made, after, place, unfinished, core.state().unfinished) } : {}), chosen: made }),
        });
        if (done && left > 0) sayAlso(leftOut(left));
        return done;
      }
      if (drafts.length === 0) {
        core.say("Choose a step first.");
        return false;
      }
      const again = drafts.map((one) => ({ ...one, id: newId(), around: [], ...(place ? { place } : {}) }));
      const next = drafts.map((one) => placeBelow(script, unfinished, one.id)?.before);
      core.note(`${place ? "Copied" : "Duplicated"} ${counted(again.length)}`, {
        unfinished: place ? putAmong(unfinished, again, place.before) : again.reduce((all, one, index) => putAmong(all, [one], next[index]), unfinished), chosen: again.map((one) => one.id),
      });
      return true;
    },

    move(ids, wanted) {
      const place = adding.departTo(wanted);
      return moveTo(idsNow(ids), place);
    },

    nudge(by) {
      typing.depart();
      const { script, chosen, folds, unfinished } = core.state();
      const place = nudgedTo(script, unfinished, chosen, by, folds);
      return place !== null && moveTo(chosen, place);
    },

    async copy(ids) {
      const taken = await take(ids);
      if (taken) core.act(() => core.say(`${counted(countWith(rootsOf(core.state().script, taken.steps)))} copied${taken.left > 0 ? `. ${leftOut(taken.left)}` : ""}`));
      return taken !== null;
    },

    async cut(ids) {
      // Nothing is deleted before the clipboard has it.
      const taken = await take(ids, true);
      return taken !== null && core.act(() => removeTaken(taken));
    },

    async paste(place, given) {
      const pressed = core.act(() => {
        const at = place ? adding.departTo(place) : (typing.depart(), placeToPaste());
        return { pin: core.pin(at), chosen: core.state().chosen, part: core.state().part };
      });
      const text = await clip(given);
      return core.act(() => {
        const at = pressed.pin.free();
        const isHere = stayed(pressed);
        const { unfinished } = core.state();
        return canPaste(text) && core.write((script) => insert(script, at, text), {
          also: (after, made) => ({ unfinished: partedBy(made, after, at, unfinished, core.state().unfinished), ...(isHere ? { chosen: made.filter((id) => findStep(after, id)) } : {}) }),
        });
      });
    },

    async pasteOver(ids, given) {
      const pressed = core.act(() => {
        typing.depart();
        const { script, chosen, part } = core.state();
        const now = idsNow(ids);
        const [steps, drafts] = [rootsOf(script, now).map((step) => step.id), draftsIn(now).map((one) => one.id)];
        if (steps.length + drafts.length === 0) core.say("Choose the step first in whose place it is to go.");
        else if (steps.length === 0 && draftsIn(drafts).some((one) => one.around.length > 0)) core.say("This block is not finished yet. Nothing was pasted.");
        else return { steps, drafts, chosen, part, was: copyText(script, steps) };
        return null;
      });
      if (!pressed) return false;
      const text = await clip(given);
      return core.act(() => {
        const { script } = core.state();
        const isHere = stayed(pressed);
        if (!canPaste(text)) return false;
        const drafts = draftsIn(pressed.drafts.map(core.idNow));
        if (copyText(script, pressed.steps) !== pressed.was || drafts.length < pressed.drafts.length) {
          core.say("The step was changed in the meantime. Nothing was pasted.");
          return false;
        }
        const { steps } = pressed;
        const { unfinished } = core.state();
        // Without a step of the script it goes where the first of the unfinished ones stands.
        const place = steps.length > 0 ? null : placeAbove(script, unfinished, drafts[0].id)!;
        const edit = place ? insert(script, place, text) : pasteOver(script, steps, text);
        if (edit.ok && edit.text === script.text && drafts.length === 0) {
          core.say("The same stands there already. Nothing was changed.");
          return false;
        }
        const also = (after: Script, made: string[]) => {
          const { unfinished: now } = core.state();
          return {
            unfinished: (place ? partedBy(made, after, place, unfinished, now) : now).filter((one) => !drafts.some((draft) => draft.id === one.id)),
            ...(isHere ? { chosen: made.filter((id) => findStep(after, id)) } : {}),
          };
        };
        return core.write(edit, { drops: place === null, also });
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
      return core.write((script) => removePart(script, id, { lose }), { drops: true });
    },
  };
}
