/**
 * What is kept when a workflow is closed: folds, the chosen steps, steps that are not finished, typed values that could not
 * be saved, and what stood in the card for a new step. Plain JSON, for the state of the Applet.
 *
 * The ids of the steps are given anew each time a script is opened, so nothing is told by its id here. A
 * step is told by its own words, and by which one of the steps with the same words it is. A place is told
 * by its neighbours. So it is found again also when lines were added elsewhere in the meantime. The words
 * are kept as a short sum, not as they are: the script stays in one place.
 *
 * Somebody may have changed the step itself before the workflow is opened again, or have put the same words
 * above it. Then its neighbours tell which one it was. A typed text whose step can not be found is kept all
 * the same: it is counted, and can be copied.
 */
import { thingsOf, wordsOf } from "../model/identity.ts";
import type { Thing } from "../model/identity.ts";
import { listsOf } from "../model/read.ts";
import type { List, Place, Script, Step } from "../model/types.ts";
import { sumOf } from "./sum.ts";
import type { Begun, StandsNow, Stood, Unfinished, Unsaved } from "./types.ts";
import { LOST, UNSURE, waitingId } from "./waiting.ts";

/** `main`, or the sum of its words and its number among the same ones: "k3x9 0". */
type Told = string;
/** A way is told by its block and its number. */
interface ToldPlace { above: Told | null; below: Told | null; up: Told | null; way: number; at: number }
/** Where a step stood, what kind of step it was, and how many there were with the same words. */
interface Near extends ToldPlace { kind: string; same: number }

export interface Kept {
  version: 1;
  /** A block, or with a second number one of its ways. */
  folds: (Told | [Told, number])[];
  unfinished: { entry: string; values: Record<string, string>; result: string | null; place: ToldPlace; around: Told[] }[];
  /** `step` is a number for an unfinished step: which one of those above; `null` when the step was gone already. */
  unsaved: { step: Told | number | null; key: string; path?: number[]; text: string; why: string; was: string; statement: string; stood?: Stood; now?: StandsNow; ask?: true; near?: Near }[];
  /** What stood in the card for a new step. */
  begun?: { place: ToldPlace; text: string }[];
  /** The chosen steps, the last one last. */
  chosen?: Told[];
}

interface Names { told: Map<string, Told>; found: Map<Told, Thing>; sums: Map<string, string>; same: Map<string, Thing[]> }

/** Each step, heading and part with the name it is told by. */
function namesOf(script: Script): Names {
  const names: Names = { told: new Map([["main", "main"]]), found: new Map(), sums: new Map(), same: new Map() };
  for (const thing of thingsOf(script)) {
    const sum = sumOf(wordsOf(script, thing.node));
    const others = names.same.get(sum) ?? [];
    const name = `${sum} ${others.length}`;
    names.same.set(sum, [...others, thing]);
    names.told.set(thing.id, name).set(thing.own, name);
    names.sums.set(thing.id, sum).set(thing.own, sum);
    names.found.set(name, thing);
  }
  return names;
}

const kindOf = ({ type, node }: Thing): string => (type === "step" ? `${(node as Step).kind} ${(node as Step).name}` : type);

export interface Keep { script: Script; folds: ReadonlySet<string>; unfinished: readonly Unfinished[]; unsaved: readonly Unsaved[]; begun?: readonly Begun[]; chosen?: readonly string[] }

export function keep({ script, folds, unfinished, unsaved, begun = [], chosen = [] }: Keep): Kept {
  const { told, sums, same } = namesOf(script);
  const lists = listsOf(script);
  const things = new Map(thingsOf(script).map((thing) => [thing.id, thing]));
  const between = ({ list, at }: Place, behind: number): ToldPlace => {
    const found = lists.get(list);
    const items = found?.list.items ?? [];
    const name = (index: number) => (items[index] && told.get(items[index].id)) ?? null;
    const up = found?.up ?? found?.part;
    return { above: name(at - 1), below: name(behind), up: (up && told.get(up.id)) ?? null, way: found?.up ? found.up.ways.findIndex((way) => way.list.id === list) : 0, at };
  };
  const placeIn = (place: Place): ToldPlace => between(place, place.at);
  const nearTo = (id: string): Near | null => {
    const thing = things.get(id);
    if (!thing) return null;
    const at = lists.get(thing.list)!.list.items.findIndex((item) => item.id === thing.own);
    return { ...between({ list: thing.list, at }, at + 1), kind: kindOf(thing), same: same.get(sums.get(id)!)!.length };
  };
  return {
    version: 1,
    folds: [...folds].flatMap((id): Kept["folds"] => {
      const block = lists.get(id)?.up;
      const name = told.get(block ? block.id : id);
      return name === undefined ? [] : [block ? [name, block.ways.findIndex((way) => way.id === id)] : name];
    }),
    unfinished: unfinished.map(({ entry, values, result, place, around }) => ({ entry, values, result, place: placeIn(place), around: around.flatMap((id) => told.get(id) ?? []) })),
    unsaved: unsaved.map(({ at: { step, key, path }, text, why, was, statement, stood, now, ask }): Kept["unsaved"][number] => {
      const index = unfinished.findIndex((one) => one.id === step);
      const near = index >= 0 ? null : nearTo(step);
      return {
        step: index >= 0 ? index : (told.get(step) ?? null), key, ...(path ? { path } : {}), text, why, was, statement, ...(stood ? { stood } : {}), ...(now ? { now } : {}), ...(ask ? { ask } : {}), ...(near ? { near } : {}),
      };
    }),
    ...(begun.length > 0 ? { begun: begun.map(({ place, text }) => ({ place: placeIn(place), text })) } : {}),
    // One that is not in the script yet has no words to be told by.
    ...(chosen.some((id) => told.has(id)) ? { chosen: chosen.flatMap((id) => told.get(id) ?? []) } : {}),
  };
}

/** The steps, headings or the part that were chosen, as far as they are still there and belong to the part that is shown. */
export function chosenIn(stored: unknown, script: Script, part: string): string[] {
  if (!isRecord(stored) || !Array.isArray(stored.chosen)) return [];
  const { found } = namesOf(script);
  const lists = listsOf(script);
  const isShown = (thing: Thing): boolean => (thing.type === "part" ? thing.id === part : lists.get(thing.list)?.part.id === part);
  return stored.chosen.flatMap((name: unknown) => {
    if (name === "main") return script.parts[0].id === part ? [part] : [];
    const thing = typeof name === "string" ? found.get(name) : undefined;
    return thing && isShown(thing) ? [thing.id] : [];
  });
}

/* ------------------------------------------------------------ reading it */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const listIn = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const textIn = (value: unknown): string => (typeof value === "string" ? value : "");
const pathIn = (value: unknown): { path?: number[] } => (Array.isArray(value) && value.length > 0 && value.every(Number.isInteger) ? { path: value as number[] } : {});

function stoodIn(value: unknown): Stood | null {
  if (!isRecord(value) || typeof value.key !== "string" || typeof value.text !== "string") return null;
  if (!Array.isArray(value.beside) || !value.beside.every((one) => typeof one === "string")) return null;
  return { key: value.key, ...pathIn(value.path), text: value.text, beside: value.beside as string[], ...(value.last === true ? { last: true } : {}) };
}

/** What was kept, for the script as it is now. What does not have the right form is left out. */
export function unpack(stored: unknown, script: Script, newId: () => string): Required<Omit<Keep, "script" | "chosen">> & { unfinished: Unfinished[]; unsaved: Unsaved[]; begun: Begun[] } {
  if (!isRecord(stored) || stored.version !== 1) return { folds: new Set(), unfinished: [], unsaved: [], begun: [] };
  const { found, sums, same, told } = namesOf(script);
  const lists = listsOf(script);
  const main = script.parts[0].list;
  const sumIn = (name: unknown): string | null => (typeof name === "string" ? name.split(" ")[0] : null);
  const thing = (name: unknown) => (typeof name === "string" ? found.get(name) : undefined);
  const wayOf = (name: unknown, way: unknown) => ((thing(name)?.node as Step | undefined)?.ways ?? [])[Number(way)];

  /**
   * How well what stands around a gap fits to what stood there. Two neighbours together say most: that is
   * how the right one of two equal steps is found. A gap may be as wide as the step that stood in it.
   */
  const fit = ({ items, id }: List, at: number, width: number, was: Record<string, unknown>): number => {
    const isIt = (item: { id: string } | undefined, name: unknown): boolean => item !== undefined && sums.get(item.id) === sumIn(name);
    const { up, part } = lists.get(id)!;
    const isUp = told.get((up ?? part).id) === was.up;
    // Being the first or the last one says something, too, but only in the same block.
    const edge = (name: unknown, isEdge: boolean) => (name === null && isEdge && isUp ? 1 : 0);
    const above = isIt(items[at - 1], was.above) ? 5 : edge(was.above, at === 0);
    const below = isIt(items[at + width], was.below) ? 4 : edge(was.below, at + width === items.length);
    return above + below + (isUp ? 0.5 : 0);
  };
  /** The best of some, and whether another one is as good. */
  const best = <T>(some: readonly T[], worth: (one: T) => number): { one: T; worth: number; isOnly: boolean } | null => {
    const all = some.map((one) => ({ one, worth: worth(one) }));
    const most = Math.max(...all.map((one) => one.worth));
    const [first, second] = all.filter((one) => one.worth === most);
    return first ? { ...first, isOnly: second === undefined } : null;
  };

  const placeFrom = (value: unknown): Place => {
    const place = isRecord(value) ? value : {};
    const gaps = [...lists.values()].flatMap(({ list }) => Array.from({ length: list.items.length + 1 }, (_, at) => ({ list, at })));
    const isNumbered = ({ list, at }: { list: List; at: number }) => (list.items[at - 1] && told.get(list.items[at - 1].id) === place.above) || (list.items[at] && told.get(list.items[at].id) === place.below);
    const gap = best(gaps, (one) => fit(one.list, one.at, 0, place) + (isNumbered(one) ? 0.2 : 0));
    if (gap && gap.worth >= 4) return { list: gap.one.list.id, at: gap.one.at };
    const up = place.up === "main" ? main : (wayOf(place.up, place.way)?.list ?? (thing(place.up)?.type === "part" ? lists.get(thing(place.up)!.id)?.list : undefined));
    return up ? { list: up.id, at: Math.min(Math.max(Number(place.at) || 0, 0), up.items.length) } : { list: main.id, at: main.items.length };
  };

  /** The step a text was typed for. `null` when nobody can say. */
  const stepFrom = (name: unknown, near: unknown): { id: string; isSure: boolean } | null => {
    if (name === "main") return { id: script.parts[0].id, isSure: true };
    const was = isRecord(near) ? near : null;
    const worth = (one: Thing) => {
      const { list } = lists.get(one.list)!;
      return was ? fit(list, list.items.findIndex((item) => item.id === one.own), 1, was) : 0;
    };
    const twins = same.get(sumIn(name) ?? "") ?? [];
    if (twins.length > 0) {
      const one = best(twins, worth)!;
      if (one.isOnly) return { id: one.one.id, isSure: true };
      // Many of the same in a row. As long as there are as many as there were, their number tells it.
      const numbered = thing(name);
      return { id: (numbered ?? one.one).id, isSure: numbered !== undefined && (was === null || was.same === twins.length) };
    }
    // Its own words are others now. One of the same kind that stands between the same neighbours is the one.
    const changed = was && best(thingsOf(script).filter((one) => kindOf(one) === was.kind), worth);
    const isBetween = changed && was && changed.worth >= (was.above === null ? 1 : 5) + (was.below === null ? 1 : 4);
    return changed && isBetween && changed.isOnly ? { id: changed.one.id, isSure: true } : null;
  };

  const folds = (Array.isArray(stored.folds) ? stored.folds : []).flatMap((one: unknown) => (Array.isArray(one) ? wayOf(one[0], one[1])?.id : thing(one)?.id) ?? []);
  const ids: string[] = [];
  const unfinished = listIn(stored.unfinished).map((one): Unfinished => {
    const id = newId();
    ids.push(id);
    const values = Object.fromEntries(Object.entries(isRecord(one.values) ? one.values : {}).filter((pair): pair is [string, string] => typeof pair[1] === "string"));
    const place = placeFrom(one.place);
    const names: unknown[] = Array.isArray(one.around) ? one.around : [];
    // The steps it will hold begin where it stands itself.
    const here = lists.get(place.list)!.list.items.slice(place.at, place.at + names.length);
    const around = here.length === names.length && here.every((item, index) => sums.get(item.id) === sumIn(names[index])) ? here.map((item) => item.id) : names.flatMap((name) => thing(name)?.id ?? []);
    return { id, entry: textIn(one.entry), values, result: typeof one.result === "string" ? one.result : null, place, around };
  });
  const unsaved = listIn(stored.unsaved).flatMap((one): Unsaved[] => {
    if (typeof one.key !== "string" || typeof one.text !== "string") return [];
    const id = waitingId();
    const isDraft = typeof one.step === "number";
    const draft = isDraft ? ids[one.step as number] : undefined;
    if (isDraft && draft === undefined) return [];
    const step = draft !== undefined ? { id: draft, isSure: true } : stepFrom(one.step, one.near);
    const ask = one.ask === true || step?.isSure === false;
    const [stood, now] = [stoodIn(one.stood), stoodIn(one.now)];
    const isGuessed = isRecord(one.now) && one.now.guessed === true;
    return [{
      // An id that no step has: the text stands alone from here on.
      at: step ? { step: step.id, key: one.key, ...pathIn(one.path) } : { step: "gone", key: `${LOST}${id}` },
      text: one.text, why: step?.isSure === false ? UNSURE : textIn(one.why), was: textIn(one.was), statement: textIn(one.statement), id, ...(stood ? { stood } : {}), ...(now ? { now: { ...now, ...(isGuessed ? { guessed: true } : {}) } } : {}), ...(ask ? { ask } : {}),
    }];
  });
  const begun = listIn(stored.begun).flatMap((one): Begun[] => (typeof one.text === "string" ? [{ place: placeFrom(one.place), text: one.text }] : []));
  return { folds: new Set(folds), unfinished, unsaved, begun };
}
