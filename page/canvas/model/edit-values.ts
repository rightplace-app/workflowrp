/**
 * The values of a step and the condition of a way. The names it makes are in `edit-results.ts`.
 *
 * A value can be written in more than one way: as it is, in brackets, or with the whole call in
 * brackets. `math.add $a ($b + 1)` is right, `math.add ($b + 1) $a` is not and becomes
 * `math.add(($b + 1), $a)`. Which one it has to be is not worked out by rules here: each way is read,
 * and the first that says what was asked for, and nothing else, and that the runner can read, is taken
 * (`edit-write.ts`).
 */
import { argsFrom, argsOf, argsTo, bracketsOf, isArg, takesArgs } from "./edit-args.ts";
import type { Arg } from "./edit-args.ts";
import { called, finish, indentAt, inTurn, NO_STEP, refuse, unchanged } from "./edit-base.ts";
import type { Trial } from "./edit-base.ts";
import { isOpen, mendStep } from "./edit-mend.ts";
import { callsOf, touchedBy } from "./edit-names.ts";
import { asName, asWritten, BAD_NAME, isPlainName, whyNoPlainName, whyNot } from "./edit-text.ts";
import { at, bare, both, CANNOT, fill, labelOf, nameOf, write } from "./edit-write.ts";
import type { Said } from "./edit-write.ts";
import { readValue } from "./expr.ts";
import { freeNameIn } from "./names.ts";
import { findStep, textOf } from "./read.ts";
import type { Edit, Script, Slot, Span, Splice, Step } from "./types.ts";

export { setName, setResult, setWayName } from "./edit-results.ts";
export type { NamePlace } from "./edit-results.ts";

const NO_VALUE = "This step has no place for this value.";

/* -------------------------------------------------------- values of a call */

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
  const text = asWritten(typed);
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
  const text = asWritten(typed);
  const args = argsOf(script, step);
  const open = bracketsOf(script, step);
  const last = args.at(-1);
  const splice = (value: string): Splice =>
    last ? at(last.to, `${open ? ", " : " "}${name}=${value}`) : open ? at(open.from + 1, `${name}=${value}`) : at(argsFrom(step), ` ${name}=${value}`);
  return writeArgs(script, step, `Value added to ${called(step)}`, argWays(step, text, true).map((value) => [splice(value)]), [...args, { key, lead: `${name}=`, text }]);
}

/* -------------------------------------------------------------- one value */

/** What `think` takes behind each of its settings. Of "guard" and "tools" the runner makes nothing, so they are not offered. */
const SETTINGS: Record<string, { fits: (text: string, type: string | undefined) => boolean; why: string }> = {
  as: { fits: (text) => isPlainName(text), why: "The form of the answer is one plain word, such as json." },
  memory: { fits: (_, type) => type === "text", why: "The language takes only a text in quotes here." },
  fallback: { fits: (_, type) => type === "text", why: "The language takes only a text in quotes here." },
  observe: { fits: (text) => asName(text) === text, why: "The language takes only a plain name here, such as $orders." },
  model: { fits: (text, type) => type === "text" || isPlainName(text), why: "The name of a model is a text in quotes." },
};

/** The forms in which `ask` can get its answer. */
const FORMATS = new Set(["text", "json", "number", "boolean"]);

/** What this place can hold beyond "one value"; the reason when the text is not that. */
function whyNotHere(step: Step, key: string, text: string): string | null {
  if (text === "") return "A value is missing here.";
  if (key === "alias") return isPlainName(text) ? null : whyNoPlainName(text);
  if (key === "stream") return text === "stream" ? null : NO_VALUE;
  const type = readValue(text)?.type;
  if (step.kind === "ask" && key === "as") return FORMATS.has(text) ? null : "The form is text, json, number or boolean.";
  const setting = step.kind === "think" ? SETTINGS[key] : undefined;
  if (setting) return setting.fits(text, type) ? null : (type === undefined ? whyNot(text) : null) ?? setting.why;
  if (key === "event") return type === "text" || isPlainName(text) ? null : (whyNot(text) ?? "The name of an event is a text. Put quotes around it.");
  const why = whyNot(text);
  if (why) return why;
  const onlyText = key === "path" || key === "title" || ((step.kind === "ask" || step.kind === "approve") && (key === "question" || key === "detail" || key === "agent" || key === "choose")) || ((step.kind === "remember" || step.kind === "forget") && key === "key");
  if (onlyText && type !== "text") return "The language takes only a text in quotes here.";
  if (step.kind === "ask" && key === "like" && type !== "object" && type !== "list") return "The example is an object or a list.";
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
  const slot = step.slots.find((one) => one.key === key);
  const text = slot && isArg(key) ? withoutDouble(script, slot, asWritten(typed)) : asWritten(typed);
  const label = `Value of ${called(step)} changed`;
  if (slot && slot.span.from < slot.span.to && textOf(script, slot.span) === text) return unchanged(script, label);
  const why = whyNotHere(step, key, text);
  if (why) return refuse(why);
  if (key === "text" && isOpen(step)) return intoLines(script, step, label, text);
  if (key === "alias" && slot) return renameAlias(script, step, slot, text);
  if (!slot) return newValue(script, step, key, text);
  const ways = (key === "event" || key === "alias" ? [text] : both(text)).map((value) => [fill(script, slot.span, value)]);
  // `set $x [1, 2]`: behind a name a "[" says which place in it is meant. With "as" between them it is a list.
  if (step.kind === "set" && key === "value" && (step.form === "set" || step.form === "default") && script.text.slice(step.result!.span.to, slot.span.from).trim() === "") ways.splice(1, 0, [fill(script, slot.span, `as ${text}`)]);
  if (takesArgs(step) && isArg(key)) return writeArgs(script, step, label, argWays(step, text, key.startsWith("named:"), textOf(script, slot.span)).map((value) => [fill(script, slot.span, value)]), argsOf(script, step).map((arg) => (arg.key === key ? { ...arg, text } : arg)));

  // `$x = math.add(1, 2)`: the reader calls this a step "math.add" whose result is $x. It is what was typed.
  const expr = readValue(text);
  const turns = step.kind === "value" || (step.kind === "set" && step.slots.length === 1 && expr?.type === "call");
  const accept = (now: Trial): boolean =>
    turns && now.say(now.step.text).endsWith(text) && nameOf(now.step.result) === nameOf(step.result) && (step.kind === "value" ? now.say(now.step.text) === text : now.step.kind === "call" && expr?.type === "call" && now.step.name === expr.name);
  return write(script, step, label, ways, (saying) => {
    saying.values = saying.values.map(([name, old]): Said => (name === key ? [name, text] : [name, old]));
  }, accept);
}

/** `log (math.add 1 2)`: the brackets stand around the value already. Who types them, too, does not mean two pairs. */
function withoutDouble(script: Script, { span }: Slot, text: string): string {
  const expr = readValue(text);
  const isInside = script.text[span.from - 1] === "(" && script.text[span.to] === ")";
  return isInside && expr?.type === "group" && textOf(script, span)[0] !== "(" ? text.slice(expr.inner.span.from, expr.inner.span.to) : text;
}

/** What is said to a model or remembered stands on lines of its own. Written behind the first word it is moved there. */
function intoLines(script: Script, step: Step, label: string, text: string): Edit {
  const expr = readValue(text);
  return inTurn(script, label, [(now) => mendStep(now, step.id), (now) => setLines(now, findStep(now, step.id)!, expr?.type === "text" ? expr.value : text)]);
}

/** Another name for a file, with every call of its functions: `g.run` becomes `p.run`. */
function renameAlias(script: Script, step: Step, slot: Slot, text: string): Edit {
  const old = textOf(script, slot.span);
  const others = script.parts.flatMap((part) => part.list.items).flatMap((item) => (item.type === "step" && item.kind === "import" && item.id !== step.id ? item.slots.filter((one) => one.key === "alias").map((one) => textOf(script, one.span)) : []));
  if (others.includes(text)) return refuse(`Another file is called "${text}" here already. Nothing was changed.`);
  // With two files of one name nobody can say whose functions are called.
  const calls = others.includes(old) ? [] : callsOf(script).modules.filter((spot) => spot.name === old);
  const splices = [slot.span, ...calls.map((spot) => spot.span)].map((span) => ({ span, text }));
  const proof = (after: Script) => textOf(after, findStep(after, step.id)!.slots.find((one) => one.key === "alias")!.span) === text && callsOf(after).modules.filter((spot) => spot.name === text).length >= calls.length;
  return finish(script, { label: calls.length === 0 ? `Value of ${called(step)} changed` : `"${old}" renamed to "${text}" in all steps`, splices, changed: touchedBy(script, splices), proof });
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

/** The name for what is chosen with an approval: `$docs` for "docs". */
export function nameOfChoice(script: Script, text: string): string {
  const expr = readValue(text);
  const word = (expr?.type === "text" ? expr.value : "").split(".").at(-1)!.replace(/\W+/g, "_");
  return freeNameIn(script, /^[A-Za-z_]\w*$/.test(word) ? word : "chosen");
}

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
  if (kind === "ask" && key === "agent") return put(behind(step, "question"), "from ");
  if (kind === "ask" && key === "as") return save([[at(behind(step, "agent", "question")!, ` as ${text}`)]]);
  if (kind === "ask" && key === "like") return put(behind(step, "as", "agent", "question"), "like ");
  if (kind === "approve" && key === "detail") return put(behind(step, "question"));
  if (kind === "approve" && key === "choose") {
    const name = nameOfChoice(script, text);
    return write(script, step, label, [[at(behind(step, "detail", "question")!, ` choose ${text} into ${name}`)]], (saying) => {
      saying.values.push([key, text]);
      saying.result = name;
    });
  }
  if (kind === "import" && key === "alias") return save([[at(behind(step, "path")!, ` as ${text}`)]]);
  if (kind === "think" && (key === "model" || key === "text")) return put(key === "text" ? (behind(step, "model") ?? word.to) : word.to);
  if (kind === "think" && key === "stream") return save([[at(beforeInto(script, step), " stream")]]);
  if (kind === "think" && SETTINGS[key]) return save([[at(beforeInto(script, step), ` ${key} ${text}`)]]);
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
    (kind === "ask" && (key === "agent" || key === "as" || key === "like")) || (kind === "approve" && (key === "detail" || key === "choose")) || (kind === "import" && key === "alias") || (kind === "think" && key !== "text");
  if (!free) return refuse("This step can not do without this value.");
  if (kind === "approve" && key === "choose") {
    const lead = /\s+choose\s+$/i.exec(script.text.slice(step.text.from, slot.span.from));
    if (!lead || !step.result) return refuse(CANNOT);
    return write(script, step, `Value removed from ${called(step)}`, [[{ span: { from: step.text.from + lead.index, to: step.result.span.to }, text: "" }]], (saying) => {
      saying.values = saying.values.filter(([name]) => name !== key);
      saying.result = "";
    });
  }
  const before = script.text.slice(step.text.from, slot.span.from);
  const lead = key === "agent" ? /\s+from\s+$/i : key === "like" ? /\s+like\s+$/i : key === "as" ? /\s+as\s*:?\s*$/i : key === "by" ? /\s+(?:by|step)\s+$/i : key === "alias" ? /\s+as\s+$/i : key === "value" && kind === "set" ? /\s*(?:=|\sas|\sto)?\s*$/i : kind === "think" && !["model", "stream"].includes(key) ? /\s+(?:as|memory|fallback|observe|guard|tools)(?:\s*:)?\s*$/i : /\s+$/;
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
  const text = asWritten(typed);
  const label = `Condition of ${called(step)} changed`;
  if (text !== "" && textOf(script, cond.span) === text) return unchanged(script, label);
  const why = whyNot(text);
  if (why) return refuse(why);
  return write(script, step, label, both(text).map((value) => [fill(script, cond.span, value)]), (saying) => void (saying.ways[wayIndex][1] = bare(text)));
}
