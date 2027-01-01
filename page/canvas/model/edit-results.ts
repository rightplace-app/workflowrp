/**
 * The names a step makes: for its result, for the item of a loop, for the steps behind "with".
 *
 * Changing one here changes it in this step only. The edit says in `left` which steps still read the
 * old name, so that the page can offer to change them, too (`renameName` in `edit-names.ts`).
 */
import { argsOf, argsTo } from "./edit-args.ts";
import { called, finish, NO_STEP, refuse, trial, unchanged } from "./edit-base.ts";
import { readersOf } from "./edit-names.ts";
import type { Source } from "./edit-names.ts";
import { asName, BAD_NAME } from "./edit-text.ts";
import { at, CANNOT, nameOf, write } from "./edit-write.ts";
import { readValue } from "./expr.ts";
import { findStep, textOf } from "./read.ts";
import { plainTokens } from "./tokens.ts";
import type { Edit, NameRef, Script, Span, Splice, Step, Way } from "./types.ts";

const NO_NAME = "This step makes no name.";

/** The edit, with the steps that still read the name that stood there. */
function leaving(script: Script, edit: Edit, own: NameRef | null | undefined, name: string | null, source: Source): Edit {
  if (!edit.ok || !own || own.path !== "" || own.name === name || edit.splices.length === 0) return edit;
  const steps = readersOf(script, source, own.name);
  return steps.length > 0 ? { ...edit, left: { name: own.name, steps } } : edit;
}

/** What a person typed as a name: the name, `null` for none, `undefined` when it can not be one. */
function typedName(typed: string | null, path = false): string | null | undefined {
  if (typed === null || typed.trim() === "") return null;
  return asName(typed, path) ?? undefined;
}

/** Which name of a step: the one it sets, the item or the place of a loop, or the error of "If it fails". */
export type NamePlace = "name" | "item" | "key" | "error";

/** Changes the name a step makes. Without `which` it is the one a set step sets, or the item of a loop. */
export function setName(script: Script, stepId: string, typed: string | null, which?: NamePlace): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const loop = step.kind === "for" || step.kind === "count";
  const place = which ?? (loop ? "item" : step.kind === "try" ? "error" : "name");
  if (place === "name") return step.kind === "call" || step.kind === "set" ? setResult(script, stepId, typed) : refuse(NO_NAME);
  const name = typedName(typed);
  if (name === undefined) return refuse(BAD_NAME);
  if (place === "error") return setError(script, step, name);
  if (!loop) return refuse(NO_NAME);

  const label = `Name in ${called(step)} changed`;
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
  const edit = write(script, step, label, [[splice]], (saying) => {
    if (name === null) saying.makes.splice(index, 1);
    else saying.makes[index] = name;
  });
  return leaving(script, edit, own, name, { step, ways: [0], stays: true });
}

/** `catch $e` */
function setError(script: Script, step: Step, name: string | null): Edit {
  const label = `Name in ${called(step)} changed`;
  const index = step.ways.findIndex((way) => way.kind === "catch");
  const way = step.ways[index] as Way | undefined;
  const own = way?.makes[0] ?? step.makes[0];
  if (step.kind !== "try" || (!way && !own)) return refuse(NO_NAME);
  if (own && nameOf(own) === name) return unchanged(script, label);
  if (name === null && (!way || step.form === "catch")) return refuse("The language needs a name here.");
  if (name === null && !own) return unchanged(script, label);
  const splice = !own ? at(way!.head.to, ` ${name}`) : name === null ? { span: { from: way!.head.from + textOf(script, way!.head).search(/\s/), to: own.span.to }, text: "" } : { span: own.span, text: name };
  const edit = write(script, step, label, [[splice]], (saying) => {
    if (way?.makes[0] || !own) saying.ways[index][3] = name ?? "";
    else saying.makes = [name!];
  });
  return leaving(script, edit, own, name, { step, ways: [index], stays: true });
}

/**
 * A name that a way makes for the steps in it, counted from 0: `repeat 3 with $i $last`, `do $a`,
 * `catch $e`. At the place behind the last one a new name is added. `null` takes one away, where the
 * language can do without it.
 */
export function setWayName(script: Script, stepId: string, wayIndex: number, index: number, typed: string | null): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const way = step.ways[wayIndex] as Way | undefined;
  if (way?.kind === "catch") return index === 0 ? setName(script, stepId, typed, "error") : refuse(NO_NAME);
  const group = step.kind === "group" || step.kind === "try" || way?.kind === "lane";
  const takes = way?.kind === "body" && (step.kind === "call" || (step.kind === "repeat" && step.form === "with"));
  if (!way || (!group && !takes) || way.head.from === way.head.to) return refuse("This way makes no names for its steps.");
  const name = typedName(typed);
  if (name === undefined) return refuse(BAD_NAME);
  const own = way.makes[index] as NameRef | undefined;
  const last = way.makes.at(-1);
  if (!Number.isInteger(index) || index < 0 || index > way.makes.length) return refuse("The names before this one are still missing.");
  const label = `Name in ${called(step)} changed`;
  if (nameOf(own ?? null) === (name ?? "")) return unchanged(script, label);
  if (way.makes.some((ref) => nameOf(ref) === name)) return refuse(`${name} is the other name here already.`);
  if (group && (way.makes.length === 0 || (name === null && way.makes.length === 1))) return refuse("Without a name the \"Do group\" shares all names of the workflow, with one its steps know only that. This can be changed in the code only.");
  // What comes in is told apart by its order: without the first name the second would get the first value.
  if (takes && name === null && own !== last) return refuse("The second name would get the value of the first then. Take the last name away first.");

  let splice: Splice;
  if (own && name !== null) splice = { span: own.span, text: name };
  else if (!own) {
    const behind = last?.span.to ?? behindWith(script, step);
    if (behind === null) return refuse(CANNOT);
    splice = at(behind, ` ${name}`);
  } else splice = { span: { from: own.span.from - /\s*$/.exec(script.text.slice(step.text.from, own.span.from))![0].length, to: own.span.to }, text: "" };
  const names = way.makes.map(nameOf);
  names.splice(index, 1, ...(name === null ? [] : [name]));
  const edit = write(script, step, label, [[splice]], (saying) => void (saying.ways[wayIndex][3] = names.join(" ")));
  return leaving(script, edit, own, name, { step, ways: [wayIndex], stays: false });
}

/** Behind the word "with" that opens the steps of a repeat or of a call. */
function behindWith(script: Script, step: Step): number | null {
  const tokens = plainTokens(script.text, step.head.from, step.head.to);
  return tokens?.filter((token) => token.kind === "word" && token.word === "with").at(-1)?.to ?? null;
}

/** `$o["name"]` is `$o.name`: the runner takes the quotes along into the name of the field. */
const asPath = (name: string): string => name.replace(/\[\s*(["'])([A-Za-z_]\w*)\1\s*\]/g, (whole, _, word: string) => (/^(?:true|false|null)$/.test(word) ? whole : `.${word}`));
/** `$l[$i]`: behind "into" the runner would look for a place called "$i", and `$l[5]` may make another kind of value of $l. */
const isWorkedOut = (name: string): boolean => /\[(?!\s*["'])/.test(name);

/**
 * The name the result of a step gets: `into $x`, or `$x = …`. `null` takes it away. For a lane of "At
 * the same time" `way` says which one. A call that hands its values to steps ("with") can have two: its
 * own, and the one behind "with", which is that of way 0.
 */
export function setResult(script: Script, stepId: string, typed: string | null, way?: number): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const said = typedName(typed, true);
  if (said === undefined) return refuse(BAD_NAME);
  const name = said && asPath(said);
  const label = `${step.kind === "set" ? "Name in" : "Result of"} ${called(step)} changed`;
  // With one name only it does not matter where it stands: it is the one of the step.
  const inner = step.kind === "call" && step.ways[0]?.result && (way === 0 || (way === undefined && !step.result)) ? 0 : null;
  const index = inner ?? (way !== undefined && step.ways[way]?.kind === "lane" ? way : null);
  if (way !== undefined && index === null && !(way === 0 && step.kind === "repeat")) return refuse("This way gives no result.");
  const lane = index === null ? null : step.ways[index];
  if (lane && lane.head.from === lane.head.to) return refuse("This way is one step. Give the name to the result of that step.");
  const own = lane ? lane.result : step.result;
  if (nameOf(own) === (name ?? "")) return unchanged(script, label);
  if (step.kind === "set" && name === null) return refuse("This step needs a name to set.");
  if (!["call", "set", "value", "ask", "approve", "think", "group", "try", "repeat"].includes(step.kind) && !lane) return refuse("This step gives no result that could get a name.");
  if (step.kind === "value" && name === null) return unchanged(script, label);
  if (step.kind === "approve" && !own) return refuse("This step gives no result that could get a name. Let the person choose something in it first.");
  if (step.kind === "approve" && name === null) return refuse("What is chosen needs a name, so that the steps inside can use it.");

  const base = name && /^\$\w+/.exec(name)![0];
  if (name !== base && (step.kind === "ask" || step.kind === "think" || step.kind === "approve")) return refuse(`The answer needs a plain name such as ${base}. A step "Set" behind it can put it into ${name}.`);
  const calls = step.kind === "call" && step.ways.length === 0;
  if (name && isWorkedOut(name) && !calls && step.kind !== "set" && step.kind !== "value") return refuse(`The result needs a plain name such as ${base}. A step "Set" behind it can put it into ${name}.`);

  const edit = step.kind === "value" ? ofValue(script, step, name!, label) : write(script, step, label, waysTo(script, step, lane, own, name, calls), (saying) => {
    if (lane) saying.ways[index!][2] = name ?? "";
    else saying.result = name ?? "";
  });
  return leaving(script, edit, own, base, { step, ways: [], stays: true });
}

/** `5` alone in a line gets a name. The kind of the step changes with it, so what counts is that the value is still the same. */
function ofValue(script: Script, step: Step, name: string, label: string): Edit {
  const splices = [{ span: step.text, text: `${name} = ${textOf(script, step.text)}` }];
  const now = trial(script, step, splices);
  if (!now || nameOf(now.step.result) !== name || now.step.kind === "code") return refuse(CANNOT);
  return finish(script, { label, splices, changed: [step.id] });
}

/** The ways to write the new name of a result, the nicest first. */
function waysTo(script: Script, step: Step, lane: Way | null, own: NameRef | null, name: string | null, calls: boolean): Splice[][] {
  const { text } = script;
  const from = lane ? lane.head.from : step.text.from;
  const ways: Splice[][] = [];
  const inFront = own !== null && !lane && step.kind === "call" && own.span.from < step.word.from;
  if (own && name !== null && (inFront || !calls || !isWorkedOut(name))) ways.push([{ span: own.span, text: name }]);
  if (!own && name !== null && !isWorkedOut(name)) ways.push([at(lane ? lane.head.to : step.kind === "call" ? argsTo(script, step) : step.head.to, ` into ${name}`)]);
  if (inFront && name === null) ways.push([{ span: { from: step.text.from, to: step.word.to }, text: textOf(script, step.word) }]);
  if (inFront) return ways;

  let gone: Splice[] = [];
  if (own) {
    const into = /\s*\binto\s+$/i.exec(text.slice(from, own.span.from));
    if (into) gone = [{ span: { from: from + into.index, to: own.span.to }, text: "" }];
    else if (name === null) return [];
  }
  if (name === null) return [gone];
  if (!calls) return ways;
  // `$l[$i] = math.add 3 4`. The first letters are written anew: the step begins there now.
  const front = (span: Span, rest: string): Splice[] => [{ span, text: `${name} = ${rest}` }, ...gone];
  ways.push(front(step.word, textOf(script, step.word)));
  if (step.form !== "brackets") {
    const args = argsOf(script, step).map(({ lead, text: value }) => lead + (readValue(value)?.type === "call" ? `(${value})` : value));
    ways.push(front({ from: step.word.from, to: argsTo(script, step) }, `${textOf(script, step.word)}(${args.join(", ")})`));
  }
  return ways;
}
