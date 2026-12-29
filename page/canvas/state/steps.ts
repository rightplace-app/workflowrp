/**
 * What one does with whole steps: choose them, fold them, delete, move, copy them.
 *
 * Each of these first writes what is being typed. Then it goes through one edit of the model and is one
 * entry of "Undo". What the model refuses changes nothing, and the footer says why.
 *
 * The clipboard answers when it wants to. Meanwhile the script may change, and one may go on working. So the
 * place is fixed when the key is pressed, and nothing that was opened since is closed by the answer.
 */
import { copyText, duplicate, insert, move, remove, removePart, removeSection } from "../model/edit.ts";
import { rootsOf } from "../model/edit-lines.ts";
import { applySplices } from "../model/edit-splices.ts";
import { itemOf, placeAfter, placeBefore } from "../model/identity.ts";
import { findStep, listsOf, walk } from "../model/read.ts";
import type { Edit, Place, Script } from "../model/types.ts";
import type { AddingActions } from "./adding.ts";
import { newId } from "./adding.ts";
import type { Core } from "./core.ts";
import { aroundIt, beyond, exists, nextTo, nudged, orderOf, partNamed, partOf } from "./places.ts";
import { isScript } from "./rows.ts";
import type { Unfinished } from "./types.ts";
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
        ...(drafts.length > 0 ? { label: `${counted(steps.length + drafts.length)} deleted` } : {}),
      });
    }
    const all = order();
    const at = all.indexOf(drafts[drafts.length - 1].id);
    const left = (id: string) => !ids.includes(id);
    const next = all.slice(at + 1).find(left) ?? all.slice(0, at).findLast(left) ?? core.state().part;
    const name = core.ctx().catalog.byId.get(drafts[0].entry)?.name ?? "Step";
    core.note(drafts.length === 1 ? `${name} deleted` : `${counted(drafts.length)} deleted`, { ...without(), chosen: [next] });
    return true;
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
    const done = core.write((now) => remove(now, steps), { also: () => (isHere ? { chosen: [next] } : {}) });
    if (done && left > 0) sayAlso(leftOut(left));
    return done;
  };

  /** Where something that is pasted goes: behind the last chosen step, else to the end of the part. */
  const placeToPaste = (): Place => {
    const { script, chosen, part, unfinished } = core.state();
    const last = chosen.at(-1);
    const own = partNamed(script, part).list;
    return (last !== undefined && last !== part ? (placeAfter(script, last) ?? unfinished.find((one) => one.id === last)?.place) : undefined) ?? { list: own.id, at: own.items.length };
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
      const steps = rootsOf(core.state().script, now).map((step) => step.id);
      if (steps.length > 0) {
        const left = new Set([...drafts, ...draftsInside(steps)]).size;
        const done = core.write((script) => duplicate(script, steps), { also: (_, made) => ({ chosen: made }) });
        if (done && left > 0) sayAlso(leftOut(left));
        return done;
      }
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
      if (core.isLocked()) return false;
      const steps = rootsOf(script, now).map((step) => step.id);
      // One that stands in a block that is moved goes with it anyway, and stays in it.
      const inside = draftsInside(steps);
      const drafts = draftsIn(now).filter((one) => !inside.includes(one));
      if (!listsOf(script).has(place.list)) {
        core.say(unfinished.some((one) => one.id === place.list) ? "This block is not finished yet. When it has what it needs, steps can go into it." : "This place is not there any more. Nothing was moved.");
        return false;
      }
      if (drafts.some((one) => one.around.length > 0)) {
        core.say("This block is not finished yet. It can be moved when it is.");
        return false;
      }
      const moved = (placeOf: (draft: Unfinished) => Place) => core.state().unfinished.filter((one) => !drafts.some((draft) => draft.id === one.id)).concat(drafts.map((one) => ({ ...one, place: placeOf(one) })));
      if (steps.length === 0) {
        if (drafts.length === 0) return false;
        core.note(`${counted(drafts.length)} moved`, { unfinished: moved(() => place), chosen: now });
        return true;
      }
      // An unfinished step stays behind the step it stood behind, among those that are moved.
      const reading = orderOf(script, partOf(script, unfinished, steps[0]) ?? core.state().part, new Set(), unfinished);
      const ahead = new Map(drafts.map((draft) => [draft.id, steps.findLast((id) => reading.indexOf(id) >= 0 && reading.indexOf(id) < reading.indexOf(draft.id))]));
      const placeOf = (after: Script) => (draft: Unfinished): Place => {
        const id = ahead.get(draft.id);
        return (id === undefined ? placeBefore(after, steps[0]) : placeAfter(after, id))!;
      };
      return core.write((now) => move(now, steps, place), { also: (after) => ({ ...(drafts.length > 0 ? { unfinished: moved(placeOf(after)) } : {}), chosen: now }) });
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
      if (core.isLocked()) return false;
      const place = nudged(script, steps, by, folds);
      return place !== null && core.write((now) => move(now, steps, place));
    },

    async copy(ids) {
      const taken = await take(ids);
      if (taken) core.act(() => core.say(`${counted(taken.steps.length)} copied${taken.left > 0 ? `. ${leftOut(taken.left)}` : ""}`));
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
        const at = pressed.pin.free();
        const { chosen, part, typing: open, adding: card } = core.state();
        // Whoever went elsewhere in the meantime stays there.
        const isHere = part === pressed.part && isSameList(chosen, pressed.chosen) && !open && !card;
        if (core.isLocked()) return false;
        if (pasted.trim() === "") {
          core.say("There is nothing to paste.");
          return false;
        }
        if (pasted !== copied && !isScript(core.ctx(), pasted)) {
          core.say("What was copied is no step of a workflow. Nothing was pasted.");
          return false;
        }
        return core.write((script) => insert(script, at, pasted), { also: (after, made) => (isHere ? { chosen: made.filter((id) => findStep(after, id)) } : {}) });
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
