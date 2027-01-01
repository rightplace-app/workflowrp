/**
 * What is wrong with a step, in plain words: the amber lines.
 *
 * A line is here only when it is certain, as the reference of the language (robinpath-rs/spec) says it:
 * a value is missing, the language can not read what is written, or the step does something else than
 * it seems to do. Many of these depend on the steps around it, so the text of a step alone does not say
 * whether its lines are still right.
 */
import { missingFields } from "./tool-steps.ts";
import { entryOf } from "./catalog.ts";
import type { ValueType } from "./catalog.ts";
import { childrenOf } from "./edit-condition.ts";
import { callsOf } from "./edit-names.ts";
import { readValue } from "./expr.ts";
import { fieldsOf } from "./fields.ts";
import { isLost } from "./last-value.ts";
import { constBefore, kindOfCall, numbersOf, readsOf } from "./names.ts";
import { runsThough } from "./off.ts";
import { listsOf, placeOfStep, textOf, walk } from "./read.ts";
import { stopsOf } from "./runner.ts";
import type { Stop } from "./runner.ts";
import { calledBy, heardBy, isShut, replacedBy } from "./scopes.ts";
import { functionOf, rangeOf } from "./sentence.ts";
import type { Ctx } from "./sentence.ts";
import type { Expr, Part, Script, Slot, Span, Step } from "./types.ts";
import { isBuiltIn } from "./words.ts";

export interface StepProblem {
  /** The field it belongs to, as `Field.key`; "" for the step as a whole. */
  key: string;
  /** "Needs a list", without an end; every other one is a whole sentence, or two. */
  text: string;
}

const NEEDS: Record<ValueType, string> = {
  any: "Needs a value", text: "Needs a text", number: "Needs a number", flag: "Needs yes or no", list: "Needs a list", object: "Needs an object", name: "Needs a name", condition: "Needs a condition", date: "Needs a date",
};

/** Everything that is wrong with a step, the worst first. */
export function problemsOf(step: Step, ctx: Ctx): StepProblem[] {
  const { script } = ctx;
  const needs = fieldsOf(step, ctx).filter((field) => field.required && field.text.trim() === "").map((field) => ({ key: field.key, text: NEEDS[field.type] }));
  const found = [
    ...needs,
    ...unread(step, script, needs.length > 0),
    ...calls(step, ctx),
    ...given(step, script),
    ...events(step, script),
    ...leaving(step, script),
    ...rounds(step),
    ...conditions(step, script),
    ...(runsThough(step) ? [{ key: "", text: "It runs: “@disabled” does nothing yet." }] : []),
  ];
  const kept = constBefore(script, step.id);
  if (kept) {
    const same = placeOfStep(script, kept.by)?.part === placeOfStep(script, step.id)?.part;
    found.push({ key: step.kind === "set" ? "name" : "result", text: `${kept.name} gets a new value here, though ${same ? `step ${numbersOf(script).get(kept.by)}` : "another step"} says to keep it.` });
  }
  if (found.length < 2) return found;
  const met = new Set<string>();
  return found.filter(({ text }) => !met.has(text) && met.add(text));
}

/** All lines of a step as one: "Needs a name and a list. The result is not kept." */
export function lineOf(problems: readonly StepProblem[]): string {
  const texts = [...new Set(problems.map((problem) => problem.text))];
  const needs = texts.filter((text) => text.startsWith("Needs "));
  const others = texts.filter((text) => !needs.includes(text));
  const first = needs.map((text, index) => (index === 0 ? text : text.slice(6))).join(" and ");
  return [first && others.length > 0 ? `${first}.` : first, ...others].filter(Boolean).join(" ");
}

/** What is wrong with a function: nobody can ever call it. */
export function problemsOfPart(part: Part, { script }: Ctx): string[] {
  if (part.kind !== "def") return [];
  if (isBuiltIn(part.name)) return [`The language has a step "${part.name}" of its own and always takes that one. Give the function another name.`];
  const other = replacedBy(script, part);
  if (!other || callersIn(script).some(({ step, name, at }) => name === part.name && calledBy(script, step, name, at)?.part === part)) return [];
  return [`Another function "${part.name}" stands further down and takes its place, so this one never runs.`];
}

/* -------------------------------------------- what the language can not read */

const stops = new WeakMap<Script, Map<string, Stop[]>>();

/** What the language can not read, by the innermost step it stands in. */
function stopsBy(script: Script): Map<string, Stop[]> {
  let known = stops.get(script);
  if (known) return known;
  stops.set(script, (known = new Map()));
  for (const stop of stopsOf(script.text)) {
    let step: Step | null = null;
    for (const part of script.parts) walk(part, (one) => { if (one.text.from <= stop.from && stop.from < one.text.to) step = one; });
    const { id } = (step ?? {}) as Partial<Step>;
    if (id) known.set(id, [...(known.get(id) ?? []), stop]);
  }
  return known;
}

/** These take their words as they are written, so no name and no calculation can stand there. */
const AS_WRITTEN = new Set(["ask", "approve", "import", "emit", "remember", "forget", "think"]);

/** `isOpen`: a value is missing. Then it is said already why the language can not go on at the end of the line. */
function unread(step: Step, script: Script, isOpen: boolean): StepProblem[] {
  const found = (stopsBy(script).get(step.id) ?? []).filter(({ at }) => !(isOpen && /^\s*(?:#|$)/m.test(script.text.slice(at)))).map(({ at, why }): StepProblem => {
    const slot = [...step.slots, ...step.ways.flatMap((way) => way.cond ?? [])].find(({ span }) => span.from <= at && at < span.to);
    const key = keyOf(step, slot);
    const letter = script.text[at];
    if (letter === ",") return { key, text: "Between the values stands no comma. Write them side by side." };
    if (letter === "!" && /^!\s*[$\w(]/.test(script.text.slice(at, at + 9))) return { key, text: "The language does not know \"!\". Write \"not\" instead." };
    if (slot && step.kind === "think" && key === "as") return { key, text: "Here only one plain word can stand, such as json." };
    if (slot && step.kind === "think" && key === "observe") return { key, text: "Here only a plain name can stand, such as $orders." };
    if (slot && slot.span.from === at && AS_WRITTEN.has(step.kind)) return { key, text: "Here only a text in quotes can stand, no name and no calculation." };
    return { key, text: why };
  });
  if (found.length > 0) return found;
  return condsOf(step).flatMap((slot): StepProblem[] => {
    const text = textOf(script, slot.span);
    if (slot.expr.type !== "code" || text === "" || readValue(text)) return [];
    const [, left, word, right] = /^(\S+)\s+([A-Za-z]\w*)\s+(.+)$/s.exec(text) ?? [];
    const hint = ["contains", "startsWith", "endsWith"].includes(word) ? `Write: string.${word} ${left} ${right}` : word === "is" ? "Write \"==\" instead of \"is\"." : "Compare with ==, !=, < and >, and join with \"and\", \"or\" and \"not\".";
    return [{ key: keyOf(step, slot), text: `The language can not read this condition. ${hint}` }];
  });
}

const condsOf = (step: Step): Slot[] => (step.kind === "if" ? step.ways.flatMap((way) => way.cond ?? []) : step.slots.filter((slot) => slot.key === "cond"));

/** The key of the field that shows this value. */
function keyOf(step: Step, slot: Slot | undefined): string {
  if (!slot) return "";
  const way = step.kind === "if" ? step.ways.findIndex((one) => one.cond === slot) : -1;
  return way < 0 ? slot.key : `${way}:cond`;
}

/* ------------------------------------------------------------------- calls */

interface Caller { step: string; name: string; at: number }
const callers = new WeakMap<Script, Caller[]>();
const callersOfStep = new WeakMap<Script, Map<string, Caller[]>>();

function callersIn(script: Script): Caller[] {
  let known = callers.get(script);
  if (!known) callers.set(script, (known = callsOf(script).calls.flatMap(({ name, span, thing }) => (thing.type === "step" ? [{ step: thing.id, name, at: span.from }] : []))));
  return known;
}

function callsIn(script: Script, stepId: string): Caller[] {
  let known = callersOfStep.get(script);
  if (!known) {
    callersOfStep.set(script, (known = new Map()));
    for (const caller of callersIn(script)) known.set(caller.step, [...(known.get(caller.step) ?? []), caller]);
  }
  return known.get(stepId) ?? [];
}

/** What the result of these is made of: the same thing, changed. So a person may think that the thing itself changes. */
const SAME: Record<string, string> = { math: "number", array: "list", string: "text", object: "object" };
const REPEATS = new Set(["repeat"]);

function calls(step: Step, ctx: Ctx): StepProblem[] {
  const { script } = ctx;
  const found: StepProblem[] = [];
  for (const { name, at } of callsIn(script, step.id)) {
    if (isBuiltIn(name)) {
      if (script.parts.some((part) => part.kind === "def" && part.name === name)) found.push({ key: "", text: `This is the "${name}" of the language, not your function. Give the function another name.` });
      continue;
    }
    const called = calledBy(script, step.id, name, at);
    if (called?.how === "later") found.push({ key: "", text: `The function "${name}" stands further down, so it is not there yet. Move it above this step.` });
    if (called?.how === "away") found.push({ key: "", text: `The function "${name}" is not known here: it is made inside of another block, and only there.` });
  }
  if (step.kind !== "call") return found;

  const { name } = step;
  const own = functionOf(script, name) !== null;
  // What another module does with its values, or with steps, nobody can say here.
  const isKnown = own || isBuiltIn(name) || name === "repeat" || (entryOf(ctx.catalog, step) !== null && !ctx.catalog.byId.has(`own:${name}`));
  if (!isKnown) return found;
  const tool = entryOf(ctx.catalog, step)?.tool;
  if (tool) {
    const first = step.slots.find((one) => one.key === "arg:0")?.expr;
    if (tool.fieldsKey === "arg:1" && first?.type === "text" && first.value === "") found.push({ key: "arg:0", text: "Choose the Resource this tool works on" });
    if (tool.fieldsKey === "arg:1" && first?.type === "object") found.push({ key: "arg:0", text: "The Resource this tool works on is missing in front of the fields" });
    const missing = missingFields(script, step, tool);
    if (missing.length > 0) found.push({ key: tool.fieldsKey, text: `Still to fill in: ${missing.join(", ")}` });
    const slot = step.slots.find((one) => one.key === tool.fieldsKey);
    if (slot && ["text", "number", "flag", "list"].includes(slot.expr.type)) found.push({ key: tool.fieldsKey, text: "This tool takes one object with its fields, such as {name: \"Ada\"}" });
  }
  if (!own) {
    for (const { key } of step.slots) {
      const word = key.startsWith("named:") ? key.slice(6).replace(/#\d+$/, "") : null;
      if (word) found.push({ key, text: `This step does not know "${word}=". Write the value alone, in its place.` });
    }
  }
  if (step.ways.length > 0 && !REPEATS.has(name)) found.push({ key: "", text: `The steps inside never run: "${name}" does nothing with them.` });
  if (name === "repeat" && step.ways.length === 0) found.push({ key: "", text: "There are no steps to repeat. Write \"with\" at the end of this line, and \"endwith\" below the steps." });

  const [first] = step.slots;
  if (name === "array.push" && step.slots.length > 1 && first.expr.type === "name" && (first.expr.path !== "" || first.expr.name === "$") && !(step.result && step.result.span.from < step.word.from)) {
    const list = textOf(script, first.span);
    const to = step.result ? step.result.name + step.result.path : list;
    const why = step.result ? `The list in ${list} is not taken here: ${to} gets only the new item.` : `${list} does not change here: the language adds only to a name without a dot or a place behind it.`;
    found.push({ key: first.key, text: list === "$" ? "This adds nothing to the last value. Give that list a name first." : `${why} Write: ${to} = array.push ${list} ${textOf(script, step.slots[1].span)}` });
  }
  if (isLost(script, step)) {
    const changed = first.expr.type === "name" && first.expr.name !== "$" && kindOfCall(name, undefined) === SAME[name.includes(".") ? name.slice(0, name.indexOf(".")) : "math"];
    found.push({ key: "result", text: `${changed ? `${textOf(script, first.span)} stays as it is: the result is not kept.` : "The result is not kept."} Give it a name under "Save the result as".` });
  }
  return found;
}

/* ------------------------------------------------- what a function is given */

interface Takes {
  /** The names its steps read, `$2` and `$args` among them. */
  reads: Set<string>;
  /** What it can do without: it has a value of its own for it, or asks whether it is there. */
  spares: Set<string>;
}
const taken = new WeakMap<Part, Takes>();

function takesOf(script: Script, part: Part): Takes {
  const known = taken.get(part);
  if (known) return known;
  const takes: Takes = { reads: new Set(), spares: new Set() };
  taken.set(part, takes);
  /** `if $b`, `if not $b` and `if $b == null`, also as one of several conditions. */
  const asks = (expr: Expr): void => {
    if (expr.type === "name") takes.spares.add(expr.name);
    else if (expr.type === "not" || expr.type === "group") childrenOf(expr).forEach(asks);
    else if (expr.type === "binary" && (expr.op === "and" || expr.op === "or" || ((expr.op === "==" || expr.op === "!=") && [expr.left, expr.right].some((side) => side.type === "empty")))) childrenOf(expr).forEach(asks);
  };
  walk(part, (step) => {
    for (const name of readsOf(script, step)) takes.reads.add(name);
    if (step.kind === "set" && step.form === "default" && step.result) takes.spares.add(step.result.name);
    for (const { expr } of condsOf(step)) asks(expr);
  });
  return takes;
}

const LONG_VALUE = 30;
const shortOf = (text: string): string => {
  const [line] = text.split("\n");
  return line.length < text.length || line.length > LONG_VALUE ? `${line.slice(0, LONG_VALUE)}…` : line;
};

/**
 * A call and its function do not fit together, as after an input was added or taken away: the calls are
 * never changed with it. What is not given is empty in there, and what is too much is dropped, unless the
 * function reads it as `$2` or in `$args` (robinpath-rs/spec/03-executor.md, 10.2).
 */
function given(step: Step, script: Script): StepProblem[] {
  const found: StepProblem[] = [];
  const compare = (name: string, at: number, args: readonly { key: string; span: Span }[], where: string): void => {
    const called = isBuiltIn(name) ? null : calledBy(script, step.id, name, at);
    if (called?.how !== "now") return;
    const { reads, spares } = takesOf(script, called.part);
    const takes = called.part.params.map((param) => param.name.slice(1));
    const wordOf = (key: string): string | null => (key.startsWith("named:") ? key.slice(6).replace(/#\d+$/, "") : null);
    const byPlace = args.filter(({ key }) => wordOf(key) === null);
    const words = args.map(({ key }) => wordOf(key));
    takes.forEach((word, index) => {
      if (index < byPlace.length || words.includes(word) || spares.has(`$${word}`) || spares.has(`$${index + 1}`)) return;
      found.push({ key: where || `arg:${index}`, text: `Needs a value for "${word}"${where ? ` of "${name}"` : ""}` });
    });
    const count = takes.length === 0 ? "nothing" : takes.length === 1 ? "only one value" : `only ${takes.length} values`;
    byPlace.slice(takes.length).forEach(({ key, span }, index) => {
      if (!reads.has(`$${takes.length + index + 1}`)) found.push({ key: where || key, text: `The function "${name}" takes ${count}, so ${shortOf(textOf(script, span))} is not used.` });
    });
    for (const { key } of args) {
      const word = wordOf(key);
      if (word && !takes.includes(word) && !reads.has("$args")) found.push({ key: where || key, text: `The function "${name}" does not take "${word}", so this value is not used.` });
    }
  };
  if (step.kind === "call") compare(step.name, step.word.from, step.slots, "");
  // A call in a value or a condition: `$net = $gross - tax($gross)`. Without brackets it may be only the name of the function, as in `meta tax "author" "Kim"`.
  const look = (expr: Expr, where: string): void => {
    if (expr.type === "call" && expr.brackets) compare(expr.name, expr.span.from, expr.args.map(({ span }, index) => ({ key: `arg:${index}`, span })), where);
    childrenOf(expr).forEach((child) => look(child, where));
  };
  for (const slot of new Set([...step.slots, ...condsOf(step)])) look(slot.expr, keyOf(step, slot));
  return found;
}

/* ------------------------------------------------------------------ events */

function events(step: Step, script: Script): StepProblem[] {
  const event = step.kind === "emit" ? step.slots.find((slot) => slot.key === "event") : undefined;
  if (!event) return [];
  const name = event.expr.type === "text" ? event.expr.value : textOf(script, event.span);
  const heard = heardBy(script, step.id, name, step.text.from);
  if (!heard || heard.how === "now") return [];
  if (heard.how === "later") return [{ key: "event", text: `Nothing hears this: the steps for "${name}" stand further down, so they are not there yet.` }];
  return [{ key: "event", text: `Nothing hears this: what is sent inside of ${roomOf(script, step)} stays in there.` }];
}

/** The room a step runs in, in words. */
function roomOf(script: Script, step: Step): string {
  let place = placeOfStep(script, step.id);
  while (place?.up) {
    const { up, list } = place;
    if (up.kind === "repeat" || up.name === "repeat") return "\"Repeat\"";
    if (up.kind === "call") return "steps behind \"with\"";
    if (isShut(up, listsOf(script).get(list.id)!.way!)) return "a \"Do group\" that knows only some names";
    place = placeOfStep(script, up.id);
  }
  return "a function";
}

/* ------------------------------------------------------------------- loops */

/** `break` and `continue` do not get out of everything. */
function leaving(step: Step, script: Script): StepProblem[] {
  if (step.kind !== "break" && step.kind !== "continue") return [];
  const say = (text: string): StepProblem[] => [{ key: "", text }];
  let place = placeOfStep(script, step.id);
  while (place?.up) {
    const { up, list } = place;
    if (up.kind === "for" || up.kind === "count" || up.kind === "while") return [];
    if (up.kind === "repeat" || up.name === "repeat") return say(step.kind === "break" ? "\"Repeat\" can not be left early. Take \"Count\" for that." : "This does not work in \"Repeat\". Take \"Return\", which ends only this round.");
    if (up.kind === "call") return say("There is no loop here to leave. The workflow stops with an error.");
    const way = listsOf(script).get(list.id)!.way!;
    if (up.kind === "try" && (up.ways.length === 1 || way.kind !== "catch")) return say(`In "Try" this counts as a failure: ${up.ways.length > 1 ? "\"If it fails\" runs, and the loop goes on" : "only the rest of it is left out, and the loop goes on"}.`);
    place = placeOfStep(script, up.id);
  }
  return place?.part.kind === "main" ? say("There is no loop here to leave. The workflow stops with an error.") : [];
}

const whole = (expr: Expr | undefined): number | null => {
  if (expr?.type === "group") return whole(expr.inner);
  if (expr?.type === "number") return Math.trunc(expr.value);
  const inner = expr?.type === "minus" ? whole(expr.value) : null;
  return inner === null ? null : -inner;
};

/** A count that never gets where it should. */
function rounds(step: Step): StepProblem[] {
  const range = rangeOf(step);
  if (step.kind !== "count" && range?.name !== "range") return [];
  const [from, to, by] = range ? range.args : ["from", "to", "by"].map((key) => step.slots.find((slot) => slot.key === key)?.expr);
  const [start, end, far] = [whole(from), whole(to), by ? whole(by) : range ? 1 : null];
  const key = range ? "list" : "by";
  if (far === 0) return [{ key, text: "The way from one number to the next can not be 0, and what stands behind a point does not count. The workflow stops here." }];
  if (start === null || end === null || far === null || (end - start) * far >= 0) return [];
  const never = `No round runs: from ${start} in steps of ${far} the count never gets to ${end}.`;
  return [{ key, text: `${never} ${range ? `Write: range ${start} ${end} ${-far}` : `Leave "By" empty, and it counts ${end < start ? "down" : "up"}.`}` }];
}

/* -------------------------------------------------------------- conditions */

const FIXED = new Set(["text", "number", "empty", "list", "object"]);

/** `not $status == "paid"` asks whether `not $status` is "paid", which it never is. */
function conditions(step: Step, script: Script): StepProblem[] {
  return condsOf(step).flatMap((slot): StepProblem[] => {
    const found: StepProblem[] = [];
    const look = (expr: Expr) => {
      if (expr.type === "binary" && ["==", "!=", "<", "<=", ">", ">="].includes(expr.op) && expr.left.type === "not" && FIXED.has(expr.right.type)) {
        const [all, inner] = [textOf(script, expr.span), textOf(script, expr.left.value.span)];
        found.push({ key: keyOf(step, slot), text: `"not" takes only ${inner} here. For the opposite of all of it write: not (${all.slice(expr.left.value.span.from - expr.span.from)})` });
      }
      childrenOf(expr).forEach(look);
    };
    look(slot.expr);
    return found;
  });
}

/** "2 problems", of those for which the script cannot be read: the same number in the panel and in the footer. */
export function problemCount({ problems }: Pick<Script, "problems">): string {
  const count = problems.filter((problem) => problem.locks).length;
  return count === 1 ? "1 problem" : `${count} problems`;
}
