/**
 * What can be filled in at a step: the fields of the panel, in the order of the sentence on the card.
 *
 * Every value that stands in the script has a field, also one the catalog does not know. A value that is
 * not written, but could be, has an empty one.
 */
import { entryOf, valueAt } from "./catalog.ts";
import type { CatalogStep, ValueType } from "./catalog.ts";
import { plainLines } from "./edit-values.ts";
import { hasGap } from "./gap.ts";
import { makesOf } from "./names.ts";
import { placeOfStep, textOf, walk } from "./read.ts";
import { isRoom } from "./scopes.ts";
import { atomKey, functionOf, labelOf, nameKey } from "./sentence.ts";
import type { Ctx } from "./sentence.ts";
import type { NameRef, Slot, Step } from "./types.ts";
import { parseTemplate } from "./words.ts";

export { problemsOf } from "./problems.ts";

export interface Field {
  /** As `Atom.key`: with it the card and the panel speak of the same value. */
  key: string;
  label: string;
  type: ValueType;
  /** The place in the script; null for an empty value and for a name. */
  slot: Slot | null;
  /** As the script writes it, a name with "$"; "" when nothing is there. The text for the model is without its indentation. */
  text: string;
  /** The step can not do without it. */
  required: boolean;
  help: string;
  /** One of any number of values. Fields like that stand together under one heading, their `label`, and more can be added. */
  many?: true;
  /** The order of the values counts, and it can be changed. */
  movable?: true;
  /** It is there, and the step is still right without it. */
  removable: boolean;
  choices?: string[];
  /** How a value could look. */
  example?: string;
  /** What is taken when it stays empty. */
  default?: string;
  /** What is said in the field while it is empty, when an example would not help. */
  hint?: string;
  /** A name to offer, with "$", that is not in use yet. */
  proposed?: string;
  /** Only a text in quotes can stand here, no name and no calculation. */
  written?: true;
  /** A name that a way of the block gets: `setWayName` changes it. Without `index` it is the name of what the way gives back, for `setResult`. */
  way?: { way: number; index?: number };
  /** It is the id of a Resource of one of these types. */
  resource?: readonly string[];
  /** Hardly anybody needs it. While it is empty the form shows only a button to add it. */
  rare?: true;
}

/** Fields that would only be in the way of nearly everybody, by the id of the entry and the key. */
const RARE = new Set(["set fallback", "for key", "count by", "think observe"]);

/** Here the panel asks in other words than the catalog. */
const LABELS: Record<string, string> = {
  "for item": "Each item is called", "for list": "Take the items of", "count item": "Each number is called", "while cond": "Go on while", "if cond": "Go this way when", "try error": "The error is called",
};

/** With these the first value and the second are not the same: "a", "b" and "b", "a". */
const IN_ORDER = new Set(["log", "emit", "string.concat", "array.concat", "array.create", "object.merge"]);

const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const textFor = (ref: NameRef | null | undefined): string => (ref ? ref.name + ref.path : "");

/** What the catalog says about a value, as an empty field. */
function empty(entry: CatalogStep, key: string): Field {
  const about = valueAt(entry, key);
  return {
    key: atomKey(entry, key), label: LABELS[`${entry.id} ${key}`] ?? about?.label ?? upper(key), type: about?.type ?? "any", slot: null, text: "", required: about?.required ?? false, help: about?.help ?? "", removable: false,
    ...(about?.choices ? { choices: about.choices } : {}), ...(about?.example ? { example: about.example } : {}), ...(about?.written ? { written: about.written } : {}), ...(about?.default ? { default: about.default } : {}), ...(about?.resource ? { resource: about.resource } : {}),
    ...(RARE.has(`${entry.id} ${key}`) ? { rare: true as const } : {}),
  };
}

/** All keys, first those of the sentence as they stand in it. */
function inOrder(entry: CatalogStep, keys: readonly string[]): string[] {
  const placed = parseTemplate(entry.sentence, keys).flatMap((piece) => (piece.kind === "slot" && keys.includes(piece.key) ? [piece.key] : []));
  return [...new Set([...placed, ...keys])];
}

const isArg = (key: string): boolean => key.startsWith("arg:");
const isNamed = (key: string): boolean => key.startsWith("named:");

/** The fields of a step. Empty for a step with nothing to fill in, such as "Leave the loop", and for a piece of script. */
export function fieldsOf(step: Step, ctx: Ctx): Field[] {
  if (step.kind === "code") return [];
  const entry = entryOf(ctx.catalog, step);
  if (step.kind === "call") return [...callFields(step, ctx, entry), ...wayFields(step)];
  if (step.kind === "if") {
    return step.ways.flatMap((way, index): Field[] => {
      if (!way.cond) return [];
      const about = empty(entry!, "cond");
      return [{ ...about, ...written(ctx, way.cond), key: `${index}:cond`, label: index === 0 ? about.label : "Or this way when" }];
    });
  }

  const slots = new Map(step.slots.map((slot) => [slot.key, slot]));
  const title = slots.get("title");
  const fields: Field[] = title ? [{ key: "title", label: "Name", type: "text", help: "The name of this block", required: true, removable: false, ...written(ctx, title) }] : [];
  const isLoop = step.kind === "for" || step.kind === "count";
  const error = step.kind === "try" ? step.ways.find((way) => way.kind === "catch") : undefined;
  const names: Record<string, NameRef | null | undefined> =
    step.kind === "set" ? { name: step.result } : isLoop ? { item: step.makes[0], key: step.makes[1] } : step.kind === "try" ? { error: error?.makes[0] ?? step.makes[0] } : {};

  const known = (entry?.values ?? []).map((value) => value.key);
  const extra = step.slots.map((slot) => slot.key).filter((key) => key !== "title" && !known.includes(key));
  const keys = known.filter((key) => {
    // More values are added with a button, not with an empty field.
    if (isArg(key)) return slots.has(key);
    // `const` and `var` have no place for a second value. `$x = 5` is written as `set $x as 5 …` for it.
    if (key === "fallback" && step.kind === "set") return slots.has(key) || step.form === "set" || step.form === "assign";
    return true;
  });
  for (const key of inOrder(entry ?? NOTHING, [...keys, ...extra])) {
    // `default $x to $a $b` can have a second value as well as `set`.
    const source = step.kind === "set" && key === "fallback" ? ctx.catalog.byId.get("set") : entry;
    const about: Field = source && valueAt(source, key) ? empty(source, key) : { key, label: upper(labelOf(step, key, ctx)), type: "any", slot: null, text: "", required: false, help: "", removable: false };
    const slot = slots.get(key);
    if (slot) fields.push({ ...about, ...written(ctx, slot), ...(key === "text" ? { text: linesOf(step, ctx, slot) } : {}), removable: isFree(step, key), ...(isArg(key) ? manyOf(step, entry!) : {}) });
    // The language can not read a "catch" without a name.
    else if (key in names) fields.push({ ...about, required: about.required || key === "error", text: textFor(names[key]), removable: textFor(names[key]) !== "" && key === "key" });
    else fields.push({ ...about, required: about.required && step.form !== "var", ...(key === "observe" ? { proposed: freeName(step, ctx, "why") } : {}) });
  }
  return [...fields, ...wayFields(step)];
}

/** How the names behind `with` in "Repeat" are asked for: `$i`, then `$last`. */
const ROUND: readonly [label: string, help: string][] = [
  ["The round is called", "A name for the number of the round. The first is 0"],
  ["The result before is called", "A name for what the last step of the round before gave. In the first round it is nothing"],
];

/** The names that the ways of a block get, and what they give back. */
function wayFields(step: Step): Field[] {
  const repeats = isRoom(step) && step.name === "repeat";
  return step.ways.flatMap((way, at): Field[] => {
    if (way.kind === "catch") return [];
    const lane = way.kind === "lane" ? `Lane ${at + 1}` : "";
    // Steps behind "with" get their values by the order of the names, so only the last name can go. A group with one name needs it.
    const canGo = (index: number) => (isRoom(step) ? index === way.makes.length - 1 : way.makes.length > 1);
    const name = (index: number | undefined, label: string, text: string, help: string): Field => ({
      key: index === undefined ? `${at}:result` : nameKey(at, index), label, type: "name", slot: null, text, required: false, help,
      removable: text !== "" && (index === undefined || canGo(index)), way: index === undefined ? { way: at } : { way: at, index },
    });
    const names = way.makes.map((ref, index) => {
      if (repeats && ROUND[index]) return name(index, ROUND[index][0], ref.name, ROUND[index][1]);
      return isRoom(step) ? name(index, `Value ${index + 1} is called`, ref.name, ITEM) : name(index, lane ? `${lane} knows only` : "It knows only", ref.name, "The steps inside know the names that stand here, and no other ones");
    });
    if (repeats && step.form !== "endrepeat" && names.length < ROUND.length) names.push(name(names.length, ROUND[names.length][0], "", ROUND[names.length][1]));
    // A single step can be a lane, too. It has a name for its result itself.
    if (way.result || (lane && way.head.to > way.head.from)) names.push(name(undefined, lane ? `Save the result of lane ${at + 1} as` : "Save each result as", textFor(way.result), "What its last step gives, or what it returns"));
    return names;
  });
}

const ITEM = "The name the steps inside use for it";

const NOTHING = { id: "", sentence: "", values: [] } as unknown as CatalogStep;

const written = (ctx: Ctx, slot: Slot): Pick<Field, "slot" | "text"> => ({ slot, text: textOf(ctx.script, slot.span) });

/** What is said to the model, or remembered: as lines without their indentation. A text in quotes stays as it is. */
const linesOf = (step: Step, ctx: Ctx, slot: Slot): string => (slot.expr.type === "code" ? plainLines(ctx.script, step) : textOf(ctx.script, slot.span));

/** Whether a value that is there can go. `removeValue` in `edit-values.ts` has the same list. */
function isFree(step: Step, key: string): boolean {
  switch (step.kind) {
    case "set": return key === "fallback" || (key === "value" && step.form === "var");
    case "count": return key === "by";
    case "return": return key === "value";
    case "ask": return key === "agent" || key === "as" || key === "like";
    case "approve": return key === "detail" || key === "choose";
    case "import": return key === "alias";
    case "think": return key !== "text";
    case "emit": return isArg(key);
    default: return false;
  }
}

/** For one of many values: under which heading it stands, and whether one can go or change its place. */
function manyOf(step: Step, entry: CatalogStep): Pick<Field, "label" | "removable"> & { many: true; movable?: true } {
  const count = step.slots.filter((slot) => isArg(slot.key)).length;
  const { min, label } = entry.many!;
  return { many: true, label: count > 1 ? label : valueAt(entry, "arg:0")!.label, removable: count > min, ...(count > 1 && IN_ORDER.has(entry.id) ? { movable: true as const } : {}) };
}

function callFields(step: Step, ctx: Ctx, entry: CatalogStep | null): Field[] {
  const args = step.slots.filter((slot) => isArg(slot.key)).map((slot) => slot.key);
  const last = args.at(-1);
  const field = (key: string, about: Field): Field => {
    const slot = step.slots.find((one) => one.key === key);
    return slot ? { ...about, ...written(ctx, slot) } : about;
  };
  const own = functionOf(ctx.script, step.name);
  if (own || !entry || entry.module === "own") {
    const params = own ? own.params.map((param) => param.name.slice(1)) : (entry?.values ?? []).map((value) => value.label);
    const times = !own && step.name === "repeat" && step.ways.length > 0;
    const keys = [...new Set([...params.map((_, index) => `arg:${index}`).filter((__, index) => !step.slots.some((slot) => slot.key === `named:${params[index]}`)), ...step.slots.map((slot) => slot.key)])];
    return keys.map((key) => {
      const label = times && key === "arg:0" ? "Times" : !own && args.length === 1 && isArg(key) && params.length === 0 ? "Value" : upper(labelOf(step, key, ctx));
      return field(key, { key, label, type: times && key === "arg:0" ? "number" : "any", slot: null, text: "", required: false, help: "", removable: isNamed(key) || (key === last && !times) });
    });
  }

  const named = step.slots.some((slot) => isNamed(slot.key));
  const known = entry.values.filter((value) => !entry.many || value.required || args.includes(value.key)).map((value) => value.key);
  return inOrder(entry, [...new Set([...known, ...step.slots.map((slot) => slot.key)])]).map((key) => {
    const about = valueAt(entry, key);
    if (!about) return field(key, { key, label: upper(labelOf(step, key, ctx)), type: "any", slot: null, text: "", required: false, help: "", removable: isNamed(key) || key === last });
    // `url="…"` may be the value that seems to be missing.
    // To add one number to nothing, or to join one text, does no harm: only a new step asks for the second one.
    const base = { ...empty(entry, key), required: about.required && !named && !(entry.many && key !== "arg:0") };
    // The fields of a tool stand in one object, which can be there or not.
    return field(key, { ...base, removable: key === last && !about.required, ...(entry.many ? manyOf(step, entry) : {}) });
  });
}

/** Whether the step waits for this value. A condition of which one side is written waits for the other one. */
export const isMissing = (field: Pick<Field, "required" | "text">): boolean => field.required && (field.text.trim() === "" || hasGap(field.text));

/** The item of a loop is named after its list as soon as that is there, so nobody is asked for it before. */
const inLoop = (key: string, values: Readonly<Record<string, string>>): Partial<Field> =>
  key === "item" ? { required: (values.list ?? "").trim() !== "", hint: "Named after the list" } : key === "list" ? { hint: "A list" } : {};

/** The fields of a step that is not in the script yet. `values` as in `draftSentence`. */
export function draftFields(entry: CatalogStep, values: Readonly<Record<string, string>>): Field[] {
  const args = Object.keys(values).filter((key) => isArg(key));
  const known = entry.values.map((value) => value.key);
  const count = new Set([...args, ...known.filter(isArg)]).size;
  return inOrder(entry, [...new Set([...known, ...args])]).map((key) => {
    const about = { ...empty(entry, key), ...(entry.id === "for" ? inLoop(key, values) : {}) };
    const text = values[key] ?? values[about.key] ?? "";
    if (!entry.many || !isArg(key)) return { ...about, text };
    return { ...about, text, many: true, label: count > 1 ? entry.many.label : about.label, removable: count > Math.max(entry.many.min, 1), ...(IN_ORDER.has(entry.id) ? { movable: true as const } : {}) };
  });
}

/* ------------------------------------------------------------ the result */

/** These do something and give nothing back. The catalog knows the others. */
const GIVES_NOTHING = new Set(["wait", "print", "clear", "empty", "forget", "meta", "setMeta"]);

/** "Save the result as", the last field; null when the step gives nothing back. A step that has a name there always has the field. */
export function resultField(step: Step, ctx: Ctx): Field | null {
  if (step.kind === "set" || step.kind === "code") return null;
  const entry = entryOf(ctx.catalog, step);
  const gives = step.kind === "value" || (step.kind === "call" ? (entry ? entry.gives : !GIVES_NOTHING.has(step.name)) : (entry?.gives === true && step.form !== "endrepeat") || step.slots.some((slot) => slot.key === "choose"));
  if (!gives && !step.result) return null;
  const text = textFor(step.result);
  return {
    key: "result", label: step.kind === "approve" ? "What is chosen is called" : "Save the result as", type: "name", slot: null, text, required: false, help: step.kind === "approve" ? "The steps inside use it by this name" : (entry?.returns ?? ""), removable: text !== "" && step.kind !== "approve",
    proposed: freeName(step, ctx, entry?.result ?? "result"),
  };
}

/** `$count`, or `$count2` when the workflow has a `$count` already. */
function freeName(step: Step, ctx: Ctx, wanted: string): string {
  const { script } = ctx;
  const used = new Set<string>();
  const own = placeOfStep(script, step.id)?.part;
  for (const part of script.parts) {
    if (part !== own && (part.kind === "def" || own?.kind === "def")) continue;
    for (const param of part.params) used.add(param.name);
    walk(part, (one) => {
      if (one.id !== step.id) for (const name of makesOf(one)) used.add(name);
    });
  }
  let name = `$${wanted}`;
  for (let number = 2; used.has(name); number++) name = `$${wanted}${number}`;
  return name;
}
