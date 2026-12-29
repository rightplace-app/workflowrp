/**
 * The keys that do something with the chosen steps. They mean the same wherever steps are chosen, so they
 * stand here once and not in each place. Whoever calls this makes sure that the focus is on the steps and
 * not in a field: there Delete takes a letter away, not a step. Which key is which, `canvas/keys.ts` says.
 */
import { readingOrder } from "../layout/order.ts";
import { findStep, placeOfStep, stepsOf } from "../model/read.ts";
import type { StepPlace } from "../model/read.ts";
import { placeNext } from "../state/drafts.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { isMac, stepKeyOf } from "./canvas/keys.ts";
import type { Pressed } from "./canvas/keys.ts";

/** What a press means, or null when it is none of these keys. */
export function stepKey(editor: CanvasEditor, event: Pressed, mac = isMac): (() => void) | null {
  const state = editor.get();
  const { chosen, cursor, folds, script } = state;
  const toEnd = (at: 0 | -1, how: "only" | "range") => {
    const part = script.parts.find((one) => one.id === state.part);
    const all = part ? readingOrder(part, folds, state.unfinished) : [];
    // The first step, not the card or the heading above it. Without a step there is the card.
    const steps = all.filter((one) => findStep(script, one) !== null || state.unfinished.some((draft) => draft.id === one));
    const id = steps.at(at) ?? all.at(at);
    return id === undefined ? null : () => editor.choose(id, how);
  };
  const id = stepKeyOf(event, mac);
  switch (id) {
    case null: return null;
    case "next": return () => editor.chooseNext();
    case "previous": return () => editor.choosePrevious();
    case "nextTo": return () => editor.chooseNext("range");
    case "previousTo": return () => editor.choosePrevious("range");
    case "first": return toEnd(0, "only");
    case "last": return toEnd(-1, "only");
    case "firstTo": return toEnd(0, "range");
    case "lastTo": return toEnd(-1, "range");
    // As in every tree: the arrow closes what is open first, and then goes out of it.
    case "back": {
      if (cursor === null) return null;
      const at = placeOfStep(script, cursor);
      if ((at?.step.ways.length ?? 0) > 0 && !folds.has(cursor)) return () => editor.fold(cursor);
      return () => void (at?.up && editor.choose(at.up.id));
    }
    case "into": {
      if (cursor === null) return null;
      const at = placeOfStep(script, cursor);
      if (!at || at.step.ways.length === 0) {
        const next = at && inNextWay(at, folds);
        return () => void (next && editor.choose(next));
      }
      if (folds.has(cursor)) return () => editor.unfold(cursor);
      // In a block with nothing in it there is only the place for its first step.
      const place = placeNext(script, state.unfinished, cursor, folds);
      const isInside = place !== null && at.step.ways[0].list.id === place.list && at.step.ways.every((way) => stepsOf(way.list).length === 0);
      return () => void (isInside ? editor.openAdd(place) : editor.chooseNext());
    }
    case "all": return () => editor.chooseAll();
    case "copy": return () => void editor.copy();
    case "cut": return () => void editor.cut();
    case "paste": return () => void editor.paste();
    case "pasteOver": return chosen.length === 0 ? null : () => void editor.pasteOver();
    case "up": return () => void editor.nudge(-1);
    case "down": return () => void editor.nudge(1);
    case "duplicate": return () => void editor.duplicate();
    case "remove": return chosen.length === 0 ? null : () => void editor.remove();
    case "none": return chosen.length === 0 ? null : () => editor.choose(null);
  }
}

/** The first step of the next way of the same block that has one, as "Otherwise" beside "Then". */
function inNextWay({ list, up }: StepPlace, folds: ReadonlySet<string>): string | null {
  const ways = up?.ways ?? [];
  const at = ways.findIndex((way) => way.list.id === list.id);
  const next = ways.slice(at + 1).find((way) => !folds.has(way.id) && stepsOf(way.list).length > 0);
  return next ? stepsOf(next.list)[0].id : null;
}
