/**
 * New steps: the card in which one is written, and the steps that are not finished.
 *
 * A step that still needs a value would stop the whole workflow, so it is not in the script yet. It has
 * its place there, holds on to it, and is written with the last value it needs. "Put into" is the same:
 * the steps stay in the script as they were until the condition around them is there.
 */
import type { CatalogStep } from "../model/catalog.ts";
import { insert, purposeOf } from "../model/edit.ts";
import { rootsOf } from "../model/edit-lines.ts";
import { placeAfter, placeBefore } from "../model/identity.ts";
import { findStep, listsOf } from "../model/read.ts";
import type { Place, Script } from "../model/types.ts";
import { filled, resultFor, valuesFor } from "./beginning.ts";
import type { Core } from "./core.ts";
import { draftsAt, partedBy, placeBelow, putAmong } from "./drafts.ts";
import { nextGap } from "./fields.ts";
import { exists, hold } from "./places.ts";
import type { AddRow } from "./rows.ts";
import { canWrap, finishEdit, missingIn, refusedIn, whyRefused } from "./statement.ts";
import type { PutKind } from "./statement.ts";
import type { EditorState, Unfinished, Unsaved } from "./types.ts";
import type { Drafts, TypingActions } from "./typing.ts";
import { editOf, heldAt, isSame, SAID, shown, statementOf } from "./values.ts";
import { stoodOf, waitingId } from "./waiting.ts";

let last = 0;
/** Never the id of a step: those begin with "s" and "n". */
export const newId = (): string => `u${++last}`;

export interface AddingActions extends Drafts {
  openAdd(place: Place, text?: string): boolean;
  typeAdd(text: string): void;
  /** What stands in the card can not run: says why there and in the footer, and leaves it as it is. */
  refuseAdd(why: string): void;
  /** Takes a row of the list, by its number, or a step of the catalog by its id. `more`: and opens the next line. */
  pick(what?: string | number, then?: "fill" | "more"): boolean;
  closeAdd(): boolean;
  /** The cursor goes into the first value that a step still needs. */
  startGap(id: string, where?: "card" | "panel"): boolean;
  /** Writes what was typed, and tells where a place is after that. */
  departTo(place: Place): Place;
  /** Puts steps into a block or into a new function. What that still needs is asked for, and until then the steps stay as they are. */
  wrap(kind: PutKind, ids: readonly string[]): boolean;
}

/** `typing` is asked for when it is needed: the two know each other. */
export function addingActions(core: Core, typing: () => TypingActions): AddingActions {
  /** What was chosen before the card was opened. Undo goes back to it, and not to the card. */
  let earlier: string[] = [];

  const chosenEarlier = (): string[] => earlier.map((id) => core.idNow(id)).filter((id) => exists(core.state().script, core.state().unfinished, id));

  const draftOf = (id: string): Unfinished | undefined => core.state().unfinished.find((one) => one.id === id);
  const entryOf = (draft: Unfinished): CatalogStep | undefined => core.ctx().catalog.byId.get(draft.entry);

  const startGap = (id: string, where: "card" | "panel" = "card"): boolean => {
    const at = nextGap(core.desk(), id);
    return at !== null && typing().begin(at, where);
  };
  const others = (id: string): Unfinished[] => core.state().unfinished.filter((one) => one.id !== id);

  /** The state when a step came into the script: it takes the place of the unfinished one everywhere. */
  const arrived = (draft: Unfinished, key: string, after: Script, id: string | undefined): Partial<EditorState> => {
    const { unfinished, unsaved, chosen, part } = core.state();
    const index = unfinished.findIndex((one) => one.id === draft.id);
    const rest = unfinished.filter((one) => one.id !== draft.id);
    if (id === undefined) return { unfinished: rest };
    if (index >= 0) core.turn(draft.id, id);
    // The first words of a script are on the first card, so that is what one sees chosen.
    if (purposeOf(after)?.id === id) return { unfinished: rest, chosen: [after.parts[0].id] };
    // Those that stood below it at the same place stand below it now, too. Of a block round steps they all stand above.
    const next = index >= 0 ? unfinished[index + 1]?.id : draft.place.before;
    const below = next === undefined || draft.around.length > 0 ? [] : unfinished.slice(unfinished.findIndex((one) => one.id === next));
    const [here, behind] = [draftsAt(unfinished, placeBefore(after, id)!), placeAfter(after, id)!];
    const isPart = after.parts.some((one) => one.id === id);
    const opened = isPart ? after.parts.find((one) => one.id === id && id !== part) : undefined;
    if (opened) earlier = [id];
    // What waits in another field of it belongs to the statement that is there now, and that nobody else wrote.
    const desk = { ctx: core.ctx(), unfinished: rest };
    return {
      unfinished: rest.map((one) => (here.includes(one) && below.includes(one) ? { ...one, place: behind } : one)),
      unsaved: unsaved.flatMap((one) => {
        if (one.at.step !== draft.id) return [one];
        const at = { ...one.at, step: id };
        const { now: _now, ...others } = one;
        return one.at.key === key ? [] : [{ ...others, at, statement: statementOf(desk, at) ?? "", stood: stoodOf(desk, at) }];
      }),
      chosen: index < 0 ? [id] : chosen.map((one) => (one === draft.id ? id : one)),
      // A new function opens at once, for its steps are not on this page, and asks for the first one.
      ...(opened ? { part: id, chosen: [id], adding: { place: { list: opened.list.id, at: 0 }, text: "", row: 0 } } : {}),
    };
  };

  /** Puts a finished step into the script. The reason when that can not be. `key` is the value that was the last one. */
  const finish = (draft: Unfinished, key = ""): string | null => {
    const edit = finishEdit(core.ctx(), draft);
    if (!edit.ok) return edit.why;
    core.write(edit, {
      at: { step: draft.id, key },
      // Of steps that went into a function one still sees the step that calls it, and stays there.
      also: (after, made) => arrived(draft, key, after, draft.around.length > 0 ? (made.find((id) => !after.parts.some((part) => part.id === id)) ?? made[0]) : made[0]),
    });
    // What was said about it stands above the step, so the step comes first. It is one thing to take back all the same.
    for (const about of SAID) {
      const text = draft.values[about];
      if (text) core.write((script) => editOf({ ...core.ctx(), script }, { step: core.idNow(draft.id), key: about }, text), { joined: true, label: edit.label });
    }
    return null;
  };

  const fill = (id: string, key: string, text: string | null): string | null => {
    const draft = draftOf(id);
    const entry = draft && entryOf(draft);
    if (!draft || !entry) return "This step is not known any more. Nothing was changed.";
    const next = filled(entry, draft, key, text, core.ctx().script, others(id));
    const { values } = next;
    // What can never stand there is said at once, and at its own field.
    const why = whyRefused(entry, values, key);
    if (why !== null) return why;
    if (missingIn(entry, values).length > 0) {
      core.note(text === null ? `Value removed from ${entry.name}` : `Value of ${entry.name} filled in`, {
        unfinished: core.state().unfinished.map((one) => (one.id === id ? next : one)),
      }, { at: { step: id, key } });
      return null;
    }
    if (core.isLocked()) return "The script can not be read right now. When it is repaired, press Enter here again.";
    const { ready, aside } = withoutRefused(entry, next, key);
    const { unsaved } = core.state();
    if (aside.length > 0) core.set({ unsaved: [...unsaved.filter((one) => !aside.some((other) => isSame(one.at, other.at))), ...aside] });
    const refused = finish(ready, key);
    if (refused !== null) core.set({ unsaved });
    return refused;
  };

  /** Another value can not be written as things are now. It waits at its own field with the reason, and the step goes on without it. */
  const withoutRefused = (entry: CatalogStep, draft: Unfinished, own: string): { ready: Unfinished; aside: Unsaved[] } => {
    let ready = draft;
    const aside: Unsaved[] = [];
    for (;;) {
      const refused = refusedIn(entry, ready);
      if (!refused || refused.key === own) return { ready, aside };
      const { [refused.key]: _gone, ...values } = ready.values;
      const next = refused.key === "result" ? { ...ready, result: null } : { ...ready, values };
      const at = { step: draft.id, key: refused.key };
      const held = heldAt({ ctx: core.ctx(), unfinished: [ready] }, at);
      if (!held || held.text === "" || missingIn(entry, next.values).length > 0) return { ready, aside };
      ready = next;
      aside.push({ at, text: shown(held), why: refused.why, was: "", statement: "", id: waitingId() });
    }
  };

  /** A step from the catalog, at a place. */
  const start = (entry: CatalogStep, place: Place, then: "fill" | "more"): boolean => {
    const { script } = core.state();
    if (entry.adds === "note") {
      const items = listsOf(script).get(place.list)?.list.items ?? [];
      const step = [items[place.at], items[place.at - 1]].find((item) => item?.type === "step");
      if (step) return typing().begin({ step: step.id, key: "note" }, "panel");
      core.say("A note belongs to a step, and there is none here yet. A heading can stand alone.");
      return false;
    }
    const values = valuesFor(entry.id, script);
    const draft: Unfinished = { id: newId(), place, entry: entry.id, values, result: resultFor(entry, values, script, core.state().unfinished), around: [] };
    if (missingIn(entry, values).length === 0) {
      const why = finish(draft);
      if (why !== null) {
        core.say(why);
        return false;
      }
    } else core.note(`Added “${entry.name}”`, { unfinished: putAmong(core.state().unfinished, [draft], place.before), chosen: [draft.id] });
    const [id] = core.state().chosen;
    if (then === "more") {
      const next = placeBelow(core.state().script, core.state().unfinished, id);
      if (next) return openAdd(next);
    } else startGap(id);
    return true;
  };

  const departTo = (place: Place): Place => {
    const { script, typing: typed, unfinished } = core.state();
    const draft = unfinished.find((one) => one.id === typed?.at.step);
    typing().depart();
    const { script: now } = core.state();
    if (now === script) return place;
    const id = draft && core.idNow(draft.id);
    // The step one was typing in is in the script now. What was below it stays below it.
    const isBeside = id !== undefined && id !== draft?.id && draft?.place.list === place.list && draft.place.at === place.at;
    if (!isBeside) return hold(script, place, now);
    const isAbove = place.before !== undefined && unfinished.findIndex((one) => one.id === place.before) <= unfinished.indexOf(draft!);
    const beside = isAbove ? placeBefore(now, id) : placeAfter(now, id);
    return { ...beside!, ...(place.before === undefined || place.before === draft!.id ? {} : { before: place.before }) };
  };

  const openAdd = (wanted: Place, text = ""): boolean => {
    // From one card to another one it is still what was chosen before the first.
    const isOpen = core.state().adding !== null;
    const place = departTo(wanted);
    if (core.isLocked()) return false;
    const block = draftOf(core.idNow(place.list));
    if (block) {
      startGap(block.id);
      core.say("This block is not finished yet. When it has what it needs, steps can go into it.");
      return false;
    }
    const known = listsOf(core.state().script).get(place.list);
    if (!known || place.at < 0 || place.at > known.list.items.length) {
      core.say("This place is not there any more. Nothing was added.");
      return false;
    }
    const { chosen, begun } = core.state();
    const isHere = (one: { place: Place }) => one.place.list === place.list && one.place.at === place.at;
    if (!isOpen || chosen.length > 0) earlier = chosen;
    // Somebody was writing here and went elsewhere: it goes on.
    core.set({ adding: { place, text: text || (begun.find(isHere)?.text ?? ""), row: 0 }, begun: begun.filter((one) => !isHere(one)), chosen: [], part: known.part.id });
    return true;
  };

  const openBelow = (id: string): boolean => {
    const { script, unfinished } = core.state();
    const [way] = findStep(script, id)?.ways ?? [];
    const place = way && way.list.items.length === 0 ? { list: way.list.id, at: 0 } : placeBelow(script, unfinished, id);
    return place !== null && openAdd(place);
  };

  return {
    fill, openAdd, openBelow, departTo, startGap,

    typeAdd(text) {
      const { adding } = core.state();
      if (adding) core.set({ adding: { place: adding.place, text, row: 0 } });
    },

    refuseAdd(why) {
      const { adding } = core.state();
      if (!adding) return;
      core.set({ adding: { ...adding, why } });
      core.say(why);
    },

    pick(what, then = "fill") {
      const { adding } = core.state();
      if (!adding || core.isLocked()) return false;
      const rows = typing().addRows();
      const entry = typeof what === "string" ? core.ctx().catalog.byId.get(what) : undefined;
      const row: AddRow | undefined = entry ? { kind: "step", entry } : typeof what === "string" ? undefined : rows[what ?? adding.row];
      if (!row) {
        core.say(`Nothing is called "${typeof what === "string" ? what : adding.text.trim()}".`);
        return false;
      }
      core.set({ adding: null, chosen: chosenEarlier() });
      if (row.kind === "step") return start(row.entry, adding.place, then);
      const { place } = adding;
      const was = core.state().unfinished;
      const done = core.write((script) => insert(script, place, row.text), { also: (after, made) => ({ unfinished: partedBy(made, after, place, was, core.state().unfinished), chosen: made }) });
      const next = then === "more" && done ? placeBelow(core.state().script, core.state().unfinished, core.state().chosen.at(-1) ?? "") : null;
      return next ? openAdd(next) : done;
    },

    closeAdd() {
      if (!core.state().adding) return false;
      core.set({ adding: null, chosen: chosenEarlier() });
      return true;
    },

    wrap(kind, ids) {
      const ctx = core.ctx();
      const entry = ctx.catalog.byId.get(kind);
      if (core.isLocked() || !entry) return false;
      if (ids.some((id) => draftOf(id))) {
        core.say("Finish the step first. Then it can go into a block.");
        return false;
      }
      const roots = rootsOf(ctx.script, ids).map((step) => step.id);
      const trial = canWrap(ctx, roots, kind);
      if (!trial.ok) {
        core.say(trial.why);
        return false;
      }
      const place = placeBefore(ctx.script, roots[0])!;
      const values = valuesFor(kind, ctx.script);
      const draft: Unfinished = { id: newId(), place, entry: kind, values, result: null, around: roots };
      if (missingIn(entry, values).length === 0) {
        const why = finish(draft);
        if (why !== null) core.say(why);
        return why === null;
      }
      const { label } = trial;
      core.note(kind === "def" ? label.replace(/ into .*$/s, " into a new function") : label, { unfinished: putAmong(core.state().unfinished, [draft]), chosen: [draft.id] });
      startGap(draft.id);
      return true;
    },
  };
}
