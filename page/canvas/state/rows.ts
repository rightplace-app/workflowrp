/**
 * The list below a field: first what was typed, as it will stand in the script, then the names that
 * have it in them. The same list for a value on the card and in the panel, and for the card in which a
 * new step is written. The keys go through it here, so nothing on the page has to be asked for a row.
 */
import { entryOf, find } from "../model/catalog.ts";
import type { CatalogStep } from "../model/catalog.ts";
import { asText, uses } from "../model/edit.ts";
import { endsInDot } from "../model/edit-text.ts";
import type { ValueKind } from "../model/edit.ts";
import { namesAt } from "../model/names.ts";
import type { Named } from "../model/names.ts";
import { placeOfStep, readScript, readValue, stepsOf, walk } from "../model/read.ts";
import { stopsOf } from "../model/runner.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Slot } from "../model/types.ts";
import type { Adding, Typing } from "./types.ts";
import { canBeEmpty, emptied, heldAt, isNamePlace, isNothing, nameFrom, readings } from "./values.ts";
import type { Desk, Held } from "./values.ts";

export interface ValueRow {
  /** A kind of value, or for a name: give it to all steps (`rename`), only to this one (`here`), or leave it (`keep`). */
  kind: ValueKind | "rename" | "here" | "keep";
  /** "Number", "Rename in all 3 steps". */
  label: string;
  /** What is written when it is taken. */
  text: string;
  /** The heading above it: "Names", "Lists"; "" for the first rows. */
  group: string;
  /** For a name: its kind, and the step or part that makes it. */
  about?: string;
  by?: string;
  /** It has parts, and whether they are shown; `part` is one of them: ".id". */
  opens?: "open" | "shut";
  part?: string;
}

const KINDS: Record<ValueKind, string> = { text: "Text", number: "Number", name: "Name", flag: "Yes or no", empty: "Nothing", list: "List", object: "Object", formula: "Formula" };

/** The part of the script a step belongs to. */
export const partOfStep = (ctx: Ctx, id: string): string => placeOfStep(ctx.script, id)?.part.id ?? (ctx.script.parts.some((part) => part.id === id) ? id : "main");

/** Two steps at least: with one there is nothing to rename everywhere. */
const countOf = (count: number): string => (count === 2 ? "both steps" : `all ${count} steps`);

/** The rows for what is being typed. Empty for a note, a title, and where only words are meant. */
export function valueRows(desk: Desk, typing: Typing): ValueRow[] {
  const held = heldAt(desk, typing.at);
  if (!held || held.plain) return [];
  const draft = desk.unfinished.find((one) => one.id === typing.at.step);
  const names = namesAt(desk.ctx.script, draft ? draft.place : typing.at.step);
  if (isNamePlace(held)) return nameRows(desk.ctx, typing, held, names, draft !== undefined);
  const typed = typedRows(typing, held);
  return [...typed, ...namedRows(typing, held, names, typed.length > 0)];
}

/** The values a field offers by itself: yes and no, or what the step knows. */
const offers = (held: Held): [label: string, text: string][] =>
  held.type === "flag" ? [["Yes", "true"], ["No", "false"]] : held.named.length > 0 ? held.named.map(({ name, text }) => [name, text]) : held.choices.map((one) => [one, held.type === "number" ? one : asText(one)]);

function offered(held: Held, words: string): [label: string, text: string][] {
  const some = offers(held);
  const begin = some.filter(([label]) => label.toLowerCase().startsWith(words));
  return [...begin, ...some.filter((one) => !begin.includes(one) && one[0].toLowerCase().includes(words))];
}

const onlyName = (typed: string): boolean => /^\$[\w.]*$/.test(typed.trim());

function typedRows({ text: typed, fresh }: Typing, held: Held): ValueRow[] {
  const rows: ValueRow[] = [];
  const add = (kind: ValueKind, label: string, text: string) => void (rows.some((row) => row.text === text) || rows.push({ kind, label, text, group: "" }));
  if (!fresh && onlyName(typed)) return rows;
  if (!fresh && typed === "" && canBeEmpty(held)) add("text", "Empty text", '""');
  for (const [label, text] of offered(held, fresh ? "" : typed.trim().toLowerCase())) add(held.type === "flag" ? "flag" : held.type === "number" ? "number" : "text", label, text);
  if (!isNothing(typed, held) && !onlyName(typed)) {
    // Where only a few words can stand, another text is no choice.
    const isKnown = (text: string) => held.named.length > 0 ? held.named.some((one) => one.text === text) : held.choices.length === 0 || held.choices.some((one) => asText(one) === text);
    const list = readings(typed, held).list.filter(({ kind, text }) => kind !== "text" || isKnown(text));
    // Yes in a field for anything: its other side is one press away, too.
    if (list[0]?.kind === "flag") for (const text of list[0].text === "true" ? ["true", "false"] : ["false", "true"]) add("flag", text === "true" ? "Yes" : "No", text);
    for (const { kind, text } of list) add(kind, text.startsWith("`") && !held.text.startsWith("`") ? "Text with names filled in" : KINDS[kind], text);
  }
  return rows;
}

/** The names that exist here. `$or` finds `$order`, `st` finds `$order.status`. Their heading is only there to part them from what stands above. */
function namedRows(typing: Typing, held: Held, names: readonly Named[], hasOthers: boolean): ValueRow[] {
  if (held.written) return [];
  const typed = typing.fresh ? "" : typing.text.trim();
  const only = typed.startsWith("$");
  const [start, ...rest] = typed.replace(/^\$/, "").toLowerCase().split(".");
  const behind = rest.length > 0 ? `.${rest.join(".")}` : null;
  const was = readValue(held.text);
  const rowsOf = (group: string, some: readonly Named[]) => some.flatMap((one): ValueRow[] => {
    const name = one.name.slice(1).toLowerCase();
    const fits = behind !== null ? name === start : name.includes(start);
    const parts = one.parts.filter((part) => part.toLowerCase().startsWith(behind ?? `.${start}`));
    if (!fits && (only || behind !== null || start.length < 2 || parts.length === 0)) return [];
    const isOpen = one.parts.length > 0 && (typing.open === one.name || (typed === "" ? was?.type === "name" && was.name === one.name : start !== ""));
    const row = { kind: "name", label: one.name, text: one.name, group, about: one.kind, by: one.by } as const;
    const shownParts = !isOpen ? [] : typed !== "" && (behind !== null || !fits) ? parts : one.parts;
    return [{ ...row, ...(one.parts.length > 0 ? { opens: isOpen ? "open" : "shut" } : {}) }, ...shownParts.map((part): ValueRow => ({ ...row, label: part, text: one.name + part, about: "", part }))];
  });
  let rows: ValueRow[];
  if (held.type === "list") {
    const lists = names.filter((one) => one.kind === "list");
    rows = [...rowsOf("Lists", lists), ...rowsOf(lists.length > 0 ? "Other names" : "Names", names.filter((one) => one.kind !== "list"))];
  } else rows = rowsOf(!hasOthers ? "" : typing.fresh ? "Or a name" : "Names", names);
  // A name that no step makes can still be meant: it may come from outside.
  if (only && readValue(typed)?.type === "name" && !endsInDot(typed) && !rows.some((row) => row.text === typed)) rows.push({ kind: "name", label: typed, text: typed, group: rows.length > 0 ? "As it is typed" : "", about: typed === "$" ? "the last value" : "no step makes it" });
  return rows;
}

/** The rows for a name that a step makes. */
function nameRows(ctx: Ctx, { at, text: typed, fresh }: Typing, held: Held, names: readonly Named[], isNew: boolean): ValueRow[] {
  const name = nameFrom(typed, at.key);
  const old = held.text;
  const rows: ValueRow[] = [];
  if (name === null) {
    if (held.proposed !== "" && typed.trim() === "") rows.push({ kind: "here", label: "A new name", text: held.proposed, group: "" });
  } else if (name === old) rows.push({ kind: "keep", label: "Keep", text: name, group: "" });
  else {
    // `$order.total` is a place in a value, and a step that is not in the script yet has no readers.
    const all = isNew || old === "" || /[.[]/.test(old + name) ? 0 : uses(ctx.script, partOfStep(ctx, at.step), old).length;
    // The name of what a function gets is the same one in all its steps, or it is another one.
    if (at.key.startsWith("param:") && old !== "") rows.push({ kind: "rename", label: "Rename", text: name, group: "" });
    else if (all > 1) rows.push({ kind: "rename", label: `Rename in ${countOf(all)}`, text: name, group: "" }, { kind: "here", label: "Use another name, only here", text: name, group: "" });
    else rows.push({ kind: "here", label: old === "" ? "A new name" : "Rename", text: name, group: "" });
  }
  if (old !== "" || (at.key !== "name" && at.key !== "result")) return rows;
  const words = fresh ? "" : typed.trim().replace(/^\$/, "").toLowerCase();
  const again = names.filter((one) => one.how === "step" && one.name.toLowerCase().includes(words) && one.name !== name).slice(0, 5);
  return [...rows, ...again.map((one): ValueRow => ({ kind: "here", label: one.name, text: one.name, group: "Or set one that exists again", about: one.kind, by: one.by }))];
}

/**
 * The row that is marked when nobody has moved yet; -1 for none: then Enter takes nothing one did not ask for.
 * Where a step needs a list and has none, the nearest one is marked at once: hardly anybody types its name.
 */
export function firstRow(desk: Desk, typing: Typing, rows: readonly ValueRow[]): number {
  const held = heldAt(desk, typing.at);
  if (!held || rows.length === 0) return -1;
  if (typing.fresh) return held.text !== "" ? rows.findIndex((row) => row.text === held.text) : held.required && held.type === "list" ? rows.findIndex((row) => row.about === "list") : -1;
  if (isNothing(typing.text, held)) {
    // Enter takes what leaving the field would write, too.
    const what = emptied(held);
    return held.text === "" || typeof what === "string" || !what.text ? -1 : rows.findIndex((row) => row.kind === "text");
  }
  if (isNamePlace(held)) return nameFrom(typing.text, typing.at.key) === null ? -1 : 0;
  if (onlyName(typing.text)) return nearest(typing.text.trim().toLowerCase(), rows);
  if (offered(held, typing.text.trim().toLowerCase()).length > 0) return 0;
  return readings(typing.text, held).first === null ? -1 : 0;
}

/** `$order` marks `$order`, though `$orders` stands above it, and `$order.st` marks its part ".status". */
function nearest(typed: string, rows: readonly ValueRow[]): number {
  const same = rows.findIndex((row) => row.by !== undefined && row.text.toLowerCase() === typed);
  if (same >= 0 || !typed.includes(".")) return Math.max(same, 0);
  const part = rows.findIndex((row) => row.part !== undefined);
  return part >= 0 ? part : typed.endsWith(".") ? -1 : rows.length - 1;
}

/* -------------------------------------------------------------- a new step */

export type AddRow =
  /** A line of the language, typed whole: `log "Hello"`. */
  | { kind: "line"; text: string }
  | { kind: "step"; entry: CatalogStep };

/** What fits to what was typed in the card for a new step, the best first. */
export function addRows(ctx: Ctx, { text }: Pick<Adding, "text">): AddRow[] {
  const line = lineOf(ctx, text);
  return [...(line === null ? [] : [{ kind: "line" as const, text: line }]), ...find(ctx.catalog, text).map((entry) => ({ kind: "step" as const, entry }))];
}

/** Somebody who knows the language writes `math.add $a 1`. Words that only look like it are looked up instead. */
function lineOf(ctx: Ctx, typed: string): string | null {
  const text = typed.trim();
  if (!/\s|\(/.test(text)) return null;
  const script = readScript(`${text}\n`);
  const [step, more] = stepsOf(script.parts[0].list);
  if (!step || more || script.parts.length > 1 || script.problems.length > 0 || step.note || step.slots.length === 0) return null;
  const isStep = step.kind !== "code" && step.kind !== "value" && (step.kind !== "call" || entryOf(ctx.catalog, step) !== null);
  return isStep && !step.slots.some(isWord) && stopsOf(script.text).length === 0 ? text : null;
}

/** `hello` without quotes. The language would call something of that name. */
const isWord = ({ expr }: Slot): boolean => expr.type === "call" && !expr.brackets;

/** Whether text that was pasted is a piece of a workflow, and not a sentence out of a letter: nearly any two words can be read as a call. */
export function isScript(ctx: Ctx, text: string): boolean {
  const script = readScript(text);
  if (script.problems.some((problem) => problem.locks) || !script.parts.some((part) => stepsOf(part.list).length > 0)) return false;
  const own = new Set(script.parts.filter((part) => part.kind === "def").map((part) => part.name));
  let right = true;
  for (const part of script.parts) {
    walk(part, (step) => {
      if (step.kind === "code" || step.kind === "value") right = false;
      else if (step.kind === "call" && !own.has(step.name) && entryOf(ctx.catalog, step) === null) right &&= step.slots.length > 0 && !step.slots.some(isWord);
    });
  }
  return right;
}
