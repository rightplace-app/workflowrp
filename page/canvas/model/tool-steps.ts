/**
 * The tools of the installed Applets as steps. Nothing is written here for any Applet: what it declares of its tools,
 * their names, schemas and words, makes the step and its form.
 */
import { plainLabel } from "./catalog.ts";
import type { CatalogStep, ValueType } from "./catalog.ts";
import { partAt, putEntry, removeRow } from "./pieces.ts";
import type { Expr, Script, Step } from "./types.ts";

/** A tool as RightPlace tells of it (`tools.list`). */
export interface AppletTool {
  name: string;
  description: string;
  category: string;
  scope: "global" | "resource";
  access: "read" | "change" | "destructive";
  paramsSchema: unknown;
  returnsSchema: unknown;
  /** Of a tool without a Resource of its own: the field that names the one it works on. */
  resourceParam?: string | null;
}
export interface AppletTools {
  id: string;
  name: string;
  /** What its Resources are, such as "docs". Its picture is theirs. */
  resourceTypes: string[];
  /** The words for its categories. */
  categories: Record<string, string>;
  tools: AppletTool[];
}

/** One field of the object a tool takes. */
export interface ToolField {
  name: string;
  label: string;
  help: string;
  type: ValueType;
  required: boolean;
  /** The values it can have, as the script writes them. */
  choices?: readonly string[];
  /** The fields of an object whose entries are known. */
  fields?: readonly ToolField[];
  /** What each item of a list is. */
  item?: ToolField;
}

export interface ToolFacts {
  applet: { id: string; name: string; isOurs: boolean };
  /** The heading it stands under in the group of its Applet. */
  heading: string;
  access: AppletTool["access"];
  /** Where the object with its fields stands: behind the Resource, or first. */
  fieldsKey: "arg:0" | "arg:1";
  fields: readonly ToolField[];
  resourceParam: string | null;
}

type Schema = Record<string, unknown>;
const isSchema = (value: unknown): value is Schema => typeof value === "object" && value !== null && !Array.isArray(value);
const RESOURCE = "resourceId";
/** What is made by RightPlace itself (rule 72 of its rules: two authors, and the domain of one of them). */
const OURS = new Set(["@rightplace", "@wiredwp", "@wiredwp.com"]);
const isOurs = (id: string): boolean => OURS.has(id.split("/")[0]!);
/** Deeper than this an object is one value. */
const DEEPEST = 5;

const TYPES: Record<string, ValueType> = { string: "text", integer: "number", number: "number", boolean: "flag", array: "list", object: "object" };

/** One of several forms, without "nothing": when only one is left, it is that one. */
function plainOf(schema: Schema, root: Schema): Schema {
  for (const word of ["anyOf", "oneOf"]) {
    const forms = schema[word];
    if (!Array.isArray(forms)) continue;
    const some = forms.map((one) => resolved(one, root)).filter((one) => one.type !== "null");
    return some.length === 1 ? { ...plainOf(some[0], root), ...(schema.description ? { description: schema.description } : {}) } : { description: schema.description };
  }
  const { type } = schema;
  if (!Array.isArray(type)) return schema;
  const some = type.filter((one) => one !== "null");
  return { ...schema, type: some.length === 1 ? some[0] : undefined };
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const written = (value: unknown): string => JSON.stringify(value);

/** What `{"$ref": "#/properties/id"}` stands for. One that leads back to itself ends somewhere. */
function resolved(given: unknown, root: Schema): Schema {
  let schema = isSchema(given) ? given : {};
  for (let times = 0; typeof schema.$ref === "string" && times < 10; times++) {
    const { $ref, ...own } = schema;
    const steps = ($ref as string).startsWith("#/") ? ($ref as string).slice(2).split("/").map((step) => step.replaceAll("~1", "/").replaceAll("~0", "~")) : null;
    const found = steps?.reduce<unknown>((at, step) => (isSchema(at) ? at[step] : undefined), root);
    schema = { ...(isSchema(found) ? found : {}), ...own };
  }
  return schema;
}

function fieldFrom(name: string, given: unknown, required: boolean, deep: number, root: Schema): ToolField {
  const schema = plainOf(resolved(given, root), root);
  const type = TYPES[text(schema.type)] ?? "any";
  const choices = Array.isArray(schema.enum) ? schema.enum.filter((one) => one !== null && typeof one !== "object").map(written) : schema.const !== undefined && schema.const !== null ? [written(schema.const)] : [];
  const fields = type === "object" && deep < DEEPEST ? fieldsIn(schema, root, deep + 1) : [];
  return {
    name, label: plainLabel(name) || name, help: text(schema.description), required,
    type: choices.length > 0 && type === "any" ? "text" : type,
    ...(choices.length > 0 ? { choices } : {}),
    ...(fields.length > 0 ? { fields } : {}),
    ...(type === "list" && deep < DEEPEST && isSchema(schema.items) ? { item: fieldFrom("", schema.items, true, deep + 1, root) } : {}),
  };
}

/** The needed ones first, each as the Applet has them in order. */
function fieldsIn(schema: Schema, root = schema, deep = 0): ToolField[] {
  const needed = new Set(Array.isArray(schema.required) ? schema.required : []);
  const all = Object.entries(isSchema(schema.properties) ? schema.properties : {}).map(([name, one]) => fieldFrom(name, one, needed.has(name), deep, root));
  return [...all.filter((field) => field.required), ...all.filter((field) => !field.required)];
}

/** What stands for something in a template can not stand in a name. */
const plain = (words: string): string => words.replace(/[[\](){}*|/]/g, " ").replace(/\s+/g, " ").trim();

const GIVES: Record<string, string> = { string: "A text", number: "A number", integer: "A number", boolean: "Yes or no", array: "A list" };
/** "An object with path, label". */
function givesOf(schema: unknown): string {
  if (!isSchema(schema)) return "What the tool answers";
  const names = Object.keys(isSchema(schema.properties) ? schema.properties : {});
  return names.length > 0 ? `An object with ${names.join(", ")}` : (GIVES[text(schema.type)] ?? "What the tool answers");
}

/** The tools as steps, by Applet. `taken`: the headings of the list that are there already. */
export function toolSteps(applets: readonly AppletTools[], taken: readonly string[] = []): CatalogStep[] {
  const used = new Set(taken);
  return [...applets].sort((a, b) => a.name.localeCompare(b.name) || Number(isOurs(b.id)) - Number(isOurs(a.id)) || a.id.localeCompare(b.id)).flatMap((applet) => {
    const name = plain(applet.name) || applet.id;
    const group = used.has(name) ? `${name} (${applet.id})` : name;
    used.add(group);
    const about = { id: applet.id, name, isOurs: isOurs(applet.id) };
    const steps = applet.tools.filter((tool) => tool.access !== "destructive").map((tool) => toolStep(tool, applet, about, group));
    // One category has its tools together, in the order in which the first of each came.
    const order = [...new Set(steps.map((step) => step.tool!.heading))];
    return order.flatMap((heading) => steps.filter((step) => step.tool!.heading === heading));
  });
}

function toolStep(tool: AppletTool, applet: AppletTools, about: ToolFacts["applet"], group: string): CatalogStep {
  const schema = isSchema(tool.paramsSchema) ? tool.paramsSchema : {};
  const all = fieldsIn(schema);
  const isOnResource = tool.scope === "resource" || all.some((field) => field.name === RESOURCE && field.required);
  const fields = isOnResource ? all.filter((field) => field.name !== RESOURCE) : all;
  const verb = tool.name.slice(tool.name.lastIndexOf(".") + 1);
  const name = plain(plainLabel(verb));
  const fieldsKey = isOnResource ? "arg:1" : "arg:0";
  return {
    id: tool.name, name, verb: `${about.name}: ${name}`, module: "applet", group, icon: applet.resourceTypes[0] ? `resource:${applet.resourceTypes[0]}` : "Box",
    help: tool.description, words: [applet.id, about.name, "applet", "tool"].map((word) => word.toLowerCase()),
    sentence: `*${about.name}: ${name}*${isOnResource ? " in {0}" : ""}`,
    values: [
      ...(isOnResource ? [{ key: "arg:0", label: "Resource", type: "text" as const, required: true, help: "Where the tool works", resource: applet.resourceTypes }] : []),
      ...(fields.length > 0 ? [{ key: fieldsKey, label: "Fields", type: "object" as const, required: false, help: fields.map((field) => field.name).join(", ") }] : []),
    ],
    gives: true, result: "result", returns: givesOf(tool.returnsSchema),
    tool: {
      applet: about, heading: plain(applet.categories[tool.category] ?? plainLabel(tool.category)) || "Tools", access: tool.access, fieldsKey, fields,
      resourceParam: isOnResource ? null : (tool.resourceParam ?? (all.some((field) => field.name === RESOURCE) ? RESOURCE : null)),
    },
  };
}

/** The needed fields that are not filled in: "Items", "Items, Label". Only what can be said for sure. */
export function missingFields(script: Script, step: Step, { fields, fieldsKey }: ToolFacts): string[] {
  const slot = step.slots.find((one) => one.key === fieldsKey);
  if (slot && slot.expr.type !== "object") return [];
  return missingIn(slot?.expr, fields, (at) => script.text[at] ?? "");
}
function missingIn(expr: Expr | undefined, fields: readonly ToolField[], letterAt: (at: number) => string): string[] {
  const entries = expr?.type === "object" ? expr.entries : [];
  // `{[$name]: 1}` can be any of them.
  if (entries.some((entry) => letterAt(entry.keySpan.from) === "[")) return [];
  return fields.flatMap((field): string[] => {
    const own = entries.find((entry) => entry.key === field.name)?.value;
    if (!own) return field.required ? [field.label] : [];
    if (own.type === "object" && field.fields) return missingIn(own, field.fields, letterAt);
    if (own.type === "list" && field.item?.fields) return [...new Set(own.items.flatMap((item) => (item.type === "object" ? missingIn(item, field.item!.fields!, letterAt) : [])))];
    return [];
  });
}

/** What a new item of a list is before something is typed. */
export const startOf = (field: ToolField | undefined): string => {
  if (field?.choices) return field.choices[0]!;
  return field?.type === "number" ? "0" : field?.type === "flag" ? "true" : field?.type === "list" ? "[]" : field?.type === "object" ? "{}" : '""';
};

/* ------------------------------------------- one field, by its own name */

/**
 * The key of a field of a tool: `arg:1.folder`, `arg:1.items.0.label`. The field stands in the script only as an entry of an object,
 * and one that is empty stands nowhere. With a key of its own it is read and written as every other value of a step.
 */
export const fieldKey = (slot: string, names: readonly string[]): string => [slot, ...names.map((name) => encodeURIComponent(name).replaceAll(".", "%2E"))].join(".");
export function fieldOfKey(key: string): { slot: string; names: string[] } | null {
  const [, slot, rest] = /^(arg:[01])\.(.+)$/s.exec(key) ?? [];
  return slot === undefined ? null : { slot, names: rest!.split(".").map(decodeURIComponent) };
}

/** What the Applet says of the field; nothing for an entry it does not know. */
export function toolFieldAt(tool: ToolFacts, names: readonly string[]): ToolField | undefined {
  let fields: readonly ToolField[] | undefined = tool.fields;
  let now: ToolField | undefined;
  for (const name of names) {
    now = now?.item ?? fields?.find((field) => field.name === name);
    fields = now?.fields;
  }
  return now;
}

/** Where it stands in the object, as `Expr` counts; null when it is not there. */
export function placeIn(whole: string, names: readonly string[]): number[] | null {
  const path: number[] = [];
  for (const name of names) {
    const here = partAt(whole, path);
    const index = here?.type === "object" ? here.entries.findIndex((entry) => entry.key === name) : here?.type === "list" && /^\d+$/.test(name) && Number(name) < here.items.length ? Number(name) : -1;
    if (index < 0) return null;
    path.push(index);
  }
  return path;
}

/** The object with this field set, or without it for `null`. `""`: nothing is left of it. Null when that can not be. */
export function withField(whole: string, names: readonly string[], text: string | null): string | null {
  const object = whole.trim() === "" ? "{}" : whole;
  const around = placeIn(object, names.slice(0, -1));
  const own = placeIn(object, names);
  if (!around) return null;
  if (text === null) {
    const left = own ? removeRow(object, around, own.at(-1)!) : object;
    return left !== null && around.length === 0 && /^\{\s*\}$/.test(left) ? "" : left;
  }
  const old = own && partAt(object, own);
  if (!old) return partAt(object, around)?.type === "object" ? putEntry(object, around, names.at(-1)!, text) : null;
  const next = object.slice(0, old.span.from) + text + object.slice(old.span.to);
  // The text has to stand for this one value, and not for more of the object.
  const now = partAt(next, own);
  return now && next.slice(now.span.from, now.span.to) === text ? next : null;
}
