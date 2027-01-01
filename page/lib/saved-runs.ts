/** A saved run: a workflow, and the values that are set when it begins. The workflow itself stays as it is. */
import { askedWithout, makesOf, missing } from "../canvas/model/names.ts";
import type { Ask } from "../canvas/model/asks.ts";
import { walk } from "../canvas/model/read.ts";
import type { Script } from "../canvas/model/types.ts";

/** `resource`: the id of one. `other`: any JSON, such as a list. */
export type ValueKind = "text" | "number" | "yesno" | "resource" | "other";
/** `name` as in the script, without "$". */
export interface RunValue { name: string; kind: ValueKind; value: unknown; /** What the Resource was called when the run began. */ title?: string }
export interface SavedRun { id: string; name: string; workflow: string; values: RunValue[]; createdAt: number; updatedAt: number }
/** A value as it is typed. */
export interface TypedValue { name: string; kind: ValueKind; text: string }

export const KINDS: readonly { kind: ValueKind; label: string }[] = [
  { kind: "resource", label: "Resource" }, { kind: "text", label: "Text" }, { kind: "number", label: "Number" }, { kind: "yesno", label: "Yes or no" }, { kind: "other", label: "List or other" },
];

/* ------------------------------------------------------------- whose run it is */

/** The runner knows a run by its workflow. A saved run is one of its own beside that of the editor. */
export const runKey = (workflow: string, saved: string): string => `${workflow}#${saved}`;
export function readKey(key: string): { workflow: string; saved: string | null } {
  const at = key.indexOf("#");
  return at < 0 ? { workflow: key, saved: null } : { workflow: key.slice(0, at), saved: key.slice(at + 1) };
}

/* ---------------------------------------------------------------- the values */

/** The names the steps of the workflow read and nobody gives a value, in the order they are read. */
export function wantedOf(script: Script): string[] {
  const gone = missing(script);
  const names = new Set<string>();
  const [main] = script.parts;
  // What is sent along ("$1", "$args") is no value of a workflow.
  const add = (name: string) => void (/^\$[A-Za-z_]\w*$/.test(name) && name !== "$args" && names.add(name.slice(1)));
  // A question fills in a name also where it stands in quotes.
  walk(main, (step) => (step.kind === "ask" || step.kind === "approve" ? askedWithout(script, step.id) : gone.get(step.id))?.forEach(add));
  return [...names];
}

/** The names the workflow gives a value itself: what is set before counts only until then. */
export function ownOf(script: Script): Set<string> {
  const names = new Set<string>();
  walk(script.parts[0], (step) => makesOf(step).forEach((name) => names.add(name.replace(/^\$/, ""))));
  return names;
}

const KIND_OF: Record<string, ValueKind> = { number: "number", bool: "yesno", boolean: "yesno", resource: "resource", json: "other", array: "other", multiselect: "other" };
/** The kinds of the language's own form, as a saved run keeps them. One that is not known here is a text, as it is there. */
export const kindOfAsk = ({ kind }: Ask): ValueKind => KIND_OF[kind] ?? "text";
/** An empty text is a value of its own. An empty date or choice is none. */
const canBeEmpty = (ask: Ask): boolean => kindOfAsk(ask) === "text" && ask.choices.length === 0 && ask.kind !== "date" && ask.kind !== "datetime";

/** What the field for it begins with. */
function firstOf(ask: Ask): TypedValue {
  const { name, initial } = ask;
  const kind = kindOfAsk(ask);
  if (kind === "yesno") return { name, kind, text: initial === true ? "yes" : "no" };
  const fits = kind === "number" ? typeof initial === "number" : kind === "other" ? initial !== undefined : initial !== undefined && typeof initial !== "object" && (kind === "text" || typeof initial === "string");
  return { name, kind, text: !fits ? "" : kind === "other" ? JSON.stringify(initial) : String(initial) };
}
const isLeftOut = (ask: Ask, { kind, text }: TypedValue): boolean => kind !== "yesno" && (text.trim() === "" || (ask.kind === "multiselect" && text === "[]"));

const NAME = /^[A-Za-z_]\w{0,63}$/;

/** What is wrong with a value as it is typed; "" when nothing is. `ask`: what the workflow says of it. */
export function wrongWith(typed: TypedValue, all: readonly TypedValue[], ask?: Ask): string {
  if (ask && isLeftOut(ask, typed)) return !ask.isRequired ? "" : typed.kind === "resource" ? "Choose a Resource" : ask.choices.length > 0 || ask.kind === "date" || ask.kind === "datetime" ? "Choose one" : "Fill this in";
  if (typed.name === "") return "Give it the name it has in the workflow";
  if (!NAME.test(typed.name)) return "A name has letters, digits and _, and begins with no digit";
  if (all.filter((one) => one.name === typed.name).length > 1) return `$${typed.name} is there twice`;
  if (typed.kind === "resource" && typed.text === "") return "Choose a Resource";
  if (typed.kind === "number" && (typed.text.trim() === "" || !Number.isFinite(Number(typed.text)))) return "This is no number";
  if (ask && typed.kind === "number") {
    if (ask.min !== null && Number(typed.text) < ask.min) return `Not less than ${ask.min}`;
    if (ask.max !== null && Number(typed.text) > ask.max) return `Not more than ${ask.max}`;
  }
  if (ask && typed.kind === "text" && ask.choices.length > 0 && !ask.choices.includes(typed.text)) return "Choose one of the list";
  if (typed.kind === "other") {
    try {
      if (JSON.parse(typed.text) === null) return "Leave it out instead";
    } catch {
      return 'Write it as JSON, such as ["a", "b"]';
    }
  }
  return "";
}

/** Only for values with which nothing is wrong. */
export const valueOf = ({ name, kind, text }: TypedValue): RunValue => ({ name, kind, value: kind === "number" ? Number(text) : kind === "yesno" ? text === "yes" : kind === "other" ? (JSON.parse(text) as unknown) : text });
export const typedOf = ({ name, kind, value }: RunValue): TypedValue => ({ name, kind, text: kind === "yesno" ? (value ? "yes" : "no") : kind === "other" ? JSON.stringify(value) : String(value) });
/** Another kind keeps what was typed where that can still be meant. */
export const withKind = (typed: TypedValue, kind: ValueKind): TypedValue => ({ ...typed, kind, text: kind === "yesno" ? "yes" : kind === "resource" || typed.kind === "resource" || typed.kind === "yesno" ? "" : typed.text });

const YES = new Set(["yes", "true", "1", "on"]);
const NO = new Set(["no", "false", "0", "off", ""]);
/**
 * A saved value, for a workflow that asks for another kind by now. Nobody is there to look at it, so it keeps what
 * it means; what can not be kept is not guessed: then the script's own value counts.
 */
function asAsked(old: TypedValue, ask: Ask): TypedValue {
  const kind = kindOfAsk(ask);
  const said = old.text.trim().toLowerCase();
  const text = old.kind === kind ? old.text
    : kind === "yesno" ? (YES.has(said) ? "yes" : NO.has(said) ? "no" : null)
    : old.kind === "yesno" ? (kind === "text" ? String(old.text === "yes") : null)
    : kind === "resource" || (old.kind === "resource" && kind !== "text") ? null : old.text;
  if (text === null) return firstOf(ask);
  if (ask.kind !== "multiselect" || ask.choices.length === 0) return { name: ask.name, kind, text };
  // Only the choices there are: another one could not be seen, and not be taken away.
  try {
    const list = JSON.parse(text) as unknown;
    return { name: ask.name, kind, text: JSON.stringify(Array.isArray(list) ? list.filter((one) => ask.choices.includes(String(one))) : []) };
  } catch {
    return firstOf(ask);
  }
}

/** The fields for a workflow: what it asks for, then what it reads and nobody gives, then what was there besides. */
export function fieldsFor(wanted: readonly string[], had: readonly TypedValue[], asks: readonly Ask[] = []): TypedValue[] {
  const ofAsk = (ask: Ask): TypedValue => {
    const old = had.find((one) => one.name === ask.name);
    return old ? asAsked(old, ask) : firstOf(ask);
  };
  const isNamed = (name: string) => wanted.includes(name) || asks.some((ask) => ask.name === name);
  return [...asks.map(ofAsk), ...wanted.map((name) => had.find((one) => one.name === name) ?? { name, kind: "text" as const, text: "" }), ...had.filter((one) => !isNamed(one.name))];
}

/** What is saved of the fields, when nothing is wrong with them: one that was left empty is left out. */
export const keptOf = (values: readonly TypedValue[], asks: readonly Ask[]): RunValue[] => values.filter((typed) => {
  const ask = asks.find((one) => one.name === typed.name);
  return !ask || !isLeftOut(ask, typed) || canBeEmpty(ask);
}).map(valueOf);

/**
 * What a run begins with: the given values, and for what is not among them what the script says itself.
 * `wrong`: what it asks for and can not begin without, or what does not fit what it asks for any more.
 */
export function readyOf(values: readonly RunValue[], asks: readonly Ask[]): { values: RunValue[]; wrong: Ask[] } {
  const had = values.map(typedOf);
  const all = fieldsFor([], had, asks);
  const wrong = asks.filter((ask) => wrongWith(all.find((one) => one.name === ask.name)!, all, ask) !== "");
  return { wrong, values: wrong.length > 0 ? [...values] : keptOf(all, asks).map((one) => {
    const given = values.find((other) => other.name === one.name && other.kind === one.kind && other.value === one.value);
    return given ?? one;
  }) };
}

/** As the program takes them. */
export const varsOf = (values: readonly RunValue[]): Record<string, unknown> => Object.fromEntries(values.map(({ name, value }) => [name, value]));

/** A value in a few words. `nameOf`: of a Resource; `null` when there is none with this id. */
export function valueWords({ kind, value, title }: RunValue, nameOf: (id: string) => string | null): string {
  if (kind === "resource") return nameOf(String(value)) ?? title ?? "A Resource that is not here";
  if (kind === "yesno") return value ? "Yes" : "No";
  if (kind === "other") return JSON.stringify(value);
  return String(value) || "Nothing";
}

/** With the names the Resources have now. */
export const titled = (values: readonly RunValue[], nameOf: (id: string) => string | null): RunValue[] => values.map((one) => (one.kind === "resource" ? { ...one, title: nameOf(String(one.value)) ?? undefined } : one));

/** What a person is asked, with the name of a Resource where the step has filled in its id. */
export const withTitles = (text: string, values: readonly RunValue[] = []): string => values.reduce((said, { kind, value, title }) => (kind === "resource" && title && value !== "" ? said.replaceAll(String(value), title) : said), text);
