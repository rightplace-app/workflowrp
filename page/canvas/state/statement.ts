/**
 * The text of a step that was picked from the list, once the values it needs are there.
 *
 * It is not put together from pieces of text here. The shortest right statement is written, and each
 * value goes into it through the same edit that writes it into a script. So quotes, brackets and the
 * place of a value are decided in one place only, the model.
 */
import type { CatalogStep } from "../model/catalog.ts";
import { addPart, addSection, asName, insert, intoFunction, remove, setNamed, setResult, setValue, wrap } from "../model/edit.ts";
import type { WrapKind } from "../model/edit.ts";
import { refuse } from "../model/edit-base.ts";
import { draftFields, isMissing } from "../model/fields.ts";
import { rootsOf } from "../model/edit-lines.ts";
import { follow } from "../model/identity.ts";
import { findStep, placeOfStep, readScript, readValue, stepsOf } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Edit, Script } from "../model/types.ts";
import type { Unfinished } from "./types.ts";
import { isSaid } from "./values.ts";
import { nameOfChoice } from "../model/edit-values.ts";

export const isWrap = (id: string): id is WrapKind => ["if", "for", "count", "while", "repeat", "group", "try", "together"].includes(id);

/** What a step says before anything is filled in. */
const START: Record<string, string> = {
  set: "set $x as 0", default: "default $x as 0", think: "think\n  x\nendthink", emit: 'emit "x"', return: "return", break: "break", continue: "continue", import: 'import "x"',
  ask: 'ask "x"', approve: 'approve "x"', remember: 'remember "x"\nendremember', forget: 'unremember "x"\nendunremember',
};

/** The keys of the values it still needs, in the order of the sentence. */
export const missingIn = (entry: CatalogStep, values: Readonly<Record<string, string>>): string[] =>
  draftFields(entry, values).filter(isMissing).map((field) => field.key);

type Turn = (script: Script, id: string) => Edit;

/** Why a value can not be written, and which one, by the key of the catalog; "" when that is not known. */
export interface Refused { why: string; key: string }

/** One edit after the other on a script of one step. Each has the key of the value it writes. */
function through(start: string, turns: readonly (readonly [key: string, turn: Turn])[]): { text: string } | Refused {
  let script = readScript(start);
  const { id } = stepsOf(script.parts[0].list)[0];
  for (const [key, turn] of turns) {
    const edit = turn(script, id);
    if (!edit.ok) return { why: edit.why, key };
    script = follow(script, readScript(edit.text), edit);
  }
  return { text: script.text };
}

/** The values by the keys of the catalog. A field calls the item of a loop its `name`. */
function byCatalog(entry: CatalogStep, values: Readonly<Record<string, string>>): Record<string, string> {
  const known = (key: string) => entry.values.some((one) => one.key === key);
  return Object.fromEntries(Object.entries(values).filter(([key, text]) => text.trim() !== "" && (known(key) || !isSaid(key))).map(([key, text]) => [key === "name" && !known("name") ? "item" : key === "0:cond" ? "cond" : key, text]));
}

/** The statement, or why it can not be written. */
export function statementFor(entry: CatalogStep, values: Readonly<Record<string, string>>, result: string | null): { text: string } | Refused {
  const given = byCatalog(entry, values);
  const ending: [string, Turn][] = result ? [["result", (script, id) => setResult(script, id, result)]] : [];
  if (isWrap(entry.id)) {
    const kind = entry.id;
    // A block is put around a step, and the step is taken out again: an empty block has to look in a way the language can read.
    const built = through("log 0\n", [["", (script, id) => wrap(script, [id], { kind, values: given })], ["", (script, id) => remove(script, [id])]]);
    return "why" in built || ending.length === 0 ? built : through(built.text, ending);
  }
  const start = START[entry.id];
  const keys = [...entry.values.map((one) => one.key), ...Object.keys(given)].filter((key, index, all) => given[key] !== undefined && all.indexOf(key) === index);
  const args = keys.filter((key) => key.startsWith("arg:")).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const turns = [...keys.filter((key) => !key.startsWith("arg:")), ...args].map((key): [string, Turn] => [key, (script, id) => {
    if (key === "name") return setResult(script, id, given[key]);
    return key.startsWith("named:") ? setNamed(script, id, key.slice(6), given[key]) : setValue(script, id, key, given[key]);
  }]);
  return through(`${start ?? entry.id.replace(/^own:/, "")}\n`, [...turns, ...ending]);
}

/** The edit that puts a finished step where it was begun: new at its place, or around the steps it is to hold. */
export function finishEdit(ctx: Ctx, draft: Unfinished): Edit {
  const { script, catalog } = ctx;
  const entry = catalog.byId.get(draft.entry);
  if (!entry) return refuse("This step is not known any more. Nothing was changed.");
  const { values, place, around, result } = draft;
  switch (entry.adds) {
    case "heading": return addSection(script, place, values.text ?? "");
    case "function": return around.length > 0 ? intoFunction(script, around, values.name ?? "") : addPart(script, "def", values.name ?? "");
    case "event": {
      const event = readValue(values.event ?? "");
      return addPart(script, "on", event?.type === "text" ? event.value : (values.event ?? ""));
    }
  }
  if (around.length > 0 && isWrap(entry.id)) return wrap(script, around, { kind: entry.id, values: byCatalog(entry, values) });
  // The statement is made on its own. Which names are free only the script itself can tell.
  const chosen = entry.id === "approve" && values.choose ? nameOfChoice(script, values.choose) : null;
  const statement = statementFor(entry, values, result ?? chosen);
  return "why" in statement ? refuse(statement.why) : insert(script, place, statement.text);
}

/** The first value of an unfinished step that can not be written; `null` when all of them can. */
export function refusedIn(entry: CatalogStep, { values, result }: Pick<Unfinished, "values" | "result">): Refused | null {
  if (entry.adds) return null;
  const statement = statementFor(entry, values, result);
  return "why" in statement ? statement : null;
}

/**
 * Why this one value can not be written, whatever else will be filled in. The step may still need others,
 * and they are taken as given here.
 */
export function whyRefused(entry: CatalogStep, values: Readonly<Record<string, string>>, key: string): string | null {
  if (entry.adds || isWrap(entry.id) || values[key] === undefined) return null;
  const place = key.startsWith("arg:") ? Number(key.slice(4)) : 0;
  const before = Object.fromEntries(Array.from({ length: place }, (_, index) => [`arg:${index}`, values[`arg:${index}`] || "0"]));
  const refused = refusedIn(entry, { values: { ...before, [key]: values[key] }, result: null });
  return refused?.key === key ? refused.why : null;
}

/** Why these steps can not be put into something, whatever that is; "" when they can. It is asked while a box is drawn over steps, so nothing is tried for it. */
export function whyApart(script: Script, ids: readonly string[]): string {
  const roots = rootsOf(script, ids);
  if (roots.length === 0 || ids.some((id) => findStep(script, id) === null)) return "Finish the step first. Then it can go into a block.";
  const places = roots.map((step) => placeOfStep(script, step.id)!);
  const [first, last] = [places[0], places[places.length - 1]];
  const between = first.list.items.slice(first.index, last.index + 1).filter((item) => item.type !== "section");
  return places.every((place) => place.list === first.list) && between.length === roots.length ? "" : "Choose steps that follow each other.";
}

/** What steps can be put into: a block, or a new function. By its name in the catalog. */
export type PutKind = WrapKind | "def";

/** Whether steps can be put into a block of this kind, or into a function, at all. Its condition or its name is asked for only when they can. */
export function canWrap(ctx: Ctx, ids: readonly string[], kind: PutKind): Edit {
  if (kind === "def") {
    // Any name that is free will do: only what stands around the steps counts here.
    const isTaken = (name: string) => ctx.script.parts.some((part) => part.name === name);
    let name = "theseSteps";
    for (let next = 2; isTaken(name); next++) name = `theseSteps${next}`;
    const edit = intoFunction(ctx.script, ids, name);
    // Nobody has given it a name yet, so the reason does not speak of one.
    return edit.ok ? edit : refuse(edit.why.replaceAll(`"${name}"`, "the function").replace(/(^|[.!?] )the function/g, "$1The function"));
  }
  const sample = { cond: "true", item: "$item", list: "[]", from: "1", to: "2", times: "2" };
  return wrap(ctx.script, ids, { kind, values: sample });
}

/** The name for one item of a list: $orders gives $order, $order.lines gives $line, anything else $item. */
export function itemNameFor(list: string): string {
  const word = /([A-Za-z_]\w*)$/.exec(list.trim())?.[1] ?? "";
  const one = word.replace(/ies$/, "y").replace(/(?<=ss|sh|ch|x)es$/, "").replace(/(?<=[^sui])s$/, "");
  return one !== word && asName(one) ? one : "item";
}
