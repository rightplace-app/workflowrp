/**
 * Where a name, `$total`, stands in a script, and where a function is called or an event is sent.
 *
 * Which steps speak of the same `$total`: main and all events share their names. A function has its own:
 * what it gets and what it sets. Any other name in a function is the one of main. So a name that a
 * function makes is changed in that function only, and every other name everywhere it can be read.
 *
 * In a text, a name counts only where the language fills it in: between backticks, and in what is said
 * to the model. In "…" and '…' the letters `$total` are just letters.
 */
import { argsOf } from "./edit-args.ts";
import { finish, refuse, unchanged } from "./edit-base.ts";
import { asName, BAD_NAME } from "./edit-text.ts";
import { childrenOf } from "./edit-condition.ts";
import { thingsOf } from "./identity.ts";
import type { Thing } from "./identity.ts";
import { placeOfStep, readScript, textOf, walk } from "./read.ts";
import { thoughtOf } from "./scopes.ts";
import { KEYWORDS, tokensOf } from "./tokens.ts";
import type { Token } from "./tokens.ts";
import type { Edit, Expr, NameRef, Part, Script, Span, Splice, Step } from "./types.ts";

export const NO_PART = "This function or event is not in the script any more. Nothing was changed.";

export interface Use {
  /** The step, or the function when the name stands in its first line. */
  id: string;
  type: "step" | "part";
  /** How often it stands there. */
  count: number;
}

/** One place, and the step or the part whose words it is in. */
export interface Spot { name: string; span: Span; thing: Thing }

const stepOf = (thing: Thing): Step | null => (thing.type === "step" ? (thing.node as Step) : null);

/** The function or event a step stands in; "main" for the others. */
function partIdOf(thing: Thing): string {
  let one: Thing | null = thing;
  while (one && one.type !== "part") one = one.up;
  return one ? one.id : "main";
}

/** By step, in the order of the script. */
export function counted(spots: readonly Spot[]): Use[] {
  const uses = new Map<string, Use>();
  for (const { thing } of spots) {
    const use = uses.get(thing.id);
    if (use) use.count++;
    else uses.set(thing.id, { id: thing.id, type: thing.type === "part" ? "part" : "step", count: 1 });
  }
  return [...uses.values()];
}

/** The steps and parts whose words these replacements change, and the blocks around them. */
export const touchedBy = (script: Script, splices: readonly Splice[]): string[] =>
  thingsOf(script).filter(({ lines }) => splices.some(({ span }) => lines.from <= span.from && span.to <= lines.to)).map((thing) => thing.id);

/* ------------------------------------------------------------------- names */

/** `f($n=5)` and `f n=5`: the name of what the function gets. */
interface Key { call: string; name: string; /** Where the letters begin, behind the sign. */ from: number; signed: boolean }

/** All of them, also those in the small scripts `$( … )`: in a value, and in a text between backticks. */
function keysOf(script: Script, offset = 0): Key[] {
  const { text } = script;
  const found: Key[] = [];
  for (const thing of thingsOf(script)) {
    const step = stepOf(thing);
    if (step?.kind !== "call") continue;
    for (const { lead, from } of argsOf(script, step)) {
      const [, sign, name] = /^(\$?)(\w*)/.exec(lead)!;
      if (name) found.push({ call: step.name, name: `$${name}`, from: offset + from + sign.length, signed: sign !== "" });
    }
  }
  const tokens = tokensOf(text);
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const opens = token.kind === "sign" && token.word === "$(" && token.mate > index;
    const runs = opens ? [{ from: token.to, to: tokens[token.mate].from }] : token.kind === "text" && text[token.from] === "`" ? runsIn(text, token) : [];
    for (const run of runs) found.push(...keysOf(readScript(textOf(script, run)), offset + run.from));
    if (opens) index = token.mate;
  }
  return found;
}

const names = new WeakMap<Script, Spot[]>();

/** Every name in the steps and in the first lines of functions, without its path. */
function namesOf(script: Script): Spot[] {
  const known = names.get(script);
  if (known) return known;
  const { text } = script;
  const found: Spot[] = [];
  const things = thingsOf(script);
  // `f($n=5)`: that is the name of what f gets, not a name of this part.
  const keys = new Set(keysOf(script).filter((key) => key.signed).map((key) => key.from - 1));
  const prompts = new Set<number>();
  for (const thing of things) {
    const step = stepOf(thing);
    // Their words are text, and still have values put in: `Read this: $mail`.
    const said = step?.kind === "think" ? ["text"] : step?.kind === "ask" || step?.kind === "approve" ? ["question", "detail"] : [];
    for (const slot of step?.slots ?? []) if (said.includes(slot.key)) prompts.add(slot.span.from);
  }
  const tokens = tokensOf(text);
  const stack: Thing[] = [];
  let next = 0;
  let marks = false;
  tokens.forEach((token, index) => {
    if (token.kind === "line") marks = false;
    if (token.kind === "mark") marks = true;
    if (token.kind !== "name" && token.kind !== "text" && token.kind !== "lines") return;
    while (next < things.length && things[next].lines.from <= token.from) stack.push(things[next++]);
    while (stack.length > 0 && stack[stack.length - 1].lines.to <= token.from) stack.pop();
    const thing = stack[stack.length - 1] as Thing | undefined;
    if (!thing) return;
    const add = (name: string, from: number) => found.push({ name, span: { from, to: from + name.length }, thing });
    const plain = (span: Span) => {
      const name = /^\$\w+/.exec(textOf(script, span))?.[0];
      if (name && !keys.has(span.from)) add(name, span.from);
    };
    const filled = (pattern: RegExp, { from, to }: Span) => {
      for (const match of text.slice(from, to).matchAll(pattern)) add(match[0], from + match.index);
    };
    // A small script in the text is code again, and a text in quotes in there is only letters again.
    const template = (span: Span) => {
      let at = span.from;
      for (const run of runsIn(text, span)) {
        filled(FILLED, { from: at, to: run.from });
        for (const { kind, from, to } of tokensOf(textOf(script, run))) {
          const part = { from: run.from + from, to: run.from + to };
          if (kind === "name") plain(part);
          else if (kind === "text" && text[part.from] === "`") template(part);
        }
        at = run.to;
      }
      filled(FILLED, { from: at, to: span.to });
    };
    if (token.kind === "name") return plain(token);
    const said = token.kind === "lines" ? tokens[index + 1]?.word === "endthink" : prompts.has(token.from);
    if (marks) return;
    if (said) filled(text[token.from] === "`" ? FILLED : /\$[A-Za-z_]\w*/g, token);
    else if (text[token.from] === "`") template(token);
  });
  names.set(script, found);
  return found;
}

/** `\$total` stays as it is written in a text between backticks. */
const FILLED = /(?<!\\)\$[A-Za-z_]\w*/g;

/** The names a part makes itself. `$order.total = 5` changes an `$order` that was there before. */
function madeBy(part: Part): Set<string> {
  const made = new Set(part.params.map((param) => param.name));
  const add = (ref: NameRef | null) => {
    if (ref && ref.path === "") made.add(ref.name);
  };
  walk(part, (step) => {
    add(step.result);
    add(thoughtOf(step));
    step.makes.forEach(add);
    for (const way of step.ways) {
      add(way.result);
      way.makes.forEach(add);
    }
  });
  return made;
}

/** The parts in which this name is the same one. */
function scopeOf(script: Script, part: Part, name: string): Set<string> {
  if (part.kind === "def" && madeBy(part).has(name)) return new Set([part.id]);
  return new Set(script.parts.filter((one) => one.kind !== "def" || !madeBy(one).has(name)).map((one) => one.id));
}

/** The steps that speak of the name as this part knows it, also those in other parts. */
export function uses(script: Script, partId: string, name: string): Use[] {
  const part = script.parts.find((one) => one.id === partId);
  const wanted = asName(name);
  if (!part || !wanted) return [];
  const scope = scopeOf(script, part, wanted);
  return counted(namesOf(script).filter((spot) => spot.name === wanted && scope.has(partIdOf(spot.thing))));
}

/** Where a step makes a name. */
export interface Source {
  step: Step;
  /** The ways whose steps get it from here. */
  ways: readonly number[];
  /** Whether it is there behind the step, too. What stands behind "with" is not. */
  stays: boolean;
}

/**
 * The steps that read a name which this step makes. Two steps can make the same name; what is read
 * behind the second comes from there. Where that is not certain (one of them stands in an "If", or both
 * are in a loop) the step counts, so that nobody is left out.
 */
export function readersOf(script: Script, source: Source, name: string): string[] {
  const home = placeOfStep(script, source.step.id)?.part;
  if (!home) return [];
  const scope = scopeOf(script, home, name);
  const made = madeAt(script);
  const ids = new Set<string>();
  for (const { name: other, span, thing } of namesOf(script)) {
    if (other === name && thing.type === "step" && !made.has(span.from) && !ids.has(thing.id) && scope.has(partIdOf(thing)) && isFrom(script, source, home, thing.id, name)) ids.add(thing.id);
  }
  return [...ids];
}

const targetsOf = (step: Step): NameRef[] => [step.result, ...step.makes, ...step.ways.flatMap((way) => [way.result, ...way.makes])].filter((ref) => ref !== null);

/** Where steps make a name, and do not read it. `$order.total = 5` reads its `$order`. */
function madeAt(script: Script): Set<number> {
  const made = new Set<number>();
  for (const part of script.parts) walk(part, (step) => void targetsOf(step).forEach((ref) => ref.path === "" && made.add(ref.span.from)));
  return made;
}

const LOOPS = new Set(["for", "count", "while", "repeat", "call"]);

/** Whether what this step reads can come from there: goes back through the steps that ran before it. */
function isFrom(script: Script, { step, ways, stays }: Source, home: Part, reader: string, name: string): boolean {
  const makes = (refs: readonly (NameRef | null)[]) => refs.some((ref) => ref !== null && ref.name === name && ref.path === "");
  for (let place = placeOfStep(script, reader); place; place = place.up && placeOfStep(script, place.up.id)) {
    const { list, index, up, part } = place;
    for (const item of list.items.slice(0, index).reverse()) {
      if (item.type !== "step") continue;
      if (item.id === step.id) return stays;
      let within = false;
      for (const way of item.ways) walk(way.list, ({ id }) => void (within ||= id === step.id));
      if (within) return stays;
      if (makes([item.result])) return false;
    }
    if (!up) return part !== home;
    const way = up.ways.findIndex((one) => one.list.id === list.id);
    if (up.id === step.id) return ways.includes(way);
    if (LOOPS.has(up.kind)) {
      let within = false;
      walk(up.ways[way].list, ({ id }) => void (within ||= id === step.id));
      if (within) return stays;
    }
    if (makes([...up.makes, ...up.ways[way].makes])) return false;
  }
  return false;
}

type Placed = Spot & { part: string };
const placedIn = (script: Script): Placed[] => namesOf(script).map((spot) => ({ ...spot, part: partIdOf(spot.thing) }));

/** The part in which another name is in the way of a new one for this name: two values would become one. `null` when none is. */
export function inTheWay(script: Script, partId: string, from: string, to: string): Part | null {
  const part = script.parts.find((one) => one.id === partId);
  if (!part) return null;
  const spots = placedIn(script);
  const scope = scopeOf(script, part, from);
  const own = part.kind === "def" && madeBy(part).has(from);
  return script.parts.find((one) => {
    if (own && one !== part) return false;
    if (!spots.some((spot) => spot.name === to && spot.part === one.id)) return false;
    // A function with a name of its own like that is not in the way, as long as it does not read this one, too.
    return !(one.kind === "def" && !own && madeBy(one).has(to) && !(scope.has(one.id) && spots.some((spot) => spot.name === from && spot.part === one.id)));
  }) ?? null;
}

/** Said below the canvas, which has room for 48 letters. */
const renamed = (old: string, next: string, steps = 1): string => `Renamed ${old} to ${next}${steps < 2 ? "" : ` in ${steps} steps`}`;

/** Gives a name another one, in every step that speaks of it. */
export function renameName(script: Script, partId: string, from: string, to: string): Edit {
  const part = script.parts.find((one) => one.id === partId);
  if (!part) return refuse(NO_PART);
  const [old, next] = [asName(from), asName(to)];
  if (!old || !next) return refuse(BAD_NAME);
  if (old === next) return unchanged(script, renamed(old, next));

  const scope = scopeOf(script, part, old);
  const found = placedIn(script).filter((spot) => spot.name === old && scope.has(spot.part));
  if (found.length === 0) return refuse(`${old} is not used here.`);
  const inside = script.parts.filter((one) => scope.has(one.id));
  // What is not understood may make the name, so it gets the benefit of the doubt.
  if (!inside.some((one) => madeBy(one).has(old)) && !found.some(({ thing }) => stepOf(thing)?.kind === "code")) {
    return refuse(`No step makes ${old}. It comes from outside the script, so its name can not be changed here.`);
  }
  const own = part.kind === "def" && madeBy(part).has(old);
  if (inTheWay(script, partId, old, next)) return refuse(`The name ${next} is used already. Two values would become one. Nothing was changed.`);

  const splices: Splice[] = found.map(({ span }) => ({ span, text: next }));
  // `f($n=5)` and `f n=5` say the name of what the function gets.
  if (own && part.params.some((param) => param.name === old)) {
    for (const { call, name, from: at } of keysOf(script)) if (call === part.name && name === old) splices.push({ span: { from: at, to: at + name.length - 1 }, text: next.slice(1) });
  }
  const count = (now: Script, name: string) => namesOf(now).filter((spot) => spot.name === name).length;
  const proof = (after: Script) => count(after, next) === count(script, next) + found.length && count(after, old) === count(script, old) - found.length;
  const steps = new Set(found.flatMap(({ thing }) => (thing.type === "step" ? [thing.id] : [])));
  return finish(script, { label: renamed(old, next, steps.size), splices, changed: touchedBy(script, splices), proof });
}

/**
 * Gives a name another one only where these steps read it. It is for the steps behind one that gives its
 * result another name now: what other steps made under the old name keeps it.
 */
export function renameReads(script: Script, ids: readonly string[], from: string, to: string): Edit {
  const [old, next] = [asName(from), asName(to)];
  if (!old || !next) return refuse(BAD_NAME);
  const label = renamed(old, next, ids.length);
  const made = madeAt(script);
  const found = namesOf(script).filter((spot) => spot.name === old && ids.includes(spot.thing.id) && !made.has(spot.span.from));
  if (found.length === 0) return refuse(`${old} is not used there any more.`);
  const splices = found.map(({ span }) => ({ span, text: next }));
  const count = (now: Script, name: string) => namesOf(now).filter((spot) => spot.name === name).length;
  const proof = (after: Script) => count(after, next) === count(script, next) + found.length && count(after, old) === count(script, old) - found.length;
  return finish(script, { label, splices, changed: touchedBy(script, splices), proof });
}

/* ------------------------------------------------------------------- calls */

/** Where functions are called and where events are sent. `modules`: the `g` of every call such as `g.run`. */
export function callsOf(script: Script): { calls: Spot[]; events: Spot[]; modules: Spot[] } {
  const calls: Spot[] = [];
  const events: Spot[] = [];
  const modules: Spot[] = [];
  for (const thing of thingsOf(script)) {
    const step = stepOf(thing);
    if (!step) continue;
    const ofModule = (name: string, from: number) => modules.push({ name, span: { from, to: from + name.length }, thing });
    const call = (name: string, from: number) => {
      calls.push({ name, span: { from, to: from + name.length }, thing });
      if (name.includes(".")) ofModule(name.slice(0, name.indexOf(".")), from);
    };
    const code = (span: Span) => {
      const text = textOf(script, span);
      const tokens = tokensOf(text);
      tokens.forEach((token, index) => {
        const before = tokens[index - 1] as Token | undefined;
        const after = tokens[index + 1] as Token | undefined;
        const from = span.from + token.from;
        const sends = before?.word === "emit" || before?.word === "trigger";
        if (token.kind === "text") {
          if (sends) events.push({ name: text.slice(token.from + 1, token.to - 1), span: { from, to: span.from + token.to }, thing });
          else if (text[token.from] === "`") template({ from, to: span.from + token.to });
        }
        if (token.kind !== "word" || KEYWORDS.has(token.word) || sends || ["on", "def", "define", "as"].includes(before?.word ?? "")) return;
        if (after?.word === "." && after.from === token.to && !(before?.to === token.from && (before.word === "." || before.kind === "name"))) ofModule(text.slice(token.from, token.to), from);
        if ((before?.word === "." && before.to === token.from) || (after?.word === "." && after.from === token.to) || after?.word === "=" || after?.word === ":") return;
        call(text.slice(token.from, token.to), from);
      });
    };
    const template = (span: Span) => runsIn(script.text, span).forEach(code);
    const look = (expr: Expr) => {
      if (expr.type === "call") call(expr.name, expr.span.from);
      else if (expr.type === "run" || expr.type === "code") code(expr.span);
      else if (expr.type === "text" && expr.quote === "`") template(expr.span);
      childrenOf(expr).forEach(look);
    };
    if (step.kind === "call") call(step.name, step.word.from);
    if (step.kind === "code") code(step.text);
    for (const { key, span, expr } of [...step.slots, ...step.ways.flatMap((way) => way.cond ?? [])]) {
      if (key === "event") events.push({ name: expr.type === "text" ? expr.value : textOf(script, span), span, thing });
      else if (key !== "alias" && step.kind !== "think" && !(step.kind === "ask" && key === "as")) look(expr);
    }
  }
  return { calls, events, modules };
}

/** The small scripts `$( … )` in a text between backticks. */
function runsIn(text: string, { from, to }: Span): Span[] {
  const runs: Span[] = [];
  for (let at = from + 1; at < to - 1; at++) {
    if (text[at] === "\\") at++;
    else if (text[at] === "$" && text[at + 1] === "(") {
      let end = at + 2;
      for (let open = 1; end < to - 1 && open > 0; end++) open += text[end] === "(" ? 1 : text[end] === ")" ? -1 : 0;
      runs.push({ from: at + 2, to: end - 1 });
      at = end - 1;
    }
  }
  return runs;
}
