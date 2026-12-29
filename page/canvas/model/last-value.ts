/**
 * Whether anybody still takes what a step gave back, when it got no name.
 *
 * What a step gives back is "the last value", `$`, until the next step gives something back. So a step
 * such as "Sort $list" without a name for its result does nothing at all, unless a step behind it reads
 * `$`, or the end of a function hands it out. In doubt the answer here is yes.
 */
import { isOff } from "./off.ts";
import { listsOf, placeOfStep, walk } from "./read.ts";
import { isRoom } from "./scopes.ts";
import { tokensOf } from "./tokens.ts";
import type { Item, Script, Step } from "./types.ts";

/** A step that only makes a value out of others. Without its result it could just as well not be there. */
const PURE = /^(?:(?:math|string|object|crypto|random)\.|array\.(?!push$)|json\.|time\.(?!sleep$)|env\.(?:get|has)$|file\.(?:read|exists)$|(?:add|subtract|multiply|divide|merge|array|obj|keys|values|entries|range|toNumber|toString|toBoolean|getType|type|isNull|isDefined|get)$)/;
/** In a "Try" these may be there only to see whether they fail. */
const MAY_FAIL = /^(?:json\.(?:parse|stringify)|math\.(?:divide|mod|modulo)|divide|object\.clone|random\.|time\.|file\.read)/;
/** These give something back whatever they get. */
const ALWAYS = /^(?:math\.|string\.(?!charAt$)|add$|subtract$|multiply$|array\.(?:length|contains|indexOf|join|sort|reverse|unique|concat|create|range|flatten|slice)$|json\.stringify$)/;

const reads = new WeakMap<Step, boolean>();

/** Whether a step itself reads `$`: in a value, between backticks, or as `iftrue` does. */
export function readsLast(script: Script, step: Step): boolean {
  let known = reads.get(step);
  if (known === undefined) {
    const { text } = script;
    const heads = step.ways.length === 0 ? [step.text] : [{ from: step.text.from, to: step.ways[0].head.to }, ...step.ways.slice(1).map((way) => way.head)];
    known = step.form === "iftrue" || step.form === "iffalse" || heads.some(({ from, to }) => findsLast(text.slice(from, to)));
    reads.set(step, known);
  }
  return known;
}

function findsLast(text: string): boolean {
  return tokensOf(text).some((token) => {
    const raw = text.slice(token.from, token.to);
    if (token.kind === "name") return /^\$(?!\w)/.test(raw);
    return (token.kind === "lines" || (token.kind === "text" && raw.startsWith("`"))) && /(?<!\\)\$(?![\w(])/.test(raw);
  });
}

/** Whether it surely gives something back, so that nobody behind it reads an older `$`. */
export function givesAnew({ kind, name, form, slots }: Step): boolean {
  if (kind === "call") return ALWAYS.test(name);
  const value = kind === "set" && form !== "default" ? slots.find((slot) => slot.key === "value")?.expr : undefined;
  return value !== undefined && ["number", "text", "flag", "list", "object"].includes(value.type);
}

/** Whether the result of this step is lost: it has no name, and nobody reads it. Only for steps that do nothing else. */
export function isLost(script: Script, step: Step): boolean {
  if (step.kind !== "call" || step.result || step.ways.length > 0 || step.slots.length === 0 || !PURE.test(step.name)) return false;
  let place = placeOfStep(script, step.id);
  let followed = false;

  /** What happens to `$` in these steps: somebody reads it, a new one takes its place, or neither. */
  const goThrough = (items: readonly Item[]): "read" | "new" | "" => {
    for (const item of items) {
      if (item.type !== "step" || isOff(item)) continue;
      followed = true;
      if (readsLast(script, item) || item.kind === "break" || item.kind === "continue" || (item.kind === "return" && item.slots.length === 0)) return "read";
      if (!isRoom(item)) for (const way of item.ways) if (goThrough(way.list.items) === "read") return "read";
      if (item.kind === "return" || givesAnew(item)) return "new";
    }
    return "";
  };

  for (let first = true; place; first = false) {
    const { list, index, up, part } = place;
    const then = goThrough(list.items.slice(index + 1));
    if (then !== "") return then === "new";
    if (!up) {
      if (part.kind === "def") return false;
      return followed && (part.kind === "main" || !script.parts.some((one) => { let found = false; walk(one, (other) => void (found ||= readsLast(script, other))); return found; }));
    }
    if (isRoom(up) || up.kind === "ask" || up.result || up.ways.some((way) => way.result)) return false;
    if (up.kind === "try" && first && MAY_FAIL.test(step.name)) return false;
    // `while` asks again, and its next round begins with what this one left. The other loops give `$` their item.
    if (up.kind === "while" && (readsLast(script, up) || goThrough(list.items.slice(0, index)) === "read")) return false;
    if (up.kind === "together") {
      const lane = up.ways.indexOf(listsOf(script).get(list.id)!.way!);
      for (const way of up.ways.slice(lane + 1)) if (goThrough(way.list.items) === "read") return false;
    }
    place = placeOfStep(script, up.id);
  }
  return false;
}
