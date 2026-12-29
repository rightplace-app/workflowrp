/**
 * Which field comes after which. "Tab" goes to the next value, "Enter" to the next one that is still
 * empty. On the card these are the values one sees in its sentence, in the panel all of its fields.
 */
import { entryOf, gapsOf } from "../model/catalog.ts";
import type { CatalogStep } from "../model/catalog.ts";
import { draftFields, fieldsOf, resultField } from "../model/fields.ts";
import type { Field } from "../model/fields.ts";
import { firstGap, hasGap } from "../model/gap.ts";
import { findStep } from "../model/read.ts";
import { atomKey, draftSentence, sentence, waySentence } from "../model/sentence.ts";
import type { Atom } from "../model/sentence.ts";
import type { ValueAt } from "./types.ts";
import type { Desk } from "./values.ts";

type Spot = Omit<ValueAt, "step">;

const spotsIn = (atoms: readonly Atom[]): Spot[] => atoms.flatMap((atom) => (atom.key === undefined || atom.t === "b" ? [] : [{ key: atom.key, ...(atom.path && atom.path.length > 0 ? { path: atom.path } : {}) }]));

/** An unfinished step keeps whole values, so a list is one field. Only a condition is filled in value by value. */
function draftSpots(entry: CatalogStep, values: Readonly<Record<string, string>>, result: string | null): Spot[] {
  const said = draftSentence(entry, values, result);
  return spotsIn([...said.atoms, ...(said.result ? [said.result] : [])]).map((spot) => (spot.path && hasGap(values[spot.key] ?? "") ? spot : { key: spot.key }));
}

interface Fields { entry: CatalogStep | null; fields: Field[]; card: Spot[] }

function fieldsAt({ ctx, unfinished }: Desk, id: string): Fields | null {
  const draft = unfinished.find((one) => one.id === id);
  if (draft) {
    const entry = ctx.catalog.byId.get(draft.entry);
    return entry ? { entry, fields: draftFields(entry, draft.values), card: draftSpots(entry, draft.values, draft.result) } : null;
  }
  const step = findStep(ctx.script, id);
  if (!step) return null;
  const said = sentence(step, ctx);
  const result = resultField(step, ctx);
  return {
    entry: entryOf(ctx.catalog, step), fields: result ? [...fieldsOf(step, ctx), result] : fieldsOf(step, ctx),
    card: spotsIn([...said.atoms, ...(said.rows ?? []).map((row) => row.atom), ...step.ways.slice(1).flatMap((way) => waySentence(step, way, ctx)), ...(said.result ? [said.result] : [])]),
  };
}

const sameSpot = (a: Spot, b: Spot): boolean => a.key === b.key && (a.path ?? []).join() === (b.path ?? []).join();

/** The value behind this one, or with -1 the one before it; `null` at the end. */
export function nextField(desk: Desk, at: ValueAt, where: "card" | "panel", by: 1 | -1 = 1): ValueAt | null {
  const all = fieldsAt(desk, at.step);
  if (!all) return null;
  // A condition is one field of the panel, but each of its values can be typed on its own.
  const spots = (where === "card" ? all.card : all.fields.flatMap(({ key }) => (at.path && all.card.some((one) => one.key === key && one.path) ? all.card.filter((one) => one.key === key) : [{ key }])))
    .filter((one, index, list) => list.findIndex((other) => sameSpot(one, other)) === index);
  const exact = spots.findIndex((one) => sameSpot(one, at));
  const index = exact >= 0 ? exact : spots.findLastIndex((one) => one.key === at.key);
  const next = index < 0 ? undefined : spots[index + by];
  return next ? { step: at.step, ...next } : null;
}

/** The first value that is still empty, behind this one if there is one: what the step needs, or what most people want to fill in. */
export function nextGap(desk: Desk, step: string, behind?: string): ValueAt | null {
  const all = fieldsAt(desk, step);
  if (!all) return null;
  const offered = new Set(all.entry ? gapsOf(all.entry).map((key) => atomKey(all.entry!, key)) : []);
  const isEmpty = (field: Field) => hasGap(field.text) || (field.text.trim() === "" && field.key !== behind);
  // The list of a loop comes before the item that is named after it.
  if (all.entry?.id === "for") all.fields.sort((a, b) => Number(b.key === "list") - Number(a.key === "list"));
  const from = all.fields.findIndex((field) => field.key === behind) + 1;
  const gap = all.fields.slice(from).find((field) => isEmpty(field) && (field.required || offered.has(field.key))) ?? all.fields.find((field) => isEmpty(field) && field.required);
  const path = gap && firstGap(gap.text);
  return gap ? { step, key: gap.key, ...(path && path.length > 0 ? { path } : {}) } : null;
}
