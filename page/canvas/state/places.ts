/**
 * Where things stand and where they go: the order in which one reads, the step that is chosen when
 * another one is deleted, the place above or below for the keys, and places that hold on to their
 * neighbours when the script changes under them.
 */
import { readingOrder } from "../layout/order.ts";
import { rootsOf } from "../model/edit-lines.ts";
import { holdPlace, itemOf, placeBefore } from "../model/identity.ts";
import { countWith } from "../model/names.ts";
import { findStep, listsOf, placeOfStep } from "../model/read.ts";
import type { Item, Part, Place, Script, Step } from "../model/types.ts";
import type { Unfinished } from "./types.ts";

export const partNamed = (script: Script, id: string): Part => script.parts.find((part) => part.id === id) ?? script.parts[0];

/** Every id that can be reached with the keys, from top to bottom: the start card first. */
export const orderOf = (script: Script, part: string, folds: ReadonlySet<string>, unfinished: readonly Unfinished[]): string[] => readingOrder(partNamed(script, part), folds, unfinished);

/** How many steps are chosen, those inside of a chosen block too: so many the bar says, and so many are deleted. Unfinished ones count as well. */
export const countChosen = (script: Script, chosen: readonly string[]): number =>
  countWith(rootsOf(script, chosen)) + chosen.filter((id) => findStep(script, id) === null).length;

/** Whether something with this id is there: a step, a heading, a part, or an unfinished step. */
export const exists = (script: Script, unfinished: readonly Unfinished[], id: string): boolean =>
  findStep(script, id) !== null || unfinished.some((one) => one.id === id) || script.parts.some((part) => part.id === id) || itemOf(script, id)?.item.type === "section";

/** The part in which it stands; `null` when it is nowhere. */
export function partOf(script: Script, unfinished: readonly Unfinished[], id: string): string | null {
  if (script.parts.some((part) => part.id === id)) return id;
  const step = placeOfStep(script, id);
  if (step) return step.part.id;
  const list = unfinished.find((one) => one.id === id)?.place.list ?? itemOf(script, id)?.list.id;
  return (list !== undefined && listsOf(script).get(list)?.part.id) || null;
}

/** The blocks and ways around it, from the inside out. While one of them is folded it can not be seen. */
export function aroundIt(script: Script, unfinished: readonly Unfinished[], id: string): string[] {
  const found: string[] = [];
  let list = placeOfStep(script, id)?.list.id ?? unfinished.find((one) => one.id === id)?.place.list ?? itemOf(script, id)?.list.id;
  while (list !== undefined) {
    const { up, way } = listsOf(script).get(list) ?? { up: null, way: null };
    if (!up) break;
    if (way && up.ways.length > 1) found.push(way.id);
    found.push(up.id);
    list = placeOfStep(script, up.id)?.list.id;
  }
  return found;
}

const isStep = (item: Item | undefined): item is Step => item?.type === "step";

/** What is chosen when these are deleted: the next step of the list, else the one before, else the block around them, else the start card. */
export function nextTo(script: Script, ids: readonly string[]): string {
  const gone = new Set(ids);
  // A step inside a deleted block goes with it. What counts is where the block stood.
  const places = ids.filter((id) => !aroundIt(script, [], id).some((up) => gone.has(up))).flatMap((id) => itemOf(script, id) ?? []);
  const last = places.at(-1);
  if (!last) return "main";
  const { items, id } = last.list;
  const after = items.slice(last.index + 1).find((item) => isStep(item) && !gone.has(item.id));
  const before = items.slice(0, last.index).findLast((item) => isStep(item) && !gone.has(item.id));
  const { up, part } = listsOf(script).get(id)!;
  return (after ?? before ?? up ?? part).id;
}

/**
 * A place after a change of the script. It stays between its neighbours, also when both were put into a
 * block; when the whole list is gone, it is where the block was. `went`: the steps that were moved. What
 * stood beside one of them does not go with it.
 */
export function hold(before: Script, place: Place, after: Script, went: readonly string[] = []): Place {
  const { list, at } = (went.length > 0 && stayed(before, place, after, new Set(went))) || held(before, place, after);
  return { list, at, ...(place.before === undefined ? {} : { before: place.before }) };
}

/** Between those of its neighbours that were not moved. `null` when its list is gone. */
function stayed(before: Script, place: Place, after: Script, went: ReadonlySet<string>): Place | null {
  const [old, now] = [listsOf(before).get(place.list)?.list, listsOf(after).get(place.list)?.list];
  if (!old || !now) return null;
  const stays = (item: Item) => !went.has(item.id);
  const [above, below] = [old.items.slice(0, place.at).findLast(stays), old.items.slice(place.at).find(stays)];
  const index = (item: Item) => now.items.findIndex((one) => one.id === item.id);
  const at = above ? index(above) + 1 : below ? index(below) : 0;
  return at < 0 || (above && at === 0) ? null : { list: now.id, at };
}

function held(before: Script, place: Place, after: Script): Place {
  const old = listsOf(before).get(place.list);
  if (!old) return holdEnd(after);
  const [above, below] = [old.list.items[place.at - 1] as Item | undefined, old.list.items[place.at] as Item | undefined];
  const [was, is] = [above && itemOf(after, above.id), below && itemOf(after, below.id)];
  if (was && is && was.list === is.list && is.index === was.index + 1) return { list: is.list.id, at: is.index };
  const same = holdPlace(before, place, after);
  if (same) return same;
  if (was) return { list: was.list.id, at: was.index + 1 };
  if (is) return { list: is.list.id, at: is.index };
  const outer = old.up && placeBefore(before, old.up.id);
  return outer ? held(before, outer, after) : holdEnd(after);
}

const holdEnd = (script: Script): Place => ({ list: script.parts[0].list.id, at: script.parts[0].list.items.length });

/** The place one line up or down from this one: past the step beside it, into it when it is a block, or out of the block. `null` at the end of the part. */
export function beyond(script: Script, place: Place, by: 1 | -1, folds: ReadonlySet<string>): Place | null {
  const found = listsOf(script).get(place.list);
  if (!found) return null;
  const { list, up } = found;
  let at = by > 0 ? place.at : place.at - 1;
  // A function in the list is not on the canvas, so one press goes past it.
  while (list.items[at]?.type === "definition") at += by;
  const beside = list.items[at] as Item | undefined;
  if (beside) {
    const way = isStep(beside) && !folds.has(beside.id) ? beside.ways.at(by > 0 ? 0 : -1) : undefined;
    if (way) return { list: way.list.id, at: by > 0 ? 0 : way.list.items.length };
    return { list: list.id, at: by > 0 ? at + 1 : at };
  }
  if (!up) return null;
  const way = up.ways[up.ways.findIndex((one) => one.list.id === list.id) + by];
  if (way) return { list: way.list.id, at: by > 0 ? 0 : way.list.items.length };
  const outer = placeOfStep(script, up.id)!;
  return { list: outer.list.id, at: by > 0 ? outer.index + 1 : outer.index };
}
