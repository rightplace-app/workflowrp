/**
 * One value of one step: what stands there now, how it is shown in a field, what typed letters can
 * mean there, and the edit that writes it. The card, the panel and the editor all ask here, so a value
 * is never read in one way and written in another.
 */
import { entryOf, valueAt } from "../model/catalog.ts";
import type { ValueType } from "../model/catalog.ts";
import {
  addSection, addWay, asName, asText, childrenOf, guess, purposeOf, removePurpose, removeValue, renameName, renamePart, replaceStep, replaceTest, setDescription, setName, setNamed, setNote,
  setParams, setResult, setSection, setTail, setTitle, setValue, setWayName, statementText, tailText, whyNot,
} from "../model/edit.ts";
import type { Edit, Guess } from "../model/edit.ts";
import { NO_STEP, refuse } from "../model/edit-base.ts";
import { asWritten, BAD_NAME, endsInDot, whyNoValueName } from "../model/edit-text.ts";
import { draftFields, fieldsOf, resultField } from "../model/fields.ts";
import type { Field } from "../model/fields.ts";
import { GAP, hasGap, isGap, isWholeTest, withoutGaps } from "../model/gap.ts";
import { itemOf, saidBy } from "../model/identity.ts";
import { makesOf } from "../model/names.ts";
import { findStep, readValue, textOf, walk } from "../model/read.ts";
import { fieldOfKey, placeIn, toolFieldAt, withField } from "../model/tool-steps.ts";
import { partAt, textAt } from "../model/pieces.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Expr, Part, Script, Step } from "../model/types.ts";
import type { Unfinished, ValueAt } from "./types.ts";

/** What has to be known to say what stands in a field. The script is that of `ctx`. */
export interface Desk { ctx: Ctx; unfinished: readonly Unfinished[] }

/** What stands at one place. */
export interface Held {
  /** As the script writes it; "" when it is empty. */
  text: string;
  type: ValueType;
  /** Words that are meant as they are typed, without quotes: a note, a title, the lines for the model. */
  plain: boolean;
  required: boolean;
  /** It can be taken away. */
  removable: boolean;
  /** The language takes only a text in quotes, or a list as it is written. */
  written: boolean;
  choices: readonly string[];
  /** Things with a name to choose from, whose id is written: the Resources a tool can work on. */
  named: readonly { name: string; text: string }[];
  /** A name to offer that is not in use yet; "" for none. */
  proposed: string;
}

const HELD: Held = { text: "", type: "any", plain: false, required: false, removable: false, written: false, choices: [], named: [], proposed: "" };
const words = (text: string, more: Partial<Held> = {}): Held => ({ ...HELD, text, type: "text", plain: true, removable: true, ...more });

/** Whether two places are the same one. */
export const isSame = (a: ValueAt, b: ValueAt): boolean => a.step === b.step && a.key === b.key && (a.path ?? []).join() === (b.path ?? []).join();

/* ------------------------------------------------------- what stands there */

/** What stands there; `null` when the step has no such place, or is gone. */
export function heldAt({ ctx, unfinished }: Desk, { step: id, key, path }: ValueAt): Held | null {
  const { script } = ctx;
  const draft = unfinished.find((one) => one.id === id);
  const step = draft ? null : findStep(script, id);
  const whole = draft ? inDraft(ctx, draft, key) : step ? inStep(ctx, step, key) : inOthers(script, id, key);
  return whole && path && path.length > 0 ? inside(whole, path) : whole;
}

/** What a person says about a step besides its values. A new one keeps it until it is in the script. */
export const SAID = ["title", "note", "desc"] as const;
export const isSaid = (key: string): boolean => (SAID as readonly string[]).includes(key);

const fromField = (field: Field, { catalog }: Ctx): Held => ({
  text: field.text, type: field.type, required: field.required, removable: field.removable, written: field.written === true, choices: field.choices ?? [], named: field.resource ? (catalog.resources?.all ?? []).filter((one) => field.resource!.length === 0 || field.resource!.includes(one.type)).map(({ id, name }) => ({ name, text: asText(id) })) : [], proposed: field.proposed ?? "",
  // What the model is told stands on lines of its own, and the name of a file is a bare word.
  plain: field.key === "alias" || field.key === "as" || field.slot?.expr.type === "code" && field.key === "text",
});

function inDraft(ctx: Ctx, draft: Unfinished, key: string): Held | null {
  const entry = ctx.catalog.byId.get(draft.entry);
  if (!entry) return null;
  // A block that will be put around steps can give its result a name when it is there.
  if (key === "result") return draft.around.length > 0 ? null : { ...HELD, type: "name", text: draft.result ?? "", removable: draft.result !== null, proposed: entry.gives ? freeName(ctx.script, entry.result ?? "result") : "" };
  const field = draftFields(entry, draft.values).find((one) => one.key === key);
  if (!field) return isSaid(key) && !entry.adds ? words(draft.values[key] ?? "") : null;
  const plain = key === "alias" || (key === "text" && ["think", "remember", "heading"].includes(entry.id)) || (key === "name" && entry.id === "def");
  // Until the step is in the script every value can be emptied again.
  return { ...fromField(field, ctx), plain, removable: field.text !== "" };
}

/** A field of a tool, also one that is not filled in and so stands nowhere. Null when what should hold it is not there. */
function inTool(ctx: Ctx, step: Step, slot: string, names: string[]): Held | null {
  const tool = entryOf(ctx.catalog, step)?.tool;
  if (tool?.fieldsKey !== slot) return null;
  const whole = wholeOf(ctx, step, slot);
  const object = whole === "" ? "{}" : whole;
  const around = placeIn(object, names.slice(0, -1));
  const holder = around && partAt(object, around)?.type;
  if (holder !== "object" && holder !== "list") return null;
  const own = placeIn(object, names);
  if (holder === "list" && !own) return null;
  const text = own ? textAt(object, partAt(object, own)!) : "";
  const field = toolFieldAt(tool, names);
  return {
    ...HELD, text, type: field?.type ?? "any", required: field?.required ?? false, removable: text !== "" && holder === "object",
    choices: (field?.choices ?? []).map((choice) => String(JSON.parse(choice))),
  };
}
const wholeOf = (ctx: Ctx, step: Step, slot: string): string => {
  const own = step.slots.find((one) => one.key === slot);
  return own ? textOf(ctx.script, own.span).trim() : "";
};

function inStep(ctx: Ctx, step: Step, key: string): Held | null {
  const own = fieldOfKey(key);
  if (own) return inTool(ctx, step, own.slot, own.names);
  const mark = (...names: string[]) => step.marks.find((one) => names.includes(one.name));
  const said = (one: ReturnType<typeof mark>) => one && (one.text ?? one.args);
  if (key === "note") return words(step.note?.text ?? "");
  // The comment behind the step. It can be changed where there is one; a new one goes into the note.
  if (key === "tail") return step.tail ? words(tailText(ctx.script, step)!) : null;
  if (key === "desc") return words(said(mark("desc", "description")) ?? "");
  if (key === "title") {
    const slot = step.slots.find((one) => one.key === "title")?.expr;
    return words(said(mark("title")) ?? (slot?.type === "text" ? slot.value : ""));
  }
  if (key === "code") return words(statementText(ctx.script, step.id) ?? "", { required: true, removable: false });
  if (key === "elseif") return step.kind === "if" ? { ...HELD, type: "condition", required: true } : null;
  const field = key === "result" ? resultField(step, ctx) : fieldsOf(step, ctx).find((one) => one.key === key);
  if (field) return fromField(field, ctx);
  // The place behind the last value, where one more can be added.
  const count = step.slots.filter((slot) => slot.key.startsWith("arg:")).length;
  const entry = entryOf(ctx.catalog, step);
  if (key !== `arg:${count}` || (step.kind !== "call" && step.kind !== "emit")) return null;
  return { ...HELD, type: (entry && valueAt(entry, key)?.type) ?? "any" };
}

function inOthers(script: Script, id: string, key: string): Held | null {
  const part = script.parts.find((one) => one.id === id);
  if (!part) {
    const item = itemOf(script, id)?.item;
    return item?.type === "section" && key === "text" ? words(item.text, { required: true, removable: false }) : null;
  }
  if (key === "note") return words(noteOf(part));
  if (key === "name") return part.kind === "main" ? null : words(part.name, { required: true, removable: false });
  const index = /^param:(\d+)$/.exec(key);
  if (!index || part.kind !== "def" || Number(index[1]) > part.params.length) return null;
  const param = part.params[Number(index[1])];
  return { ...HELD, type: "name", text: param ? param.name : "", removable: param !== undefined };
}

/** The note of the start card. That of the workflow is its first heading: a comment there touches no step. */
function noteOf(part: Part): string {
  const [first] = part.list.items;
  return part.kind === "main" ? (first?.type === "section" ? first.text : "") : (part.note?.text ?? "");
}

function inside(whole: Held, path: readonly number[]): Held | null {
  let expr: Expr | undefined = readValue(whole.text) ?? undefined;
  for (const index of path) expr = expr && childrenOf(expr)[index];
  if (!expr) return null;
  if (isGap(expr)) return { ...HELD, required: true };
  const isTest = whole.type === "condition" && (expr.type === "not" || (expr.type === "binary" && !["+", "-", "*", "/", "%"].includes(expr.op)));
  return { ...HELD, text: whole.text.slice(expr.span.from, expr.span.to), type: isTest ? "condition" : whole.written ? "text" : "any", written: whole.written, required: true, removable: hasGap(whole.text) };
}

/** What the step says now. While a value is typed this must not change, or one is asked first. `null` when the step is gone. */
export function statementOf(desk: Desk, at: ValueAt): string | null {
  if (desk.unfinished.some((one) => one.id === at.step)) return "";
  const step = findStep(desk.ctx.script, at.step);
  if (step && !["note", "tail", "title", "desc"].includes(at.key)) return saidBy(desk.ctx.script, step);
  // A note is no part of the statement: it alone counts.
  return heldAt(desk, { step: at.step, key: at.key })?.text ?? null;
}

/** What a field shows: a text without its quotes. */
export function shown({ text, plain }: Pick<Held, "text" | "plain">): string {
  if (hasGap(text)) return withoutGaps(text);
  const expr = plain || text === "" ? null : readValue(text);
  return expr?.type === "text" ? expr.value : expr?.type === "flag" ? (expr.value ? "Yes" : "No") : text;
}

/** `$count`, or `$count2` when a step of the workflow makes a `$count` already, or `others` have it. */
export function freeName(script: Script, wanted: string, others: readonly string[] = []): string {
  const used = new Set<string>(others);
  for (const part of script.parts) {
    for (const param of part.params) used.add(param.name);
    walk(part, (step) => makesOf(step).forEach((name) => used.add(name)));
  }
  let name = `$${wanted}`;
  for (let number = 2; used.has(name); number++) name = `$${wanted}${number}`;
  return name;
}

/* ------------------------------------------------- what typed letters mean */

/** Whether a text can stand here, and not only a number, a list, a name or one of a few words. */
const takesText = ({ text, type, plain, choices }: Held): boolean =>
  !plain && type !== "name" && choices.length === 0 && (type === "any" || type === "text" || (text !== "" && readValue(text)?.type === "text"));

/** Whether a field is empty. Blanks alone are not nothing where a text can stand: a list is put together with `", "`, a line is split at `" "`. */
export const isNothing = (typed: string, held: Held): boolean => typed === "" || (typed.trim() === "" && !takesText(held));

const MISSING = "A value is missing here.";

/** What an emptied field writes: `null` takes the value away. A text that has to stand there can be one without letters. */
export function emptied(held: Held): { text: string | null } | string {
  if (held.removable) return { text: null };
  if (held.plain) return { text: "" };
  const was = readValue(held.text);
  return was?.type === "text" && canBeEmpty(held) ? { text: `${was.quote}${was.quote}` } : MISSING;
}

/** Whether `""` can stand here. */
export const canBeEmpty = (held: Held): boolean => takesText(held) && !held.written;

export interface Reading {
  /** Everything it can stand for, the best first. */
  list: Guess[];
  /** What is written when one just goes on; `null` when nothing is certain enough. */
  first: Guess | null;
  /** Why nothing is, in one sentence. */
  why: string;
}

const FITS: Partial<Record<ValueType, readonly Guess["kind"][]>> = {
  number: ["number", "name", "formula"], flag: ["flag", "name", "formula"], list: ["list", "name", "formula"], object: ["object", "name", "formula"], condition: ["formula", "name", "flag"],
};
const NEEDS: Partial<Record<ValueType, string>> = {
  number: "A number is needed here, or a name that holds one.",
  flag: "Yes or no is needed here, or a name that holds one of them.",
  list: "A list is needed here: a name, or values such as [\"a\", \"b\"].",
  object: "An object is needed here: a name, or entries such as {id: 1}.",
  condition: "This is not a condition yet. One looks like $count > 0.",
};

const WRITTEN_LIST = "Only a list that is written out can stand here, such as [\"Yes\", \"No\"], and no name.";

/** `0.`, `-`, `1,5`: digits, but no number the language can read. */
const isHalfNumber = (typed: string): boolean => /^-?[\d.,\s]*$/.test(typed) && readValue(typed) === null;
const whyNoNumber = (typed: string): string => (/^-?\d*\.?$/.test(typed) ? "This number is not finished: a digit is missing." : "This is not a number the language can read. It has a dot before its decimals, and nothing else between its digits: 1000.5.") + " Choose \"Text\" when it is meant as a text.";

/** Whether somebody seems to be in the middle of a list, an object, a formula or a text with quotes. */
const isHalf = (typed: string): boolean => /^[[{"'`]/.test(typed) || (/\$[A-Za-z_(]/.test(typed) && /^(?:[$(!-]|not\b)/.test(typed));

/**
 * What typed letters stand for in this field. A text stays a text, whatever is typed into it, and in a
 * field for a number nothing else becomes a text without being asked: the kind of a value never changes
 * by itself. The other kinds are in the list, for the one who chooses them.
 */
export function readings(typed: string, held: Held): Reading {
  const was = held.text === "" ? null : readValue(held.text);
  const own: Guess = { kind: "text", text: asText(typed, was?.type === "text" ? was.quote : undefined) };
  const bare = asText(typed);
  const raw = typed.trim();
  // `range 1 10` gives a list, and the function that is called here already can be called again.
  const old = was?.type === "group" ? was.inner : was;
  let list = guess(typed, ["range", ...(old?.type === "call" ? [old.name] : [])]).map((one) => (one.text === bare ? own : one));
  // Two quotes with nothing between them: this is how one writes a text without letters.
  if (raw === '""' && held.choices.length === 0 && (takesText(held) || held.written) && held.type !== "list") return { list: [{ kind: "text", text: raw }], first: { kind: "text", text: raw }, why: "" };
  if (/\$[A-Za-z_]/.test(raw) && list[0].kind !== "name" && !own.text.startsWith("`")) {
    const filled = asText(typed, "`");
    if (whyNot(filled) === null) list.push({ kind: "text", text: filled });
  }
  if (/^(?:yes|no)$/i.test(raw)) list.push({ kind: "flag", text: /^yes$/i.test(raw) ? "true" : "false" });
  if (held.written) list = list.filter((one) => one.kind === (held.type === "list" ? "list" : "text") && one.text[0] !== "`");

  const lead = (test: (one: Guess) => boolean) => {
    const best = list.findIndex(test);
    if (best > 0) list.unshift(...list.splice(best, 1));
  };
  const isText = was?.type === "text" || held.type === "text" || held.type === "date";
  const fits = isText ? undefined : FITS[held.type];
  if (was?.type === "text" ? list[0]?.kind !== "name" : isText && list[0]?.kind !== "name" && list[0]?.kind !== "text") lead((one) => one === own);
  if (fits) lead((one) => fits.includes(one.kind));
  if (was?.type === "flag" || held.type === "flag") lead((one) => one.kind === "flag");
  const built = was !== null && !["text", "number", "name", "flag", "empty"].includes(was.type);
  if (built && was.type !== "list" && was.type !== "object" && list[0]?.kind === "text") lead((one) => one.kind === "formula");

  if (/^\$\S*$/.test(raw) && endsInDot(raw)) return { list, first: null, why: whyNoValueName(raw, true) };
  if (was?.type === "number" && isHalfNumber(raw)) return { list, first: null, why: whyNoNumber(raw) };
  const reads = readValue(asWritten(typed)) !== null && !endsInDot(raw);
  const [best] = list;
  // `{state: draft}` can be read, but would call something named "draft".
  if (fits && reads && list.every((one) => one.kind === "text") && /[\s[{(]/.test(raw)) return { list, first: null, why: "A word in it stands alone. A text needs quotes around it, a name begins with \"$\"." };
  if (!best) return { list, first: null, why: (!reads ? whyNot(typed) : null) ?? WRITTEN_LIST };
  if (fits && !fits.includes(best.kind)) return { list, first: null, why: (!reads && (isHalf(raw) || built) ? whyNot(typed) : null) ?? NEEDS[held.type]! };
  if (!isText && !reads && (isHalf(raw) || built)) return { list, first: null, why: whyNot(typed) ?? NEEDS.condition! };
  const { choices, named } = held;
  // An id is nothing one types.
  if (named.length > 0 && best.kind === "text" && !named.some((one) => one.text === asText(typed))) return { list, first: null, why: "Choose one of the list, or type $ and a name." };
  if (choices.length > 0 && best.kind === "text" && !choices.some((one) => asText(one) === asText(typed))) return { list, first: null, why: `Choose one of these: ${choices.slice(0, 8).join(", ")}${choices.length > 8 ? ", …" : ""}.` };
  return { list, first: best, why: "" };
}

/** Whether this place holds a name that a step makes, and no value. */
export const isNamePlace = (held: Held): boolean => held.type === "name" && !held.plain;

/** Whether the name here can also be a place in a value: `$order.total`. */
export const takesPath = (key: string): boolean => key === "name" || key === "result" || /^\d+:result$/.test(key);

/** What was typed as a name; `null` when it can not be one. */
export const nameFrom = (typed: string, key: string): string | null => asName(typed, takesPath(key));
export const whyNoNameFrom = (typed: string, key: string): string => whyNoValueName(typed, takesPath(key));

/* -------------------------------------------------------------- writing it */

/** The whole list, object or condition with another value at one place in it; `null` when it can not stand there. */
export function wholeWith(whole: Held | null, path: readonly number[], text: string | null): string | null {
  if (!whole) return null;
  if (!hasGap(whole.text)) return text === null ? null : replaceTest(whole.text, path, asWritten(text));
  // The condition of a new block: a value that is taken away leaves its empty place, and a whole condition is one wherever it is typed.
  if (text === null) return replaceTest(whole.text, path, GAP);
  return withoutGaps(whole.text) === "" && isWholeTest(asWritten(text)) ? asWritten(text) : replaceTest(whole.text, path, asWritten(text));
}
export const whyNotInside = (text: string | null): string => whyNot(text ?? "") ?? "This can not stand here.";

/** The edit that writes a value, or takes it away with `null`. `text` is as the script writes it; what is `plain` is as it was typed. */
export function editOf(ctx: Ctx, at: ValueAt, text: string | null): Edit {
  const { script } = ctx;
  const { step: id, key, path } = at;
  const step = findStep(script, id);
  if (!step) return otherEdit(script, at, text);
  const own = fieldOfKey(key);
  if (own) {
    const next = withField(wholeOf(ctx, step, own.slot), own.names, text === null ? null : asWritten(text));
    return next === null ? refuse(whyNotInside(text)) : next === "" ? removeValue(script, id, own.slot) : setValue(script, id, own.slot, next);
  }
  if (path && path.length > 0) {
    const next = wholeWith(inStep(ctx, step, key), path, text);
    return next === null ? refuse(whyNotInside(text)) : setValue(script, id, key, next);
  }
  switch (key) {
    case "note": return setNote(script, id, text);
    case "tail": return setTail(script, id, text);
    case "title": return setTitle(script, id, text);
    case "desc": return setDescription(script, id, text);
    case "code": return replaceStep(script, id, text ?? "");
    case "result": return setResult(script, id, text);
    case "elseif": return addWay(script, id, "elseif", text ?? "");
  }
  const [, way, index] = /^(\d+):(?:result|name:(\d+))$/.exec(key) ?? [];
  if (way !== undefined) return index === undefined ? setResult(script, id, text, Number(way)) : setWayName(script, id, Number(way), Number(index), text);
  if (key === "name") return setName(script, id, text);
  if (key === "error" || (key === "key" && step.kind !== "remember" && step.kind !== "forget")) return setName(script, id, text, key);
  if (text === null) return removeValue(script, id, key);
  return key.startsWith("named:") ? setNamed(script, id, key.slice(6), text) : setValue(script, id, key, text);
}

/** The same for a heading and for the start card of a part. */
function otherEdit(script: Script, { step: id, key }: ValueAt, text: string | null): Edit {
  const part = script.parts.find((one) => one.id === id);
  if (!part) return key === "text" && itemOf(script, id)?.item.type === "section" ? setSection(script, id, text ?? "") : refuse(NO_STEP);
  if (key === "name") return renamePart(script, id, text ?? "");
  if (key === "note" && part.kind !== "main") return setNote(script, id, text);
  if (key === "note") {
    const purpose = purposeOf(script);
    if (purpose) return (text ?? "").trim() === "" ? removePurpose(script) : setSection(script, purpose.id, text!);
    return addSection(script, { list: part.list.id, at: 0 }, text ?? "");
  }
  const index = Number(/^param:(\d+)$/.exec(key)?.[1] ?? NaN);
  const names = part.params.map((param) => param.name);
  if (Number.isNaN(index) || index > names.length) return refuse(NO_STEP);
  if (text === null) return setParams(script, id, names.filter((_, place) => place !== index));
  const name = asName(text);
  if (!name) return refuse(BAD_NAME);
  return index === names.length ? setParams(script, id, [...names, name]) : renameName(script, id, names[index], name);
}
