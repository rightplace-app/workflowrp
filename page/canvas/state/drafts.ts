/**
 * Where the steps stand that are not finished. They are in no list of the script: each one keeps the place of
 * the step below it. Several can wait at one place, and then the order in which the editor has them is the
 * order one sees. So a place between two of them is told by the one it is above: `Place.before`.
 */
import { rootsOf } from "../model/edit-lines.ts";
import { placeAfter, placeBefore } from "../model/identity.ts";
import { placeOfStep } from "../model/read.ts";
import type { Place, Script } from "../model/types.ts";
import { beyond } from "./places.ts";
import type { Unfinished } from "./types.ts";

/** Those that stand at this place, from top to bottom. One that is put around steps stands where these are. */
export const draftsAt = (unfinished: readonly Unfinished[], { list, at }: Place): Unfinished[] =>
  unfinished.filter((one) => one.around.length === 0 && one.place.list === list && one.place.at === at);

const above = ({ list, at }: Place, one: Unfinished | undefined): Place => ({ list, at, ...(one ? { before: one.id } : {}) });

/** The place directly below a step, or below one that is not finished; `null` for what has none, such as a part. */
export function placeBelow(script: Script, unfinished: readonly Unfinished[], id: string): Place | null {
  const draft = unfinished.find((one) => one.id === id);
  if (draft && draft.around.length === 0) {
    const here = draftsAt(unfinished, draft.place);
    return above(draft.place, here[here.indexOf(draft) + 1]);
  }
  const place = placeAfter(script, draft?.around.at(-1) ?? id);
  return place && above(place, draftsAt(unfinished, place)[0]);
}

/**
 * Where one goes on after a step: below it, and for a block whose first way has nothing in it yet, in there.
 * That is what a block was added for. `folds`: into a folded block nothing is added that nobody sees.
 */
export function placeNext(script: Script, unfinished: readonly Unfinished[], id: string, folds: ReadonlySet<string> = new Set()): Place | null {
  const way = placeOfStep(script, id)?.step.ways[0];
  const isBlank = way !== undefined && way.list.items.length === 0 && !unfinished.some((one) => one.place.list === way.list.id);
  return isBlank && !folds.has(id) && !folds.has(way.id) ? { list: way.list.id, at: 0 } : placeBelow(script, unfinished, id);
}

/** The place directly above it. */
export function placeAbove(script: Script, unfinished: readonly Unfinished[], id: string): Place | null {
  const draft = unfinished.find((one) => one.id === id);
  return draft && draft.around.length === 0 ? above(draft.place, draft) : placeBefore(script, draft?.around[0] ?? id);
}

const isSame = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((one, index) => one === b[index]);
/** The old list when nothing of it is another one, so that nobody takes it for a change. */
const kept = (was: readonly Unfinished[], now: Unfinished[]): readonly Unfinished[] => (isSame(was, now) ? was : now);

/** From top to bottom within each list. Then two that come to stand at one place, because the step between them went away, keep their order. */
export function inOrder(unfinished: readonly Unfinished[]): readonly Unfinished[] {
  const lists = [...new Set(unfinished.map((one) => one.place.list))];
  return kept(unfinished, [...unfinished].sort((a, b) => lists.indexOf(a.place.list) - lists.indexOf(b.place.list) || a.place.at - b.place.at));
}

/** These, new or moved, at their place among the others: above `before`, else below all that stand there. */
export function putAmong(unfinished: readonly Unfinished[], some: readonly Unfinished[], before?: string): readonly Unfinished[] {
  const isMoved = (one: Unfinished) => some.some((other) => other.id === one.id);
  const from = before === undefined ? -1 : unfinished.findIndex((one) => one.id === before);
  const next = from < 0 ? undefined : unfinished.slice(from).find((one) => !isMoved(one));
  const rest = unfinished.filter((one) => !isMoved(one));
  const at = next ? rest.indexOf(next) : rest.length;
  // The place of one that stands somewhere is told by the order alone.
  const plain = some.map((one) => (one.place.before === undefined ? one : { ...one, place: { list: one.place.list, at: one.place.at } }));
  return inOrder([...rest.slice(0, at), ...plain, ...rest.slice(at)]);
}

/**
 * Steps came into the script at `place`, or were moved there. Those that stood above that place still stand
 * above them, and those below it stand below them now. `was`: as they stood before, `now`: as the change of
 * the script has left them.
 */
export function partedBy(steps: readonly string[], after: Script, place: Place, was: readonly Unfinished[], now: readonly Unfinished[]): readonly Unfinished[] {
  const here = draftsAt(was, place);
  const [first, last] = [steps[0], steps[steps.length - 1]];
  const [up, down] = first === undefined || here.length === 0 ? [null, null] : [placeBefore(after, first), placeAfter(after, last)];
  if (!up || !down) return now;
  const from = place.before === undefined ? -1 : here.findIndex((one) => one.id === place.before);
  return kept(now, now.map((one) => {
    const index = here.findIndex((other) => other.id === one.id);
    if (index < 0) return one;
    const to = from >= 0 && index >= from ? down : up;
    return one.place.list === to.list && one.place.at === to.at ? one : { ...one, place: to };
  }));
}

/**
 * The steps that a block holds which is not in the script yet, after a change of the script. What came between
 * them is held, too. One that was taken away by somebody else is not.
 */
export function heldBetween(before: Script, after: Script, ids: readonly string[]): string[] {
  const places = ids.flatMap((id) => placeOfStep(after, id) ?? []);
  if (places.length === 0) return [];
  const { list } = places[0];
  const indexes = places.filter((one) => one.list === list).map((one) => one.index);
  const runs: string[][] = [[]];
  for (const item of list.items.slice(Math.min(...indexes), Math.max(...indexes) + 1)) {
    if (item.type !== "step") continue;
    // One that stood elsewhere before, and does not belong to them: they are not together any more.
    if (!ids.includes(item.id) && placeOfStep(before, item.id)) runs.push([]);
    else runs[runs.length - 1].push(item.id);
  }
  const own = (run: string[]) => run.filter((id) => ids.includes(id)).length;
  return runs.reduce((best, run) => (own(run) > own(best) ? run : best));
}

/** Steps were moved to `place`. A block that is not in the script yet and stands round some of them, or round the place, holds others now. */
export function heldAfterMove(before: Script, after: Script, place: Place, moved: readonly string[], draft: Unfinished): string[] {
  const { around } = draft;
  if (around.length === 0 || around.every((id) => moved.includes(id))) return around;
  const indexes = around.map((id) => placeOfStep(before, id)!).map((one) => (one.list.id === place.list ? one.index : -1));
  const isIn = !indexes.includes(-1) && place.at > Math.min(...indexes) && place.at <= Math.max(...indexes);
  const stay = around.filter((id) => !moved.includes(id));
  const wanted = isIn ? [...stay, ...moved] : stay;
  const places = wanted.map((id) => placeOfStep(after, id)!);
  return places.filter((one) => one.list === places[0].list).sort((a, b) => a.index - b.index).map((one) => one.list.items[one.index].id);
}

/** One line up or down for these: past the step beside them, or past one that is not finished; into a block and out of it. `null` at the end. */
export function nudgedTo(script: Script, unfinished: readonly Unfinished[], ids: readonly string[], by: 1 | -1, folds: ReadonlySet<string>): Place | null {
  const some = unfinished.filter((one) => ids.includes(one.id));
  const singles = some.filter((one) => one.around.length === 0);
  const steps = rootsOf(script, [...ids, ...some.flatMap((one) => one.around)]);
  let edge: Place;
  let beside: Unfinished[];
  if (steps.length > 0) {
    const places = steps.map((step) => placeOfStep(script, step.id)!);
    const { list } = places[0];
    if (places.some((one) => one.list !== list)) return null;
    const indexes = places.map((one) => one.index);
    edge = { list: list.id, at: by > 0 ? Math.max(...indexes) + 1 : Math.min(...indexes) };
    beside = draftsAt(unfinished, edge).filter((one) => !singles.includes(one));
  } else {
    if (singles.length === 0) return null;
    edge = { list: singles[0].place.list, at: singles[0].place.at };
    const here = draftsAt(unfinished, edge);
    if (singles.some((one) => !here.includes(one))) return null;
    beside = by > 0 ? here.slice(here.indexOf(singles[singles.length - 1]) + 1) : here.slice(0, here.indexOf(singles[0]));
  }
  if (beside.length > 0) return above(edge, by > 0 ? beside[1] : beside[beside.length - 1]);
  const next = beyond(script, edge, by, folds);
  return next && above(next, by > 0 ? draftsAt(unfinished, next).find((one) => !singles.includes(one)) : undefined);
}
