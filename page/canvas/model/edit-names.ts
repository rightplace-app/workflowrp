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
import { finish, refuse, unchanged } from "./edit-base.ts";
import { asName, BAD_NAME } from "./edit-text.ts";
import { argsOf } from "./edit-values.ts";
import { childrenOf } from "./edit-condition.ts";
import { thingsOf } from "./identity.ts";
import type { Thing } from "./identity.ts";
import { textOf, walk } from "./read.ts";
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

const names = new WeakMap<Script, Spot[]>();

/** Every name in the steps and in the first lines of functions, without its path. */
function namesOf(script: Script): Spot[] {
  const known = names.get(script);
  if (known) return known;
  const { text } = script;
  const found: Spot[] = [];
  const things = thingsOf(script);
  const keys = new Set<number>();
  const prompts = new Set<number>();
  for (const thing of things) {
    const step = stepOf(thing);
    if (step?.kind === "call") for (const arg of argsOf(script, step)) if (arg.lead.startsWith("$")) keys.add(arg.from);
    if (step?.kind === "think") for (const slot of step.slots) if (slot.key === "text") prompts.add(slot.span.from);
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
    if (token.kind === "name") {
      const name = /^\$\w+/.exec(text.slice(token.from, token.to))?.[0];
      // `f($n=5)`: that is the name of what f gets, not a name of this part.
      if (name && !keys.has(token.from)) add(name, token.from);
      return;
    }
    const said = token.kind === "lines" ? tokens[index + 1]?.word === "endthink" : prompts.has(token.from);
    if (marks || (!said && text[token.from] !== "`")) return;
    // `\$total` stays as it is written in a text between backticks.
    const pattern = said ? /\$[A-Za-z_]\w*/g : /(?<!\\)\$[A-Za-z_]\w*/g;
    for (const match of text.slice(token.from, token.to).matchAll(pattern)) add(match[0], token.from + match.index!);
  });
  names.set(script, found);
  return found;
}

/** The names a part makes itself. `$order.total = 5` changes an `$order` that was there before. */
function madeBy(part: Part): Set<string> {
  const made = new Set(part.params.map((param) => param.name));
  const add = (ref: NameRef | null) => {
    if (ref && ref.path === "") made.add(ref.name);
  };
  walk(part, (step) => {
    add(step.result);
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

/** Gives a name another one, in every step that speaks of it. */
export function renameName(script: Script, partId: string, from: string, to: string): Edit {
  const part = script.parts.find((one) => one.id === partId);
  if (!part) return refuse(NO_PART);
  const [old, next] = [asName(from), asName(to)];
  if (!old || !next) return refuse(BAD_NAME);
  const label = `${old} renamed to ${next}`;
  if (old === next) return unchanged(script, label);

  const scope = scopeOf(script, part, old);
  const spots = namesOf(script).map((spot) => ({ ...spot, part: partIdOf(spot.thing) }));
  const found = spots.filter((spot) => spot.name === old && scope.has(spot.part));
  if (found.length === 0) return refuse(`${old} is not used here.`);
  const inside = script.parts.filter((one) => scope.has(one.id));
  // What is not understood may make the name, so it gets the benefit of the doubt.
  if (!inside.some((one) => madeBy(one).has(old)) && !found.some(({ thing }) => stepOf(thing)?.kind === "code")) {
    return refuse(`No step makes ${old}. It comes from outside the script, so its name can not be changed here.`);
  }
  const own = part.kind === "def" && madeBy(part).has(old);
  const clash = script.parts.some((one) => {
    if (own && one !== part) return false;
    if (!spots.some((spot) => spot.name === next && spot.part === one.id)) return false;
    // A function with a name of its own like that is not in the way, as long as it does not read this one, too.
    return !(one.kind === "def" && !own && madeBy(one).has(next) && !(scope.has(one.id) && found.some((spot) => spot.part === one.id)));
  });
  if (clash) return refuse(`The name ${next} is used already. Two values would become one. Nothing was changed.`);

  const splices: Splice[] = found.map(({ span }) => ({ span, text: next }));
  // `f($n=5)` and `f n=5` say the name of what the function gets.
  if (own && part.params.some((param) => param.name === old)) {
    for (const { node, type } of thingsOf(script)) {
      if (type !== "step" || (node as Step).kind !== "call" || (node as Step).name !== part.name) continue;
      for (const { lead, from: start } of argsOf(script, node as Step)) {
        const [, sign, word] = /^(\$?)(\w*)/.exec(lead)!;
        if (`$${word}` === old) splices.push({ span: { from: start + sign.length, to: start + sign.length + word.length }, text: next.slice(1) });
      }
    }
  }
  const count = (now: Script, name: string) => namesOf(now).filter((spot) => spot.name === name).length;
  const proof = (after: Script) => count(after, next) === count(script, next) + found.length && count(after, old) === count(script, old) - found.length;
  return finish(script, { label, splices, changed: touchedBy(script, splices), proof });
}

/* ------------------------------------------------------------------- calls */

/** Where functions are called and where events are sent. */
export function callsOf(script: Script): { calls: Spot[]; events: Spot[] } {
  const calls: Spot[] = [];
  const events: Spot[] = [];
  for (const thing of thingsOf(script)) {
    const step = stepOf(thing);
    if (!step) continue;
    const call = (name: string, from: number) => calls.push({ name, span: { from, to: from + name.length }, thing });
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
      else if (key !== "alias" && step.kind !== "think") look(expr);
    }
  }
  return { calls, events };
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
