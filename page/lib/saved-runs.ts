/** A saved run: a workflow, and the values that are set when it begins. The workflow itself stays as it is. */
import { askedWithout, makesOf, missing } from "../canvas/model/names.ts";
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

const NAME = /^[A-Za-z_]\w{0,63}$/;

/** What is wrong with a value as it is typed; "" when nothing is. */
export function wrongWith(typed: TypedValue, all: readonly TypedValue[]): string {
  if (typed.name === "") return "Give it the name it has in the workflow";
  if (!NAME.test(typed.name)) return "A name has letters, digits and _, and begins with no digit";
  if (all.filter((one) => one.name === typed.name).length > 1) return `$${typed.name} is there twice`;
  if (typed.kind === "resource" && typed.text === "") return "Choose a Resource";
  if (typed.kind === "number" && (typed.text.trim() === "" || !Number.isFinite(Number(typed.text)))) return "This is no number";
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

/** The fields for a workflow: those it needs first, then what was there besides. */
export function fieldsFor(wanted: readonly string[], had: readonly TypedValue[]): TypedValue[] {
  return [...wanted.map((name) => had.find((one) => one.name === name) ?? { name, kind: "text" as const, text: "" }), ...had.filter((one) => !wanted.includes(one.name))];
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
