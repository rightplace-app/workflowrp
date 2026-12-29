/** What a new step has before anybody typed anything, and what it gets by itself while it is filled in. */
import type { CatalogStep } from "../model/catalog.ts";
import { EMPTY_TEST } from "../model/gap.ts";
import type { Script } from "../model/types.ts";
import { itemNameFor } from "./statement.ts";
import type { Unfinished } from "./types.ts";
import { freeName } from "./values.ts";

type Values = Unfinished["values"];

/** These do something, and what they give back is only their answer. Many a workflow has no use for it. */
const ACTS = new Set(["file.write", "file.append", "file.delete", "http.post", "http.put", "http.patch", "http.delete", "env.set"]);
/** These give back the list they were given, with a change. It nearly always is to be the same list afterwards. */
const CHANGES = new Set(["array.push", "array.unshift", "array.set"]);

/** The name under which a step keeps what it gives; `null` when it can do without. A step that does nothing else would be for nothing without one. */
export function resultFor(entry: CatalogStep, values: Values, script: Script, others: readonly Unfinished[]): string | null {
  if (!entry.gives || entry.result === undefined || entry.block || entry.module === "own" || ACTS.has(entry.id)) return null;
  const list = CHANGES.has(entry.id) ? (values["arg:0"] ?? "").trim() : "";
  return /^\$[A-Za-z_]\w*$/.test(list) ? list : freeName(script, entry.result, others.flatMap(({ result }) => result ?? []));
}

/** The key of its condition, for a block that has one. */
export const testOf = (entry: string): string | null => (entry === "if" ? "0:cond" : entry === "while" ? "cond" : null);

export function valuesFor(entry: string, script: Script): Values {
  const test = testOf(entry);
  return test !== null ? { [test]: EMPTY_TEST } : entry === "count" ? { name: freeName(script, "i") } : {};
}

/** The step with one more value, or with `null` with one less. */
export function filled(entry: CatalogStep, draft: Unfinished, key: string, text: string | null, script: Script, others: readonly Unfinished[]): Unfinished {
  if (key === "result") return { ...draft, result: text };
  const { [key]: _was, ...rest } = draft.values;
  const values: Values = text !== null ? { ...rest, [key]: text } : key === testOf(entry.id) ? { ...rest, [key]: EMPTY_TEST } : rest;
  if (entry.id === "for" && values.list && !values.name) values.name = freeName(script, itemNameFor(values.list));
  // A name that somebody chose, or took away, stays as it is.
  const isOffered = draft.result !== null && draft.result === resultFor(entry, draft.values, script, others);
  return { ...draft, values, result: isOffered ? resultFor(entry, values, script, others) : draft.result };
}
