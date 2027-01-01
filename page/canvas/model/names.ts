/**
 * Which names a step reads and makes, which names exist at a place, who made them and who uses them.
 *
 * It follows the language (robinpath-rs/spec/03-executor.md):
 * - Main and all events share their names. A function sees only what it gets and what it makes itself.
 * - `do $a … enddo` knows only `$a`, and gives nothing back but its result. `do` without names shares all.
 * - A name is filled in between backticks and in what is said to the model, never in "…" or '…'.
 * - A loop can run no time at all, one way of an `if` is not taken: a name made there may be missing later.
 *
 * How it works: for each list it is worked out once what its steps leave behind (`leaveList`), then the
 * script is gone through once from the top (`visit`). So the cost grows with the script, not with its loops.
 */
import { childrenOf } from "./edit-condition.ts";
import { callsOf } from "./edit-names.ts";
import { countSteps, isAsks, listsOf, placeOfStep, textOf, walk } from "./read.ts";
import { calledBy, heardBy, isRoom, isShut, thoughtOf } from "./scopes.ts";
import { tokensOf } from "./tokens.ts";
import type { Expr, List, NameRef, Part, Place, Script, Step } from "./types.ts";
import { isBuiltIn } from "./words.ts";

/* ------------------------------------------------------- what others use */

/** A name that exists at a place. */
export interface Named {
  /** With "$". */
  name: string;
  /** The nearest step that makes it; for what a function or an event gets, the id of that part. */
  by: string;
  /** `step`: it is a result. `loop`: it stands for the item, the number or the place of a round. `input`: the part gets it. */
  how: "step" | "loop" | "input";
  /** "text", "number", "list", "object", "yes or no", "one of $orders", or "" when the script does not say it. */
  kind: string;
  /** What stands behind it somewhere in the script: `.id`, `.status`. */
  parts: string[];
  /** False when it is only made in some cases: in one way of an "If", in a loop that may not run. */
  sure: boolean;
}

export interface Maker {
  /** The step, or the part for `input`. */
  id: string;
  how: Named["how"];
  /** "", "in the round before", or "this step, in the round before" for a running total. */
  when: string;
}

export interface User {
  /** The step that reads it. */
  id: string;
  name: string;
  /** "", or "in the next round". */
  when: string;
}

/** The names in a text that the language fills in: `` `Hello $name` ``. `\$name` stays as it is written. */
export const namesIn = (text: string): string[] => [...new Set(fillsOf(text).map((one) => one.name))];

/** The names a step itself reads, each once. The conditions of its ways are among them, the steps inside are not. */
export const readsOf = (script: Script, step: Step): string[] => (flowOf(script).found.get(step.id) ?? []).map((one) => one.read.name);

/** The names a step itself makes or changes. A running total is here and in `readsOf`. */
export const makesOf = (step: Step): string[] => [...new Set(madeBy(step).map((one) => one.name))];

/**
 * Every name that has, or may have, a value just before this step, or at this place; the nearest first.
 * The name of a loop is only offered inside of it. In an event the names of main come last, never sure.
 */
export function namesAt(script: Script, at: string | Place): Named[] {
  const flow = flowOf(script);
  const step = typeof at === "string" ? placeOfStep(script, at) : null;
  const listId = typeof at === "string" ? step?.list.id : at.list;
  const index = typeof at === "string" ? step?.index : at.at;
  const here = listId === undefined ? undefined : listsOf(script).get(listId);
  if (!here || listId === undefined || index === undefined) return [];
  const around = new Set<string>();
  for (let up = here.up; up; up = placeOfStep(script, up.id)?.up ?? null) around.add(up.id);

  const { part } = here;
  const far = script.text.length + 1;
  const rank = (def: Def) => (def.how === "input" ? -1 : def.part === part ? def.at : def.at - 2 * far);
  const met = new Set<string>();
  const found: { rank: number; named: Named }[] = [];
  for (let env: Env | null = envAt(flow, listId, index); env; env = env.up) {
    for (const [name, value] of env.own) {
      if (met.has(name)) continue;
      met.add(name);
      const makers = value.by.filter(({ def, before }) => !before && (def.how !== "loop" || around.has(def.id))).map((one) => one.def);
      if (makers.length === 0) continue;
      const def = makers.reduce((best, one) => (rank(one) > rank(best) ? one : best));
      found.push({ rank: rank(def), named: { name, by: def.id, how: def.how, kind: kindOf(flow, def), parts: partsOf(flow, def), sure: value.sure } });
    }
  }
  return found.sort((a, b) => b.rank - a.rank).map((one) => one.named);
}

/** For each name a step reads: who made the value it may find there, the nearest first. Names nobody made are left out. */
export function makersOf(script: Script, stepId: string): { name: string; by: Maker[] }[] {
  return (flowOf(script).found.get(stepId) ?? []).filter((one) => one.by.length > 0).map(({ read, by }) => ({
    name: read.name,
    by: by.map(({ def, before }): Maker => ({ id: def.id, how: def.how, when: !before ? "" : def.id === stepId ? "this step, in the round before" : "in the round before" })).reverse(),
  }));
}

/** The steps that read what this one makes, as long as no other step made the name again before. Also for the id of a function or an event: who reads what it gets. */
export const usersOf = (script: Script, id: string): User[] => flowOf(script).users.get(id) ?? [];

/**
 * Names that are read where they can have no value, by step. In doubt nothing is said: not when a piece
 * the reader does not understand could make the name, nor when a step only asks whether it has a value.
 */
export function missing(script: Script): Map<string, string[]> {
  const flow = flowOf(script);
  if (flow.missing) return flow.missing;
  const gone = (flow.missing = new Map<string, string[]>());
  if (script.problems.some((problem) => problem.locks)) return gone;
  const shared = new Set<string>();
  for (const part of script.parts) if (part.kind !== "def") for (const name of mayMake(script, part)) shared.add(name);
  for (const part of script.parts) {
    const silent = part.kind === "def" ? maybeIn(script, part) : part.kind === "on" ? shared : new Set([...maybeIn(script, part), ...script.parts.filter((one) => one.kind === "on").flatMap((one) => [...mayMake(script, one)])]);
    // To main nothing is sent along. But an event leaves its values behind, and steps behind "with" get some.
    const alone = part.kind === "main" && !script.parts.some((one) => one.kind === "on");
    const given = new Set<string>();
    walk(part, (step, _, __, up) => {
      if (up && (given.has(up.id) || isRoom(up))) given.add(step.id);
      const isSent = (name: string) => SENT.test(name) && (name === "$args" || !alone || given.has(step.id));
      const names = (flow.found.get(step.id) ?? []).filter(({ read, by }) => by.length === 0 && !read.soft && !isSent(read.name) && !silent.has(read.name)).map((one) => one.read.name);
      if (names.length > 0) gone.set(step.id, names);
    });
  }
  return gone;
}

/** The names in what a step asks that nobody gives a value, as far as one can tell. They may be meant as they stand, so `missing` says nothing of them. */
export const askedWithout = (script: Script, stepId: string): string[] => (flowOf(script).found.get(stepId) ?? []).filter((one) => one.by.length === 0).map((one) => one.read.name);

/** The amber line: "$rate has no value here yet." */
export function missingText(names: readonly string[]): string {
  const sent = names.filter((name) => SENT.test(name));
  const own = names.filter((name) => !sent.includes(name));
  const said = own.length === 0 ? [] : [own.length === 1 ? `${own[0]} has no value here yet.` : `${own.slice(0, -1).join(", ")} and ${own[own.length - 1]} have no value here yet.`];
  // "$5" is nearly always money.
  for (const name of sent) said.push(`${name} is ${name === "$0" ? "a" : `the ${nth(Number(name.slice(1)))}`} value sent along, and here is none. To write it as letters, put a backslash before it: \\${name}.`);
  return said.join(" ");
}

const nth = (number: number): string => `${number}${/1[1-3]$/.test(String(number)) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[number % 10] ?? "th")}`;

/** A name with "$" that this step gives a new value, though the step `by` said to keep the first one; `null` when there is none. */
export const constBefore = (script: Script, stepId: string): { name: string; by: string } | null => flowOf(script).consts.get(stepId) ?? null;

/** What a part gets: the inputs of a function; for an event `$1`, `$2`, as many as are sent to it or read in it. */
export function inputsOf(script: Script, part: Part): string[] {
  if (part.kind === "main") return [];
  if (part.kind === "def") return part.params.map((param) => param.name);
  let most = sentTo(script).get(part.name) ?? 0;
  walk(part, (step) => {
    for (const { name } of factsOf(script, step).reads) if (/^\$[1-9]$/.test(name)) most = Math.max(most, Number(name.slice(1)));
  });
  return Array.from({ length: most }, (_, index) => `$${index + 1}`);
}

/** The number of each step in its part, blocks and the steps inside counted as they are read, from 1. */
export function numbersOf(script: Script): Map<string, number> {
  const flow = flowOf(script);
  if (flow.numbers) return flow.numbers;
  const numbers = (flow.numbers = new Map<string, number>());
  for (const part of script.parts) {
    let number = 0;
    walk(part, (step) => void numbers.set(step.id, ++number));
  }
  return numbers;
}

/** "in makeInvoice", when a step stands in another part than the one that is shown: every part counts its steps from 1. */
export function inPart(script: Script, id: string, here: string | undefined): string {
  const part = placeOfStep(script, id)?.part;
  if (!part || part.id === here) return "";
  return part.kind === "on" ? `on ${part.name}` : `in ${part.name}`;
}

/** How many steps these are, with all that are in them. */
export const countWith = (steps: readonly Step[]): number => steps.reduce((sum, step) => sum + 1 + step.ways.reduce((inside, way) => inside + countSteps(way.list), 0), 0);

/**
 * "Deleted step 12", "Deleted step 10 with its 4 steps", "Moved 7 steps": what was done to steps, for the footer
 * and for undo. The number is the one the step had before, for that one was seen. The steps inside count, too:
 * 19 were chosen, and 19 are gone. `alone`: only the step itself was changed, not what is in it.
 */
export function doneTo(script: Script, steps: readonly Step[], done: string, alone = false): string {
  const count = countWith(steps);
  if (steps.length !== 1) return `${done} ${count} steps`;
  return `${done} step ${numbersOf(script).get(steps[0].id)}${alone || count === 1 ? "" : count === 2 ? " with its step" : ` with its ${count - 1} steps`}`;
}

/**
 * The steps that call a function or send an event, each once, in the order of the script. A step that
 * can never reach this part is not among them, though it says its name; `problemsOf` tells it there.
 */
export function callersOf(script: Script, part: Part): string[] {
  const flow = flowOf(script);
  if (!flow.callers) {
    const callers = (flow.callers = new Map<string, Set<string>>());
    const { calls, events } = callsOf(script);
    for (const [spots, find] of [[calls, calledBy], [events, heardBy]] as const) {
      for (const { name, thing, span } of spots) {
        const found = thing.type === "step" && !(find === calledBy && isBuiltIn(name)) ? find(script, thing.id, name, span.from) : null;
        if (!found || found.how === "away") continue;
        if (!callers.has(found.part.id)) callers.set(found.part.id, new Set());
        callers.get(found.part.id)!.add(thing.id);
      }
    }
  }
  return [...(flow.callers.get(part.id) ?? [])];
}

/* ------------------------------------------------ what one step says */

interface Read {
  name: string;
  /** Nothing is wrong when it has no value: the step only asks for it, or has another value ready. */
  soft: boolean;
  /** Written without "$": `log total`. It is the name `$total` only when there is one. */
  bare: boolean;
}

interface Facts {
  reads: Read[];
  /** Every `$order.total` as it stands there. */
  seen: { name: string; path: string }[];
  /** Names that a piece of script inside may make: nobody can say for sure. */
  maybe: string[];
}

/** `$1`, `$args`: what is sent along. They are there without a step that makes them. */
const SENT = /^\$(?:\d+|args)$/;
/** These only ask whether there is a value, or have another one ready. */
const ASKS = new Set(["has", "empty", "forget", "isNull", "isDefined", "fallback", "assign", "clear", "test.assertNull", "test.assertNotNull"]);

/** `test.assertEqual $x null` is `$x == null`. */
const asksNothing = ({ name, slots }: Step): boolean => /^test\.assert(?:Not)?Equal$/.test(name) && slots.some(({ expr }) => expr.type === "empty");

const PATH = "((?:\\.\\w+|\\[[^\\]\\s]*\\])*)";
const FILLED = new RegExp(`(?<!\\\\)(\\$\\w+)${PATH}`, "g");
/** In a text for the model "$5" is money. */
const FILLED_IN_WORDS = new RegExp(`(\\$[A-Za-z_]\\w*)${PATH}`, "g");

const fillsOf = (text: string, words = false): { name: string; path: string }[] => [...text.matchAll(words ? FILLED_IN_WORDS : FILLED)].map(([, name, path]) => ({ name, path }));

const factsBy = new WeakMap<Step, Facts>();

function factsOf(script: Script, step: Step): Facts {
  const known = factsBy.get(step);
  if (known) return known;
  const reads = new Map<string, Read>();
  const seen: Facts["seen"] = [];
  const maybe = new Set<string>();

  const add = (name: string, path: string, soft: boolean, bare = false) => {
    if (!/^\$\w+$/.test(name)) return;
    const old = reads.get(name);
    if (old) {
      old.soft &&= soft;
      old.bare &&= bare;
    } else reads.set(name, { name, soft, bare });
    if (path === "") return;
    seen.push({ name, path });
    for (const [inner] of path.matchAll(/\$[A-Za-z_]\w*/g)) add(inner, "", soft);
  };
  const fill = (text: string, soft: boolean, words = false) => {
    for (const { name, path } of fillsOf(text, words)) add(name, path, soft);
  };
  /** A piece of script that is only known as text. With `open` its statements may make names. */
  const code = (text: string, open: boolean) => {
    for (const token of tokensOf(text)) {
      const raw = text.slice(token.from, token.to);
      if (token.kind === "lines" || (token.kind === "text" && raw.startsWith("`"))) fill(raw, true);
      if (token.kind !== "name") continue;
      const [, name, path] = /^(\$\w*)(.*)$/s.exec(raw)!;
      add(name, path, true);
      if (open) maybe.add(name);
    }
  };
  const look = (expr: Expr, soft: boolean): void => {
    switch (expr.type) {
      case "name": return add(expr.name, expr.path, soft);
      case "run": return code(textOf(script, expr.span), true);
      case "code": {
        const text = textOf(script, expr.span);
        return code(text, text.includes("$("));
      }
      case "text": {
        if (expr.quote !== "`") return;
        const runs = expr.value.includes("$(");
        if (runs) for (const name of namesIn(expr.value)) maybe.add(name);
        return fill(expr.value, soft || runs);
      }
      case "call":
        if (expr.args.length === 0 && !expr.brackets && !expr.name.includes(".")) add(`$${expr.name}`, "", true, true);
        soft ||= ASKS.has(expr.name);
        break;
      case "binary":
        // `$x == null` asks whether there is a value.
        if ((expr.op === "==" || expr.op === "!=") && (expr.left.type === "empty" || expr.right.type === "empty")) soft = true;
        break;
    }
    for (const child of childrenOf(expr)) look(child, soft);
  };
  /** `if $late` asks for the value as much as it uses it. */
  const test = (expr: Expr): void => {
    if (expr.type === "name") add(expr.name, expr.path, true);
    else if (expr.type === "group" || expr.type === "not" || (expr.type === "binary" && (expr.op === "and" || expr.op === "or"))) childrenOf(expr).forEach(test);
    else look(expr, false);
  };

  const { kind } = step;
  if (kind === "code") code(textOf(script, step.text), true);
  for (const { key, span, expr } of step.slots) {
    if (kind === "import" || key === "event" || key === "title") continue;
    if (key === "cond") test(expr);
    else if (kind === "think") {
      if (key === "text") fill(textOf(script, span), true, true);
      else if (key !== "as" && key !== "guard" && key !== "tools" && key !== "observe") look(expr, true);
    } else if ((kind === "ask" || kind === "approve") && expr.type === "text") fill(expr.value, true, true); // the values are put in
    else if (kind === "ask" && key === "as") continue;
    else if (key === "text" && expr.type === "code") continue; // the lines of `remember` are kept as they are
    else if (kind === "set") look(expr, key === "value" && step.slots.some((slot) => slot.key === "fallback"));
    else look(expr, kind === "call" && (ASKS.has(step.name) || asksNothing(step) || (key === "arg:0" && pushes(step) !== null)));
  }
  if (kind === "call" && step.name === "assign" && step.slots[0]?.expr.type === "name") maybe.add(step.slots[0].expr.name);
  for (const way of step.ways) {
    if (way.cond) test(way.cond.expr);
    if (isShut(step, way)) for (const { name } of way.makes) add(name, "", false);
  }
  // `$order.total = 5` changes an order that is there; `default $x` looks at the old value first.
  for (const ref of [step.result, ...step.ways.map((way) => way.result)]) {
    if (ref && (ref.path !== "" || step.form === "default")) add(ref.name, ref.path, true);
  }
  const facts: Facts = { reads: [...reads.values()], seen, maybe: [...maybe] };
  factsBy.set(step, facts);
  return facts;
}

/** `array.push $list 5` as a step of its own changes the list itself. `$new = array.push $list 5` does not. */
function pushes(step: Step): NameRef | null {
  const first = step.slots[0]?.expr;
  if (step.kind !== "call" || step.name !== "array.push" || first?.type !== "name" || first.path !== "" || step.slots.length < 2) return null;
  return step.result && step.result.span.from < step.word.from ? null : first;
}

/** `forget $x` and `empty $x`: afterwards the name has no value. */
const takesAway = (step: Step): string | null => {
  const first = step.slots[0]?.expr;
  return step.kind === "call" && (step.name === "forget" || step.name === "empty") && first?.type === "name" && first.path === "" ? first.name : null;
};

const isLoop = (step: Step): boolean => step.kind === "for" || step.kind === "count" || step.kind === "while" || isRoom(step);

interface Made { name: string; path: string; how: "step" | "loop" }

function madeBy(step: Step): Made[] {
  const made: Made[] = [];
  const add = (ref: NameRef | null, how: Made["how"] = "step") => {
    if (ref) made.push({ name: ref.name, path: ref.path, how });
  };
  for (const ref of step.makes) add(ref, isLoop(step) ? "loop" : "step");
  for (const way of step.ways) {
    if (!isShut(step, way)) for (const ref of way.makes) add(ref, isLoop(step) ? "loop" : "step");
    add(way.result);
  }
  add(pushes(step));
  add(thoughtOf(step));
  add(step.result);
  return made;
}

/** `$docs`, or `$docs2` when a step, a function or the values of the workflow make a `$docs` already. One that is only read is free: it may have waited for this. */
export function freeNameIn(script: Script, wanted: string): string {
  const used = new Set(script.asks.map((ask) => `$${ask.name.replace(/^\$/, "")}`));
  for (const part of script.parts) {
    for (const param of part.params) used.add(param.name);
    walk(part, (step) => makesOf(step).forEach((name) => used.add(name)));
  }
  let name = `$${wanted}`;
  for (let number = 2; used.has(name); number++) name = `$${wanted}${number}`;
  return name;
}

/* ------------------------------------------------- how values travel */

/** One step that makes one name. */
interface Def { id: string; how: Named["how"]; name: string; step: Step | null; part: Part; at: number }
/** A value that may be found, and whether it is from the round before. */
interface Reach { def: Def; before: boolean }
interface Value {
  /** The oldest first. */
  by: Reach[];
  sure: boolean;
  /** No older value can be found any more. */
  whole: boolean;
  /** Set by `forget`, which holds only up to the end of the group around it: the value before, if there was one in this group. */
  before?: { value: Value | undefined };
}
type Names = Map<string, Value>;
/** The names at a place. A block writes into a layer of its own. */
interface Env { up: Env | null; own: Names }

interface Flow {
  script: Script;
  defs: Map<string, Def>;
  /** What a step and a list leave behind, by id. */
  steps: Map<string, Names>;
  lists: Map<string, Names>;
  /** What each step reads, and who may have made it. */
  found: Map<string, { read: Read; by: Reach[] }[]>;
  users: Map<string, User[]>;
  /** By function, and "main" for the rest: `$order` → `.id`; `$orders[]` → what stands behind an item of it. */
  seen: Map<string, Map<string, Set<string>>>;
  /** For each scope the names that a "For each" goes through. */
  looped: Map<string, Set<string>>;
  missing?: Map<string, string[]>;
  numbers?: Map<string, number>;
  /** By the id of a part. */
  callers?: Map<string, Set<string>>;
  /** The steps that change what an older step said to keep. */
  consts: Map<string, { name: string; by: string }>;
}

const flows = new WeakMap<Script, Flow>();

function flowOf(script: Script): Flow {
  const known = flows.get(script);
  if (known) return known;
  const flow: Flow = { script, defs: new Map(), steps: new Map(), lists: new Map(), found: new Map(), users: new Map(), seen: new Map(), looped: new Map(), consts: new Map() };
  flows.set(script, flow);
  for (const part of script.parts) leaveList(flow, part, part.list, false);
  for (const part of script.parts) visit(flow, part, part.list, startOf(flow, part));
  return flow;
}

/** With hundreds of steps that may have made a name, the last ones are enough. */
const MOST = 100;

function joined(old: Reach[], now: Reach[]): Reach[] {
  if (old.length === 0) return now;
  const here = new Set(now.map((one) => one.def));
  const kept = old.filter((one) => !here.has(one.def));
  return kept.length === 0 ? now : [...kept, ...now].slice(-MOST);
}

const later = (old: Value | undefined, now: Value): Value => (!old || now.whole ? now : { by: joined(old.by, now.by), sure: old.sure || now.sure, whole: old.whole });
const put = (names: Names, name: string, value: Value) => void names.set(name, later(names.get(name), value));

function defOf(flow: Flow, part: Part, step: Step, name: string, how: Named["how"]): Def {
  const key = `${step.id} ${name}`;
  let def = flow.defs.get(key);
  if (!def) flow.defs.set(key, (def = { id: step.id, how, name, step, part, at: step.text.from }));
  return def;
}

const valueOf = (def: Def, sure: boolean, whole = sure): Value => ({ by: [{ def, before: false }], sure, whole });

/** What is there after these steps because of them. `shut`: a "return" in here only ends the block around it. */
function leaveList(flow: Flow, part: Part, list: List, shut: boolean): Names {
  const names: Names = new Map();
  for (const item of list.items) {
    if (item.type !== "step") continue;
    for (const [name, value] of leaveStep(flow, part, item, shut)) {
      const old = names.get(name);
      // What is written after `forget` is gone behind the group, too.
      const before = value.before ? (old?.before ?? { value: old }) : old?.before;
      names.set(name, before ? { ...later(old, value), before } : later(old, value));
    }
  }
  flow.lists.set(list.id, names);
  return names;
}

const NOTHING: Names = new Map();

/** Whether a "return" can leave this block early, while the workflow goes on behind it. */
function isLeft(list: List): boolean {
  let left = false;
  walk(list, (step) => {
    if (step.kind === "return") left = true;
  });
  return left;
}

/** What `forget` took away in a group is there again behind it. */
function givenBack(names: Names): Names {
  const back: Names = new Map();
  for (const [name, value] of names) {
    const old = value.before ? value.before.value : value;
    if (old) back.set(name, old);
  }
  return back;
}

const doubtful = (names: Names): Names => new Map([...names].map(([name, { by }]) => [name, { by, sure: false, whole: false }]));

function leaveStep(flow: Flow, part: Part, step: Step, shut: boolean): Names {
  const names: Names = new Map();
  const make = (name: string, how: Made["how"], sure: boolean, whole = sure) => put(names, name, valueOf(defOf(flow, part, step, name, how), sure, whole));
  const block = step.kind === "group" || step.kind === "try" || step.kind === "together";
  const inside = shut || block || isRoom(step);
  const ways = step.ways.map((way) => {
    const all = leaveList(flow, part, way.list, inside);
    const left = block ? givenBack(all) : all;
    return { way, names: isShut(step, way) ? NOTHING : block && isLeft(way.list) ? doubtful(left) : left, end: block ? "" : endOf(way.list, inside) };
  });

  if (step.kind === "if" || (step.kind === "try" && ways.length > 1)) {
    const all = step.kind === "try" || ways.at(-1)?.way.kind === "else";
    // A way that ends the workflow leaves nothing behind; after one that ends its round, the next round may find it.
    const left = ways.filter((one) => one.end !== "part");
    const on = ways.filter((one) => one.end === "");
    for (const name of new Set(left.flatMap((one) => [...one.names.keys()]))) {
      const by = left.reduce<Reach[]>((sum, one) => joined(sum, one.names.get(name)?.by ?? []), []);
      const each = on.map((one) => one.names.get(name));
      const holds = (what: "sure" | "whole") => all && each.length > 0 && each.every((value) => value?.[what] === true);
      put(names, name, { by, sure: holds("sure"), whole: holds("whole") });
    }
  } else if (step.kind === "group" || step.kind === "together") {
    for (const { way, names: left } of ways) {
      for (const [name, value] of left) put(names, name, value);
      if (way.result) make(way.result.name, "step", true, way.result.path === "");
    }
  } else {
    for (const { way, names: left } of ways) {
      const own = new Set(isRoom(step) ? way.makes.map((ref) => ref.name) : []);
      for (const [name, value] of left) if (!own.has(name)) put(names, name, { by: value.by, sure: false, whole: false });
      if (way.result) make(way.result.name, "step", false);
    }
  }
  // The names of a loop, and what went wrong, are still there afterwards.
  for (const ref of step.makes) make(ref.name, isLoop(step) ? "loop" : "step", false);
  if (step.kind === "try") for (const way of step.ways) if (way.kind === "catch") for (const ref of way.makes) make(ref.name, "step", false);

  const list = pushes(step);
  if (list) make(list.name, "step", true);
  const thought = thoughtOf(step);
  if (thought) make(thought.name, "step", true);
  if (step.result) make(step.result.name, "step", step.kind !== "approve", step.result.path === "" && step.form !== "default" && step.kind !== "approve");
  const gone = takesAway(step);
  if (gone) names.set(gone, { by: [], sure: false, whole: true, ...(step.name === "forget" ? { before: { value: undefined } } : {}) });
  flow.steps.set(step.id, names);
  return names;
}

/** How these steps end before their end: "part" with the whole function or workflow, "round" with a loop or a block, "" not at all. */
function endOf(list: List, shut: boolean): "" | "round" | "part" {
  for (const item of list.items) {
    if (item.type !== "step") continue;
    if (item.kind === "return") return shut ? "round" : "part";
    if (item.kind === "break" || item.kind === "continue") return "round";
    if (item.kind === "if" && item.ways.at(-1)?.kind === "else") {
      const ends = item.ways.map((way) => endOf(way.list, shut));
      if (!ends.includes("")) return ends.includes("round") ? "round" : "part";
    }
  }
  return "";
}

/** The names a part begins with. */
function startOf(flow: Flow, part: Part): Env {
  const own: Names = new Map();
  // What the workflow asks for is there before its first step.
  const give = (names: Names) => {
    const [main] = flow.script.parts;
    const cards: Step[] = [];
    if (flow.script.asks.length > 0) walk(main, (step) => void (isAsks(step) && cards.push(step)));
    for (const { name: plain, span } of flow.script.asks) {
      const name = `$${plain}`;
      const card = cards.find((step) => step.text.from <= span.from && span.to <= step.text.to);
      names.set(name, valueOf({ id: card?.id ?? main.id, how: "input", name, step: null, part: main, at: main.lines.from }, true));
    }
  };
  if (part.kind === "on") {
    // Nobody knows when the event is sent, so any step of main may have been there before, or not.
    const [main] = flow.script.parts;
    give(own);
    walk(main, (step) => {
      for (const { name, how } of madeBy(step)) put(own, name, valueOf(defOf(flow, main, step, name, how), false));
    });
  }
  if (part.kind === "main") give(own);
  for (const name of inputsOf(flow.script, part)) own.set(name, valueOf({ id: part.id, how: "input", name, step: null, part, at: part.lines.from }, true));
  return { up: null, own };
}

function valueIn(env: Env | null, name: string): Value | undefined {
  for (let layer = env; layer; layer = layer.up) {
    const value = layer.own.get(name);
    if (value) return value;
  }
  return undefined;
}

const store = (env: Env, name: string, value: Value) => void env.own.set(name, later(valueIn(env, name), value));

/** The names at the beginning of a way. */
function enter(flow: Flow, part: Part, env: Env, step: Step, index: number): Env {
  const way = step.ways[index];
  const inside: Env = { up: env, own: new Map() };
  const give = (ref: NameRef, how: Named["how"]) => void inside.own.set(ref.name, valueOf(defOf(flow, part, step, ref.name, how), true));
  if (step.kind === "together") {
    // One lane after the other, as the language does it.
    for (const before of step.ways.slice(0, index)) {
      if (!isShut(step, before)) for (const [name, value] of flow.lists.get(before.list.id) ?? NOTHING) store(inside, name, value);
      if (before.result) store(inside, before.result.name, valueOf(defOf(flow, part, step, before.result.name, "step"), true, before.result.path === ""));
    }
  }
  if (isShut(step, way)) {
    const own: Names = new Map();
    for (const { name } of way.makes) own.set(name, valueIn(inside, name) ?? valueOf({ id: step.id, how: "input", name, step, part, at: step.text.from }, false));
    return { up: null, own };
  }
  if (isLoop(step)) {
    for (const [name, value] of flow.lists.get(way.list.id) ?? NOTHING) {
      const old = valueIn(env, name);
      inside.own.set(name, { by: joined(old?.by ?? [], value.by.map(({ def }) => ({ def, before: true }))), sure: old?.sure ?? false, whole: false });
    }
    for (const ref of [...step.makes, ...way.makes]) give(ref, "loop");
  } else if (step.kind === "try" && way.kind === "catch" && index > 0) {
    // Some of the steps above ran, up to the one that failed.
    const tried = step.ways[0];
    if (!isShut(step, tried)) for (const [name, value] of flow.lists.get(tried.list.id) ?? NOTHING) store(inside, name, { by: value.by, sure: false, whole: false });
    for (const ref of way.makes) give(ref, "step");
  } else if (step.kind === "approve" && step.result) give(step.result, "step"); // what was chosen with the yes
  return inside;
}

function visit(flow: Flow, part: Part, list: List, env: Env): void {
  for (const step of list.items) {
    if (step.type !== "step") continue;
    // `while` asks again before each round.
    const asked = step.kind === "while" ? enter(flow, part, env, step, 0) : env;
    const found = factsOf(flow.script, step).reads.map((read) => ({ read, by: valueIn(asked, read.name)?.by ?? [] })).filter(({ read, by }) => !read.bare || by.length > 0);
    flow.found.set(step.id, found);
    for (const { read, by } of found) {
      for (const { def, before } of by) {
        if (def.id === step.id) continue;
        const users = flow.users.get(def.id);
        const user: User = { id: step.id, name: read.name, when: before ? "in the next round" : "" };
        if (users) users.push(user);
        else flow.users.set(def.id, [user]);
      }
    }
    for (const name of makesOf(step)) {
      const kept = valueIn(env, name)?.by.find(({ def }) => def.step?.form === "const" && def.id !== step.id);
      if (kept && !step.ways.some((way) => isRoom(step) && way.makes.some((ref) => ref.name === name))) flow.consts.set(step.id, { name, by: kept.def.id });
    }
    step.ways.forEach((way, index) => visit(flow, part, way.list, enter(flow, part, env, step, index)));
    for (const [name, value] of flow.steps.get(step.id) ?? NOTHING) store(env, name, value);
  }
}

/** The names before the item at this position of a list. */
function envAt(flow: Flow, listId: string, index: number): Env {
  const { list, up, way, part } = listsOf(flow.script).get(listId)!;
  let env: Env;
  if (!up || !way) env = startOf(flow, part);
  else {
    const place = placeOfStep(flow.script, up.id)!;
    env = enter(flow, part, envAt(flow, place.list.id, place.index), up, up.ways.indexOf(way));
  }
  for (const item of list.items.slice(0, index)) {
    if (item.type === "step") for (const [name, value] of flow.steps.get(item.id) ?? NOTHING) store(env, name, value);
  }
  return env;
}

/* ------------------------------------------- what nobody can say for sure */

/** Names that pieces the reader does not understand may make in this part. */
function maybeIn(script: Script, part: Part): Set<string> {
  const names = new Set<string>();
  walk(part, (step) => factsOf(script, step).maybe.forEach((name) => names.add(name)));
  return names;
}

/** Those, and every name the steps of the part make. */
function mayMake(script: Script, part: Part): Set<string> {
  const names = maybeIn(script, part);
  walk(part, (step) => madeBy(step).forEach(({ name }) => names.add(name)));
  return names;
}

/** How many values are sent along with each event, at most. */
function sentTo(script: Script): Map<string, number> {
  const known = sent.get(script);
  if (known) return known;
  const most = new Map<string, number>();
  for (const part of script.parts) {
    walk(part, (step) => {
      const event = step.kind === "emit" ? step.slots[0] : undefined;
      if (!event) return;
      const name = event.expr.type === "text" ? event.expr.value : textOf(script, event.span);
      most.set(name, Math.max(most.get(name) ?? 0, step.slots.length - 1));
    });
  }
  sent.set(script, most);
  return most;
}
const sent = new WeakMap<Script, Map<string, number>>();

/* ----------------------------------------------------- kinds and parts */

const NUMBER = "number", TEXT = "text", LIST = "list", OBJECT = "object", FLAG = "yes or no";

/** What the steps of the modules give back, where it is always the same kind. */
const GIVES: readonly [RegExp, string][] = [
  [/^math\.|^string\.(?:length|indexOf|lastIndexOf|charCodeAt)$|^array\.(?:length|indexOf)$|^object\.keyLength$|^time\.(?:timestamp|diffDays)$|^random\.(?:int|float)$|^(?:add|subtract|multiply|divide|toNumber)$/, NUMBER],
  [/^string\.(?:contains|startsWith|endsWith)$|^array\.contains$|^json\.isValid$|^file\.exists$|^env\.has$|^(?:toBoolean|isNull|isDefined|has)$/, FLAG],
  [/^string\.split$|^array\.(?:push|unshift|set|slice|concat|reverse|sort|unique|flatten|range|keys|values|create)$|^object\.(?:keys|values|entries)$|^(?:range|array|keys|values|entries)$/, LIST],
  [/^http\.|^object\.merge$|^(?:merge|obj)$/, OBJECT],
  [/^string\.|^array\.join$|^json\.stringify$|^file\.read$|^random\.uuid$|^crypto\.|^env\.get$|^(?:say|type|getType|toString)$/, TEXT],
];
const ONE_ITEM = /^array\.(?:get|first|last|pop|shift)$|^random\.choice$/;

/** The step that made a name which another step reads. */
const makerIn = (flow: Flow, step: Step, name: string): Def | undefined => flow.found.get(step.id)?.find((one) => one.read.name === name)?.by.at(-1)?.def;

const slotOf = (step: Step, key: string): Expr | undefined => step.slots.find((slot) => slot.key === key)?.expr;

/** What it is, or, when no step says that, what it has to be: only a list can be gone through. */
const kindOf = (flow: Flow, def: Def, deep = 0): string => madeKind(flow, def, deep) || (loopedIn(flow, def.part).has(def.name) ? LIST : "");

function madeKind(flow: Flow, def: Def, deep: number): string {
  const { step, how, name } = def;
  if (!step || how === "input" || deep > 8) return "";
  const kindIn = (expr: Expr | undefined): string => (expr ? kindOfValue(expr, (ref) => { const maker = makerIn(flow, step, ref); return maker ? kindOf(flow, maker, deep + 1) : ""; }) : "");
  if (how === "loop") {
    if (step.kind === "count" || step.makes[1]?.name === name) return NUMBER;
    if (isRoom(step)) return step.name === "repeat" && step.ways[0]?.makes[0]?.name === name ? NUMBER : "";
    const list = slotOf(step, "list");
    if (list?.type === "name") return `one of ${list.name}${list.path}`;
    const kinds = list?.type === "list" ? new Set(list.items.map(kindIn)) : null;
    return kinds?.size === 1 ? [...kinds][0] : "one item";
  }
  const { result } = step;
  if (result?.name === name && result.path !== "") return result.path.startsWith("[") ? LIST : OBJECT;
  if (step.kind === "set") return result?.name === name ? kindIn(slotOf(step, "value")) : "";
  if (step.kind === "call") {
    if (pushes(step)) return LIST;
    if (result?.name !== name) return "";
    const given = returnsOf(flow, step).map(({ expr, by }) => (by ? kindOf(flow, by, deep + 1) : kindOfValue(expr, () => "")));
    return given.length > 0 ? (given.every((one) => one === given[0]) ? given[0] : "") : kindOfCall(step.name, step.slots[0]?.expr);
  }
  if (step.kind === "approve") return result?.name === name ? TEXT : FLAG;
  if (step.kind === "think") return slotOf(step, "as") && result?.name === name ? "" : TEXT;
  if (step.kind === "ask") return { json: "", number: NUMBER, boolean: FLAG }[textOf(flow.script, slotOf(step, "as")?.span ?? { from: 0, to: 0 })] ?? TEXT;
  return (step.kind === "try" && result?.name !== name) ? TEXT : "";
}

/** What the function that a step calls returns, once for each "Return" in it. `by`: who made the name that is returned. */
function returnsOf(flow: Flow, call: Step): { expr: Expr; by?: Def }[] {
  const own = isBuiltIn(call.name) ? undefined : flow.script.parts.findLast((part) => part.kind === "def" && part.name === call.name);
  const given: { expr: Expr; by?: Def }[] = [];
  if (own) {
    walk(own, (step) => {
      const expr = step.kind === "return" ? slotOf(step, "value") : undefined;
      if (expr) given.push({ expr, ...(expr.type === "name" && expr.path === "" ? { by: makerIn(flow, step, expr.name) } : {}) });
    });
  }
  return given;
}

/** What a step of a module gives back; "" when that is not always the same kind. */
export function kindOfCall(name: string, first: Expr | undefined): string {
  if (ONE_ITEM.test(name)) return first?.type === "name" ? `one of ${first.name}${first.path}` : "";
  return GIVES.find(([pattern]) => pattern.test(name))?.[1] ?? "";
}

function kindOfValue(expr: Expr, known: (name: string) => string): string {
  switch (expr.type) {
    case "text": return TEXT;
    case "number": case "minus": return NUMBER;
    case "flag": case "not": return FLAG;
    case "list": return LIST;
    case "object": return OBJECT;
    case "group": return kindOfValue(expr.inner, known);
    case "name": return expr.path === "" ? known(expr.name) : "";
    case "call": return kindOfCall(expr.name, expr.args[0]);
    case "binary": {
      if (!["+", "-", "*", "/", "%"].includes(expr.op)) return FLAG;
      if (expr.op !== "+") return NUMBER;
      // "+" also puts texts together.
      const sides = [kindOfValue(expr.left, known), kindOfValue(expr.right, known)];
      return sides.includes(TEXT) ? TEXT : sides[0] === NUMBER && sides[1] === NUMBER ? NUMBER : "";
    }
    default: return "";
  }
}

/** The parts that share their names with this one: a function has its own. */
const sharing = (flow: Flow, part: Part): Part[] => (part.kind === "def" ? [part] : flow.script.parts.filter((other) => other.kind !== "def"));

/** The names a "For each" goes through. */
function loopedIn(flow: Flow, part: Part): Set<string> {
  const scope = part.kind === "def" ? part.id : "main";
  let looped = flow.looped.get(scope);
  if (looped) return looped;
  flow.looped.set(scope, (looped = new Set()));
  for (const one of sharing(flow, part)) {
    walk(one, (step) => {
      const list = step.kind === "for" ? slotOf(step, "list") : undefined;
      if (list?.type === "name" && list.path === "") looped.add(list.name);
    });
  }
  return looped;
}

function seenIn(flow: Flow, part: Part): Map<string, Set<string>> {
  const scope = part.kind === "def" ? part.id : "main";
  let seen = flow.seen.get(scope);
  if (seen) return seen;
  flow.seen.set(scope, (seen = new Map()));
  for (const one of sharing(flow, part)) {
    walk(one, (step) => {
      for (const { name, path } of factsOf(flow.script, step).seen) {
        const [, item, own] = /^(\[[^\]]*\])?(\.\w+)?/.exec(path)!;
        if (!own) continue;
        const key = item ? `${name}[]` : name;
        const parts = seen.get(key);
        if (parts) parts.add(own);
        else seen.set(key, new Set([own]));
      }
    });
  }
  return seen;
}

const keysOf = (expr: Expr | undefined): string[] => (expr?.type === "object" ? expr.entries.filter(({ key }) => /^\w+$/.test(key)).map(({ key }) => `.${key}`) : []);
const itemKeysOf = (expr: Expr | undefined): string[] => (expr?.type === "list" ? keysOf(expr.items.find((item) => item.type === "object")) : []);

/** First what a step wrote into it, then what is read from it. */
function partsOf(flow: Flow, def: Def, deep = 0): string[] {
  const { step, how, name, part } = def;
  const seen = seenIn(flow, part);
  const parts: string[] = [];
  if (step && how === "loop" && step.kind === "for" && step.makes[0].name === name) {
    const list = slotOf(step, "list");
    if (list?.type === "name" && list.path === "") {
      const maker = makerIn(flow, step, list.name)?.step;
      parts.push(...itemKeysOf(maker?.kind === "set" ? slotOf(maker, "value") : undefined), ...(seen.get(`${list.name}[]`) ?? []));
    } else parts.push(...itemKeysOf(list));
  } else if (step?.kind === "set" && step.result?.path === "") parts.push(...keysOf(slotOf(step, "value")));
  else if (step?.kind === "call" && step.result?.name === name && step.result.path === "" && deep <= 8) {
    for (const { expr, by } of returnsOf(flow, step)) parts.push(...(by ? partsOf(flow, by, deep + 1) : keysOf(expr)));
  }
  return [...new Set([...parts, ...(seen.get(name) ?? [])])];
}
