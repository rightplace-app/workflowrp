/**
 * What is kept when a workflow is closed: folds, steps that are not finished, and typed values that
 * could not be saved. Plain JSON, for the state of the Applet.
 *
 * The ids of the steps are given anew each time a script is opened, so nothing is told by its id here. A
 * step is told by its own words, and by which one of the steps with the same words it is. A place is told
 * by its neighbours. So it is found again also when lines were added elsewhere in the meantime. The words
 * are kept as a short sum, not as they are: the script stays in one place.
 */
import { thingsOf, wordsOf } from "../model/identity.ts";
import type { Thing } from "../model/identity.ts";
import { listsOf } from "../model/read.ts";
import type { Place, Script, Step } from "../model/types.ts";
import type { Unfinished, Unsaved } from "./types.ts";

/** `main`, or the sum of its words and its number among the same ones: "k3x9 0". */
type Told = string;
/** A way is told by its block and its number. */
interface ToldPlace { above: Told | null; below: Told | null; up: Told | null; way: number; at: number }

export interface Kept {
  version: 1;
  /** A block, or with a second number one of its ways. */
  folds: (Told | [Told, number])[];
  unfinished: { entry: string; values: Record<string, string>; result: string | null; place: ToldPlace; around: Told[] }[];
  /** `step` is a number for an unfinished step: which one of those above. */
  unsaved: { step: Told | number; key: string; path?: number[]; text: string; why: string; was: string; statement: string }[];
}

/** A short sum of a text. Two different steps with the same sum would have to meet in one script. */
function sumOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let at = 0; at < text.length; at++) {
    const letter = text.charCodeAt(at);
    a = Math.imul(a ^ letter, 2654435761);
    b = Math.imul(b ^ letter, 1597334677);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

interface Names { told: Map<string, Told>; found: Map<Told, Thing> }

/** Each step, heading and part with the name it is told by. */
function namesOf(script: Script): Names {
  const counts = new Map<string, number>();
  const names: Names = { told: new Map([["main", "main"]]), found: new Map() };
  for (const thing of thingsOf(script)) {
    const sum = sumOf(wordsOf(script, thing.node));
    const count = counts.get(sum) ?? 0;
    counts.set(sum, count + 1);
    names.told.set(thing.id, `${sum} ${count}`).set(thing.own, `${sum} ${count}`);
    names.found.set(`${sum} ${count}`, thing);
  }
  return names;
}

export interface Keep { script: Script; folds: ReadonlySet<string>; unfinished: readonly Unfinished[]; unsaved: readonly Unsaved[] }

export function keep({ script, folds, unfinished, unsaved }: Keep): Kept {
  const { told } = namesOf(script);
  const lists = listsOf(script);
  const placeIn = ({ list, at }: Place): ToldPlace => {
    const found = lists.get(list);
    const items = found?.list.items ?? [];
    const name = (index: number) => (items[index] && told.get(items[index].id)) ?? null;
    const up = found?.up ?? found?.part;
    return { above: name(at - 1), below: name(at), up: (up && told.get(up.id)) ?? null, way: found?.up ? found.up.ways.findIndex((way) => way.list.id === list) : 0, at };
  };
  return {
    version: 1,
    folds: [...folds].flatMap((id): Kept["folds"] => {
      const block = lists.get(id)?.up;
      const name = told.get(block ? block.id : id);
      return name === undefined ? [] : [block ? [name, block.ways.findIndex((way) => way.id === id)] : name];
    }),
    unfinished: unfinished.map(({ entry, values, result, place, around }) => ({ entry, values, result, place: placeIn(place), around: around.flatMap((id) => told.get(id) ?? []) })),
    unsaved: unsaved.flatMap(({ at: { step, key, path }, text, why, was, statement }): Kept["unsaved"] => {
      const index = unfinished.findIndex((one) => one.id === step);
      const name = index >= 0 ? index : told.get(step);
      return name === undefined ? [] : [{ step: name, key, ...(path ? { path } : {}), text, why, was, statement }];
    }),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const listIn = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const textIn = (value: unknown): string => (typeof value === "string" ? value : "");

/** What was kept, for the script as it is now. What does not have the right form, or has no step any more, is left out. */
export function unpack(stored: unknown, script: Script, newId: () => string): Omit<Keep, "script"> {
  if (!isRecord(stored) || stored.version !== 1) return { folds: new Set(), unfinished: [], unsaved: [] };
  const { found } = namesOf(script);
  const lists = listsOf(script);
  const main = script.parts[0].list;
  const thing = (name: unknown) => (typeof name === "string" ? found.get(name) : undefined);
  const wayOf = (name: unknown, way: unknown) => ((thing(name)?.node as Step | undefined)?.ways ?? [])[Number(way)];

  const placeFrom = (value: unknown): Place => {
    const place = isRecord(value) ? value : {};
    const [above, below] = [thing(place.above), thing(place.below)];
    const indexIn = (one: Thing) => lists.get(one.list)!.list.items.findIndex((item) => item.id === one.own);
    if (above) return { list: above.list, at: indexIn(above) + 1 };
    if (below) return { list: below.list, at: indexIn(below) };
    const up = place.up === "main" ? main : (wayOf(place.up, place.way)?.list ?? (thing(place.up)?.type === "part" ? lists.get(thing(place.up)!.id)?.list : undefined));
    return up ? { list: up.id, at: Math.min(Math.max(Number(place.at) || 0, 0), up.items.length) } : { list: main.id, at: main.items.length };
  };

  const folds = (Array.isArray(stored.folds) ? stored.folds : []).flatMap((one: unknown) => (Array.isArray(one) ? wayOf(one[0], one[1])?.id : thing(one)?.id) ?? []);
  const ids: string[] = [];
  const unfinished = listIn(stored.unfinished).map((one): Unfinished => {
    const id = newId();
    ids.push(id);
    const values = Object.fromEntries(Object.entries(isRecord(one.values) ? one.values : {}).filter((pair): pair is [string, string] => typeof pair[1] === "string"));
    const around = (Array.isArray(one.around) ? one.around : []).flatMap((name: unknown) => thing(name)?.id ?? []);
    return { id, entry: textIn(one.entry), values, result: typeof one.result === "string" ? one.result : null, place: placeFrom(one.place), around };
  });
  const unsaved = listIn(stored.unsaved).flatMap((one): Unsaved[] => {
    const step = typeof one.step === "number" ? ids[one.step] : one.step === "main" ? script.parts[0].id : thing(one.step)?.id;
    if (step === undefined || typeof one.key !== "string" || typeof one.text !== "string") return [];
    const path = Array.isArray(one.path) && one.path.every(Number.isInteger) ? { path: one.path as number[] } : {};
    return [{ at: { step, key: one.key, ...path }, text: one.text, why: textIn(one.why), was: textIn(one.was), statement: textIn(one.statement) }];
  });
  return { folds: new Set(folds), unfinished, unsaved };
}
