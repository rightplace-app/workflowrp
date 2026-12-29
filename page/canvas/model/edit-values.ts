/**
 * The values of a step, the names it makes and the condition of a way.
 *
 * A value can be written in more than one way: as it is, in brackets, or with the whole call in
 * brackets. `math.add $a ($b + 1)` is right, `math.add ($b + 1) $a` is not and becomes
 * `math.add(($b + 1), $a)`. Which one it has to be is not worked out by rules here: each way is read,
 * and the first that says what was asked for, and nothing else, is taken.
 */
import { called, finish, indentAt, NO_STEP, refuse, trial, unchanged } from "./edit-base.ts";
import type { Trial } from "./edit-base.ts";
import { asName, BAD_NAME, isPlainName, whyNot } from "./edit-text.ts";
import { readValue } from "./expr.ts";
import { findStep, textOf } from "./read.ts";
import { plainTokens } from "./tokens.ts";
import type { Edit, NameRef, Script, Span, Splice, Step } from "./types.ts";

const CANNOT = "This can not be written here in a way the language understands. Nothing was changed.";
const NO_VALUE = "This step has no place for this value.";

/* ------------------------------------------------------------ what it says */

type Said = [name: string, text: string];

/** Everything a statement says, so that two ways to write it can be compared. */
interface Saying {
  values: Said[];
  result: string;
  makes: string[];
  /** Kind, condition, result, names, number of steps. */
  ways: string[][];
}

/** A value without the brackets around it. */
function bare(text: string): string {
  let expr = readValue(text);
  while (expr?.type === "group") expr = expr.inner;
  return expr ? text.slice(expr.span.from, expr.span.to) : text.trim();
}

const nameOf = (ref: NameRef | null): string => (ref ? ref.name + ref.path : "");
/** Values of a call are told apart by their order, all others by their key. */
const labelOf = (key: string): string => (key.startsWith("arg:") ? "" : key.startsWith("named:") ? key.replace(/#\d+$/, "") : key);

function sayingOf(step: Step, say: (span: Span) => string): Saying {
  return {
    values: step.slots.map((slot) => [labelOf(slot.key), say(slot.span)]),
    result: nameOf(step.result),
    makes: step.makes.map(nameOf),
    ways: step.ways.map((way) => [way.kind, way.cond ? bare(say(way.cond.span)) : "", nameOf(way.result), way.makes.map(nameOf).join(" "), String(way.list.items.length)]),
  };
}

function isSame(a: Saying, b: Saying): boolean {
  const values = (saying: Saying) => saying.values.map(([name, text]): Said => [name, bare(text)]).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0));
  return JSON.stringify([values(a), a.result, a.makes, a.ways]) === JSON.stringify([values(b), b.result, b.makes, b.ways]);
}

/** Takes the first way to write it that says what is wanted. */
function write(script: Script, step: Step, label: string, ways: readonly (readonly Splice[])[], change: (saying: Saying) => void, accept?: (now: Trial) => boolean): Edit {
  const wanted = sayingOf(step, (span) => textOf(script, span));
  change(wanted);
  for (const splices of ways) {
    const now = trial(script, step, splices);
    if (!now || now.step.kind === "code") continue;
    const fits = now.step.kind === step.kind && (step.kind === "set" || now.step.name === step.name) && isSame(sayingOf(now.step, now.say), wanted);
    if (fits || accept?.(now)) return finish(script, { label, splices: [...splices], changed: [step.id] });
  }
  return refuse(CANNOT);
}

const at = (position: number, text: string): Splice => ({ span: { from: position, to: position }, text });

/** The value as it is, and in brackets. */
const both = (text: string): string[] => (readValue(text)?.type === "group" ? [text] : [text, `(${text})`]);

/** An empty place has no blank of its own beside it. */
function fill(script: Script, span: Span, text: string): Splice {
  if (span.from < span.to) return { span, text };
  const [before, after] = [script.text[span.from - 1] ?? " ", script.text[span.to] ?? " "];
  return { span, text: `${/[\s(]/.test(before) ? "" : " "}${text}${/[\s)]/.test(after) ? "" : " "}` };
}

/* -------------------------------------------------------- values of a call */

export interface Arg {
  key: string;
  /** `url=` as it is written, or "". */
  lead: string;
  text: string;
  /** With `url=`. */
  from: number;
  to: number;
}

const isArg = (key: string): boolean => /^(?:arg|named):/.test(key);
const takesArgs = (step: Step): boolean => step.kind === "call" || step.kind === "emit";
/** Behind what the values follow: the name of the call, or of the event. */
const argsFrom = (step: Step): number => (step.kind === "emit" ? step.slots[0].span.to : step.word.to);

/** The values of a call or an event, each with the `url=` in front of it. */
export function argsOf(script: Script, step: Step): Arg[] {
  let last = argsFrom(step);
  return step.slots.filter((slot) => isArg(slot.key)).map(({ key, span }) => {
    const lead = key.startsWith("named:") ? (/\$?\w+\s*=\s*$/.exec(script.text.slice(last, span.from))?.[0] ?? "") : "";
    last = span.to;
    return { key, lead, text: textOf(script, span), from: span.from - lead.length, to: span.to };
  });
}

/** The brackets of `math.add( … )`. */
function bracketsOf(script: Script, step: Step): Span | null {
  if (step.form !== "brackets") return null;
  const tokens = plainTokens(script.text, step.word.to, step.head.to);
  const open = tokens?.[0];
  return tokens && open && open.mate > 0 ? { from: open.from, to: tokens[open.mate].to } : null;
}

const argsTo = (script: Script, step: Step): number => bracketsOf(script, step)?.to ?? argsOf(script, step).at(-1)?.to ?? argsFrom(step);

/**
 * Whether a value can stand among others as it is. A calculation can not: `math.add $a + 1 2` gives the
 * three values $a, 1 and 2 in one version of the language. Between brackets and commas a short one can.
 */
function standsAlone(text: string, commas: boolean): boolean {
  const expr = readValue(text);
  if (expr?.type === "binary") return commas && expr.op !== "%" && [expr.left, expr.right].every((side) => ["name", "number", "text", "flag", "empty"].includes(side.type));
  return expr !== null && expr.type !== "minus" && expr.type !== "not" && !(expr.type === "call" && !expr.brackets);
}

/** How a value can be written among the others, the best first. What a person wrote without brackets stays so. */
function argWays(step: Step, text: string, named: boolean, old = ""): string[] {
  const commas = step.form === "brackets" && !named;
  return standsAlone(text, commas) || (old !== "" && !standsAlone(old, commas)) ? both(text) : [`(${text})`];
}

/** Writes the values of a call so that `next` is what it says: in one of the `plain` ways if that works, else all of them anew. */
function writeArgs(script: Script, step: Step, label: string, plain: Splice[][], next: readonly Pick<Arg, "key" | "lead" | "text">[]): Edit {
  const ways = [...plain];
  const span = { from: argsFrom(step), to: argsTo(script, step) };
  if (step.form !== "brackets") ways.push([{ span, text: next.map(({ lead, text }) => ` ${lead}${standsAlone(text, false) ? text : `(${text})`}`).join("") }]);
  if (step.kind === "call") ways.push([{ span, text: `(${next.map(({ lead, text }) => lead + (standsAlone(text, lead === "") ? text : `(${text})`)).join(", ")})` }]);
  return write(script, step, label, ways, (saying) => {
    saying.values = [...saying.values.slice(0, step.kind === "emit" ? 1 : 0), ...next.map(({ key, text }): Said => [labelOf(key), text])];
  });
}

/** What stands between two values here: a blank, a comma, or a comma and a new line. */
function separator(script: Script, step: Step, args: readonly Arg[]): string {
  const between = args.length > 1 ? script.text.slice(args[0].to, args[1].from) : "";
  if (step.form === "brackets") return /^\s*,\s*$/.test(between) ? between : ", ";
  return between.includes(",") ? ", " : " ";
}

/** One more value for a call or an event, before the value that is at this place now. */
export function addValue(script: Script, stepId: string, place: number, typed: string): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  if (!takesArgs(step)) return refuse(NO_VALUE);
  const why = whyNot(typed);
  if (why) return refuse(why);
  const text = typed.trim();
  const args = argsOf(script, step);
  const plain = args.filter((arg) => arg.lead === "");
  if (!Number.isInteger(place) || place < 0 || place > plain.length) return refuse(NO_VALUE);
  const between = separator(script, step, args);
  const before = plain[place] as Arg | undefined;
  const last = plain.at(-1);
  const open = bracketsOf(script, step);
  const splice = (value: string): Splice =>
    before ? at(before.from, value + between)
    : last ? at(last.to, between + value)
    : open ? at(open.from + 1, value + (args.length > 0 ? ", " : ""))
    : at(argsFrom(step), ` ${value}`);
  const next: Pick<Arg, "key" | "lead" | "text">[] = [...args];
  next.splice(before ? args.indexOf(before) : last ? args.indexOf(last) + 1 : 0, 0, { key: "arg:0", lead: "", text });
  return writeArgs(script, step, `Value added to ${called(step)}`, argWays(step, text, false).map((value) => [splice(value)]), next);
}

/** Puts the value at place `from` where the one at `to` is; those between them move up or down. */
export function moveValue(script: Script, stepId: string, from: number, to: number): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const args = takesArgs(step) ? argsOf(script, step) : [];
  const plain = args.filter((arg) => arg.lead === "");
  if (!plain[from] || !plain[to]) return refuse(NO_VALUE);
  const label = `Values of ${called(step)} moved`;
  if (from === to) return unchanged(script, label);
  const texts = plain.map((arg) => arg.text);
  texts.splice(to, 0, ...texts.splice(from, 1));
  let index = 0;
  const next = args.map((arg) => (arg.lead === "" ? { ...arg, text: texts[index++] } : arg));
  const splices = args.flatMap((arg, place): Splice[] => (next[place].text === arg.text ? [] : [{ span: { from: arg.to - arg.text.length, to: arg.to }, text: next[place].text }]));
  return writeArgs(script, step, label, [splices], next);
}

function removeArg(script: Script, step: Step, key: string): Edit {
  const args = argsOf(script, step);
  const index = args.findIndex((arg) => arg.key === key);
  if (index < 0) return refuse(NO_VALUE);
  const open = bracketsOf(script, step);
  const arg = args[index];
  let span: Span;
  if (args[index + 1]) span = { from: arg.from, to: args[index + 1].from };
  else if (index > 0) span = { from: args[index - 1].to, to: arg.to };
  else if (!open) span = { from: argsFrom(step), to: arg.to };
  else {
    // `log( "a", )`: with nothing but blanks and a comma left, the brackets become empty.
    const rest = script.text.slice(open.from + 1, arg.from) + script.text.slice(arg.to, open.to - 1);
    span = /^[\s,]*$/.test(rest) ? { from: open.from + 1, to: open.to - 1 } : { from: arg.from, to: arg.to + /^(?:\s*,)?/.exec(script.text.slice(arg.to))![0].length };
  }
  return writeArgs(script, step, `Value removed from ${called(step)}`, [[{ span, text: "" }]], args.filter((one) => one !== arg));
}

/** `url="…"` of a call: written, changed, or taken away with `null`. */
export function setNamed(script: Script, stepId: string, name: string, typed: string | null): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  if (step.kind !== "call") return refuse(NO_VALUE);
  if (!/^[A-Za-z_]\w*$/.test(name)) return refuse(BAD_NAME);
  const key = `named:${name}`;
  const known = step.slots.some((slot) => slot.key === key);
  if (typed === null) return known ? removeArg(script, step, key) : unchanged(script, `Value removed from ${called(step)}`);
  if (known) return setValue(script, stepId, key, typed);
  const why = whyNot(typed);
  if (why) return refuse(why);
  const text = typed.trim();
  const args = argsOf(script, step);
  const open = bracketsOf(script, step);
  const last = args.at(-1);
  const splice = (value: string): Splice =>
    last ? at(last.to, `${open ? ", " : " "}${name}=${value}`) : open ? at(open.from + 1, `${name}=${value}`) : at(argsFrom(step), ` ${name}=${value}`);
  return writeArgs(script, step, `Value added to ${called(step)}`, argWays(step, text, true).map((value) => [splice(value)]), [...args, { key, lead: `${name}=`, text }]);
}

/* -------------------------------------------------------------- one value */

/** What this place can hold beyond "one value"; the reason when the text is not that. */
function whyNotHere(step: Step, key: string, text: string): string | null {
  if (text === "") return "A value is missing here.";
  if (key === "alias") return isPlainName(text) ? null : BAD_NAME;
  if (key === "stream") return text === "stream" ? null : NO_VALUE;
  const type = readValue(text)?.type;
  if (key === "event") return type === "text" || isPlainName(text) ? null : (whyNot(text) ?? "The name of an event is a text. Put quotes around it.");
  const why = whyNot(text);
  if (why) return why;
  const onlyText = key === "path" || key === "title" || ((step.kind === "ask" || step.kind === "approve") && (key === "question" || key === "detail")) || ((step.kind === "remember" || step.kind === "forget") && key === "key");
  if (onlyText && type !== "text") return "The language takes only a text in quotes here.";
  if (key === "choices" && type !== "list") return `The answers to choose from are a list: ["Yes", "No"].`;
  if (step.kind === "ask" && key === "default" && !["text", "number", "flag", "empty"].includes(type!)) return "The language takes only a text, a number or true and false here.";
  return null;
}

/** Whether its text is the lines between `think` and `endthink`. */
const hasLines = (step: Step): boolean => step.end !== null && ["think", "remember", "forget"].includes(step.kind);

/**
 * Writes a value, by the key of its slot. The condition of a way has the key `<way>:cond`. A value that
 * is not there yet gets the place the language wants for it.
 */
export function setValue(script: Script, stepId: string, key: string, typed: string): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const way = /^(\d+):cond$/.exec(key);
  if (way) return setCondition(script, stepId, Number(way[1]), typed);
  if (key === "cond" && step.kind === "if") return setCondition(script, stepId, 0, typed);
  if (key === "text" && hasLines(step)) return setLines(script, step, typed);
  const text = typed.trim();
  const why = whyNotHere(step, key, text);
  if (why) return refuse(why);
  const label = `Value of ${called(step)} changed`;
  const slot = step.slots.find((one) => one.key === key);
  if (!slot) return newValue(script, step, key, text);
  if (textOf(script, slot.span) === text) return unchanged(script, label);
  const ways = (key === "event" || key === "alias" ? [text] : both(text)).map((value) => [fill(script, slot.span, value)]);
  if (takesArgs(step) && isArg(key)) return writeArgs(script, step, label, argWays(step, text, key.startsWith("named:"), textOf(script, slot.span)).map((value) => [fill(script, slot.span, value)]), argsOf(script, step).map((arg) => (arg.key === key ? { ...arg, text } : arg)));

  // `$x = math.add(1, 2)`: the reader calls this a step "math.add" whose result is $x. It is what was typed.
  const expr = readValue(text);
  const turns = step.kind === "value" || (step.kind === "set" && step.slots.length === 1 && expr?.type === "call");
  const accept = (now: Trial): boolean =>
    turns && now.say(now.step.text).endsWith(text) && nameOf(now.step.result) === nameOf(step.result) && (step.kind === "value" ? now.say(now.step.text) === text : now.step.kind === "call" && expr?.type === "call" && now.step.name === expr.name);
  if (turns && expr?.type === "call") ways.splice(1); // no brackets around a call that can do without them
  return write(script, step, label, ways, (saying) => {
    saying.values = saying.values.map(([name, old]): Said => (name === key ? [name, text] : [name, old]));
  }, accept);
}

/** Behind the value with one of these keys, the first that is there. */
function behind(step: Step, ...keys: string[]): number | null {
  for (const key of keys) {
    const slot = step.slots.find((one) => one.key === key);
    if (slot) return slot.span.to;
  }
  return null;
}

/** The end of the head without `into $x`. */
function beforeInto(script: Script, step: Step): number {
  if (!step.result || step.result.span.from < step.word.to) return step.head.to;
  const into = /\s+into\s+$/i.exec(script.text.slice(step.word.to, step.result.span.from));
  return into ? step.word.to + into.index : step.head.to;
}

const SETTINGS = ["as", "memory", "fallback", "observe", "guard", "tools"];

/** Writes a value that the statement can have but does not have yet. */
function newValue(script: Script, step: Step, key: string, text: string): Edit {
  const label = `Value of ${called(step)} changed`;
  const { kind, form, word } = step;
  if (takesArgs(step)) {
    if (key.startsWith("named:")) return setNamed(script, step.id, key.slice(6), text);
    if (!key.startsWith("arg:")) return refuse(NO_VALUE);
    const count = step.slots.filter((slot) => slot.key.startsWith("arg:")).length;
    return Number(key.slice(4)) === count ? addValue(script, step.id, count, text) : refuse("The values before this one are still empty. They have to be filled in first.");
  }
  const save = (ways: Splice[][]): Edit => write(script, step, label, ways, (saying) => void saying.values.push([key, text]));
  const put = (position: number | null, lead = ""): Edit => (position === null ? refuse(NO_VALUE) : save(both(text).map((value) => [at(position, ` ${lead}${value}`)])));

  if (kind === "set" && key === "value") return put(step.result!.span.to);
  if (kind === "set" && key === "fallback") {
    if (form !== "set" && form !== "assign") return refuse("Only a plain \"Set\" can have a second value for the case that the first is empty.");
    const value = step.slots.find((slot) => slot.key === "value")!.span;
    const target = textOf(script, step.result!.span);
    // `$x = 5` has no place for a second value, `set $x as 5 0` has.
    const head = (old: string): Splice[] => (form === "assign" ? [{ span: { from: step.text.from, to: value.to }, text: `set ${target} as ${old}` }] : old === textOf(script, value) ? [] : [{ span: value, text: old }]);
    return save(both(textOf(script, value)).flatMap((old) => both(text).map((fallback) => [...head(old), at(value.to, ` ${fallback}`)])));
  }
  if (kind === "count" && key === "by") {
    const to = step.slots.find((slot) => slot.key === "to")!.span;
    const old = textOf(script, to);
    return save(both(old).flatMap((limit) => both(text).map((by) => [...(limit === old ? [] : [{ span: to, text: limit }]), at(to.to, ` by ${by}`)])));
  }
  if (kind === "return" && key === "value") return put(word.to);
  if (kind === "ask" && key === "choices") return put(behind(step, "question"));
  if (kind === "ask" && key === "default") return put(behind(step, "choices", "question"));
  if (kind === "approve" && key === "detail") return put(behind(step, "question"));
  if (kind === "import" && key === "alias") return save([[at(behind(step, "path")!, ` as ${text}`)]]);
  if (kind === "think" && (key === "model" || key === "text")) return put(key === "text" ? (behind(step, "model") ?? word.to) : word.to);
  if (kind === "think" && key === "stream") return save([[at(beforeInto(script, step), " stream")]]);
  if (kind === "think" && SETTINGS.includes(key)) return save([[at(beforeInto(script, step), ` ${key} ${text}`)]]);
  if ((kind === "remember" || kind === "forget") && (key === "key" || key === "text")) return put(key === "key" ? word.to : behind(step, "key"));
  return refuse(NO_VALUE);
}

/** Takes a value away together with the word that leads to it. A value the step cannot do without stays. */
export function removeValue(script: Script, stepId: string, key: string): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  if (takesArgs(step) && isArg(key)) return removeArg(script, step, key);
  const slot = step.slots.find((one) => one.key === key);
  if (!slot) return refuse(NO_VALUE);
  const { kind, form } = step;
  const free =
    (kind === "set" && (key === "fallback" || (key === "value" && form === "var"))) || (kind === "count" && key === "by") || (kind === "return" && key === "value") ||
    (kind === "ask" && (key === "choices" || key === "default")) || (kind === "approve" && key === "detail") || (kind === "import" && key === "alias") || (kind === "think" && key !== "text");
  if (!free) return refuse("This step can not do without this value.");
  const before = script.text.slice(step.text.from, slot.span.from);
  const lead = key === "by" ? /\s+(?:by|step)\s+$/i : key === "alias" ? /\s+as\s+$/i : key === "value" && kind === "set" ? /\s*(?:=|\sas|\sto)?\s*$/i : kind === "think" && SETTINGS.includes(key) ? /\s+(?:as|memory|fallback|observe|guard|tools)(?:\s*:)?\s*$/i : /\s+$/;
  const found = lead.exec(before);
  if (!found) return refuse(CANNOT);
  return write(script, step, `Value removed from ${called(step)}`, [[{ span: { from: step.text.from + found.index, to: slot.span.to }, text: "" }]], (saying) => {
    saying.values = saying.values.filter(([name]) => name !== key);
  });
}

/* ------------------------------------------------------- the lines of think */

/** The text of `think` or `remember` for a field: without the indentation it has in the script. */
export function plainLines(script: Script, step: Step): string {
  const slot = step.slots.find((one) => one.key === "text");
  if (!slot) return "";
  const lines = textOf(script, slot.span).split(/\r?\n/);
  const indent = /^[ \t]*/.exec(lines[0])![0];
  return lines.map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line.trimStart())).join("\n");
}

function setLines(script: Script, step: Step, typed: string): Edit {
  const { eol, text } = script;
  const lines = typed.split(/\r?\n/).map((line) => line.trimEnd());
  while (lines[0] === "") lines.shift();
  while (lines.at(-1) === "") lines.pop();
  if (lines.length === 0) return refuse("The text is missing here.");
  const end = textOf(script, step.end!).toLowerCase();
  if (lines.some((line) => line.trim().toLowerCase() === end)) return refuse(`A line with only "${end}" would end the text there.`);
  const { span } = step.slots.find((slot) => slot.key === "text")!;
  const empty = span.from === span.to;
  const indent = empty ? indentAt(text, step.text.from) + script.unit : indentAt(text, span.from);
  const body = lines.map((line) => (line === "" ? "" : indent + line)).join(eol);
  const proof = (after: Script) => after.text.slice(span.from, span.from + body.length) === body;
  return finish(script, { label: `Text of ${called(step)} changed`, splices: [{ span, text: empty ? body + eol : body }], changed: [step.id], proof });
}

/* --------------------------------------------------------------- condition */

/** The condition of a way, counted from 0. */
export function setCondition(script: Script, stepId: string, wayIndex: number, typed: string): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  if (step.kind === "while" && wayIndex === 0) return setValue(script, stepId, "cond", typed);
  const cond = step.ways[wayIndex]?.cond;
  if (!cond) return refuse("This way has no condition.");
  const why = whyNot(typed);
  if (why) return refuse(why);
  const text = typed.trim();
  const label = `Condition of ${called(step)} changed`;
  if (textOf(script, cond.span) === text) return unchanged(script, label);
  return write(script, step, label, both(text).map((value) => [fill(script, cond.span, value)]), (saying) => void (saying.ways[wayIndex][1] = bare(text)));
}

/* ------------------------------------------------------------------- names */

/** Which name of a step: the one it sets, the item or the place of a loop, or the error of "If it fails". */
export type NamePlace = "name" | "item" | "key" | "error";

/** Changes the name a step makes. Without `which` it is the one a set step sets, or the item of a loop. */
export function setName(script: Script, stepId: string, typed: string | null, which?: NamePlace): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const loop = step.kind === "for" || step.kind === "count";
  const place = which ?? (loop ? "item" : step.kind === "try" ? "error" : "name");
  if (place === "name") return step.kind === "call" || step.kind === "set" ? setResult(script, stepId, typed) : refuse("This step makes no name.");
  const name = typed === null || typed.trim() === "" ? null : asName(typed);
  if (name === null && typed !== null && typed.trim() !== "") return refuse(BAD_NAME);
  const label = `Name in ${called(step)} changed`;
  if (place === "error") {
    const index = step.ways.findIndex((way) => way.kind === "catch");
    const way = step.ways[index];
    const own = way?.makes[0] ?? step.makes[0];
    if (step.kind !== "try" || (!way && !own)) return refuse("This step makes no name.");
    if (own && nameOf(own) === name) return unchanged(script, label);
    if (name === null && (!way || step.form === "catch")) return refuse("The language needs a name here.");
    if (name === null && !own) return unchanged(script, label);
    const splice = !own ? at(way.head.to, ` ${name}`) : name === null ? { span: { from: way.head.from + textOf(script, way.head).search(/\s/), to: own.span.to }, text: "" } : { span: own.span, text: name };
    return write(script, step, label, [[splice]], (saying) => {
      if (way?.makes[0] || !own) saying.ways[index][3] = name ?? "";
      else saying.makes = [name!];
    });
  }
  if (!loop) return refuse("This step makes no name.");
  const index = place === "item" ? 0 : 1;
  const own = step.makes[index] as NameRef | undefined;
  if (name === null && index === 0) return refuse("The steps inside need a name for the item.");
  if (nameOf(own ?? null) === (name ?? "")) return unchanged(script, label);
  if (step.makes[1 - index] && nameOf(step.makes[1 - index]) === name) return refuse(`${name} is the other name of this loop already.`);
  let splice: Splice;
  if (!own) splice = at(step.head.to, ` key ${name}`);
  else if (name !== null) splice = { span: own.span, text: name };
  else {
    const lead = /\s+key\s+$/i.exec(script.text.slice(step.text.from, own.span.from));
    if (!lead) return refuse(CANNOT);
    splice = { span: { from: step.text.from + lead.index, to: own.span.to }, text: "" };
  }
  return write(script, step, label, [[splice]], (saying) => {
    if (name === null) saying.makes.splice(index, 1);
    else saying.makes[index] = name;
  });
}

/**
 * The name the result of a step gets: `into $x`, or `$x = …`. `null` takes it away. For a lane of "At
 * the same time" `way` says which one.
 */
export function setResult(script: Script, stepId: string, typed: string | null, way?: number): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const name = typed === null || typed.trim() === "" ? null : asName(typed, true);
  if (name === null && typed !== null && typed.trim() !== "") return refuse(BAD_NAME);
  const { text } = script;
  const label = `${step.kind === "set" ? "Name in" : "Result of"} ${called(step)} changed`;
  const lane = way === undefined ? null : step.ways[way];
  if (way !== undefined && (!lane || lane.kind !== "lane")) return refuse("This way gives no result.");
  if (lane && lane.head.from === lane.head.to) return refuse("This way is one step. Give the name to the result of that step.");
  const own = lane ? lane.result : step.result;
  if (nameOf(own) === (name ?? "")) return unchanged(script, label);
  if (step.kind === "set" && name === null) return refuse("This step needs a name to set.");
  if (step.kind === "value" && name !== null) {
    // The kind of the step changes with it, so what counts is that the value is still the same.
    const said = textOf(script, step.text);
    const now = trial(script, step, [{ span: step.text, text: `${name} = ${said}` }]);
    if (!now || nameOf(now.step.result) !== name || now.step.kind === "code") return refuse(CANNOT);
    return finish(script, { label, splices: [{ span: step.text, text: `${name} = ${said}` }], changed: [step.id] });
  }
  if (!["call", "set", "ask", "think", "group", "try"].includes(step.kind) && !lane) return refuse("This step gives no result that could get a name.");

  const from = lane ? lane.head.from : step.text.from;
  let splice: Splice;
  if (own && name !== null) splice = { span: own.span, text: name };
  else if (!own) splice = at(lane ? lane.head.to : step.kind === "call" ? argsTo(script, step) : step.head.to, ` into ${name}`);
  // The first letters of the step go, so its word is written once more: the step begins there now.
  else if (!lane && own.span.from < step.word.from) splice = { span: { from: step.text.from, to: step.word.to }, text: textOf(script, step.word) };
  else {
    const into = /\s*\binto\s+$/i.exec(text.slice(from, own.span.from));
    if (!into) return refuse(CANNOT);
    splice = { span: { from: from + into.index, to: own.span.to }, text: "" };
  }
  return write(script, step, label, [[splice]], (saying) => {
    if (lane) saying.ways[way!][2] = name ?? "";
    else saying.result = name ?? "";
  });
}

