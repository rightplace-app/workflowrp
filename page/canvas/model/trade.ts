/**
 * What steps would have to get, and to give back, if they stood in a function of their own.
 *
 * A function sees no name from outside and leaves none behind (robinpath-rs/spec/03-executor.md, 10.2).
 * So every name that the steps may find made by somebody else has to be handed to them, and a name that is
 * read behind them has to come back. Only one can come back. In doubt a name counts as needed: one too many
 * can be seen and taken away, one too few would change what the workflow does.
 */
import { heldInside } from "./edit-held.ts";
import { givesAnew, readsLast } from "./last-value.ts";
import { makersOf, makesOf, missing, namesAt, readsOf, usersOf } from "./names.ts";
import { placeOfStep, readScript, stepsOf, walk } from "./read.ts";
import { isRoom } from "./scopes.ts";
import type { Item, List, Script, Step } from "./types.ts";

export interface Trade {
  /** The names it gets, in the order they are read. */
  gets: string[];
  /** The name whose value it gives back. */
  gives: string | null;
}

const NOTHING = "Nothing was changed.";
/** What is sent along with an event or behind "with" is counted, so in a function it would be something else. */
const SENT = /^\$(?:\d+|args)$/;

const listFrom = (items: readonly Item[]): List => ({ id: "", items: [...items], inside: { from: 0, to: 0 }, indent: "" });
const isLoop = (step: Step): boolean => step.kind === "for" || step.kind === "count" || step.kind === "while" || isRoom(step);
const listed = (names: readonly string[]): string => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** `items` follow each other in one list. `name` is that of the function. */
export function tradeOf(script: Script, items: readonly Item[], name: string): Trade | { why: string } {
  const roots = items.filter((item): item is Step => item.type === "step");
  const inside: Step[] = [];
  walk(listFrom(items), (step) => void inside.push(step));
  const { part, up } = placeOfStep(script, roots[0].id)!;
  const why = whyNot(script, items, inside, name) ?? heldInside(items, "with", name, part) ?? heldInside(items, "group", name, part);
  if (why) return { why };

  const ids = new Set(inside.map((step) => step.id));
  let inLoop = false;
  for (let around = up; around; around = placeOfStep(script, around.id)?.up ?? null) inLoop ||= isLoop(around);
  /** The parts that share their names with this one. */
  const shared = part.kind === "def" ? [] : script.parts.filter((one) => one.kind !== "def");
  const elsewhere = (does: (step: Step) => boolean): boolean => {
    let found = false;
    for (const one of shared) walk(one, (step) => void (found ||= !ids.has(step.id) && does(step)));
    return found;
  };

  // The same steps alone in a function that gets nothing: what is sure to be there now, they make themselves.
  const { eol, text } = script;
  const alone = readScript(`def f${eol}${text.slice(items[0].lines.from, items[items.length - 1].lines.to)}${eol}enddef${eol}`);
  const room = alone.parts[1];
  const same: Step[] = [];
  walk(room, (step) => void same.push(step));
  const isOwn = (name: string, at: Parameters<typeof namesAt>[1]): boolean => namesAt(alone, at).some((one) => one.name === name && one.sure);

  const made = new Set(inside.flatMap(makesOf));
  const gets = new Set<string>();
  const back = new Set<string>();
  inside.forEach((step, index) => {
    const makers = new Map(makersOf(script, step.id).map((one) => [one.name, one.by]));
    const lacks = missing(script).get(step.id) ?? [];
    for (const name of readsOf(script, step)) {
      const by = makers.get(name);
      // Nobody makes it here. It is handed on all the same when one can see that it is meant, so that one is told at the call.
      if (!by) {
        if (lacks.includes(name) || elsewhere((other) => makesOf(other).includes(name))) gets.add(name);
        continue;
      }
      if (by.some((one) => !ids.has(one.id))) gets.add(name);
      // A running total, or a name that is not made in every round: what the round before left would be gone.
      else if (inLoop && !isOwn(name, same[index].id)) {
        gets.add(name);
        back.add(name);
      }
    }
    for (const user of usersOf(script, step.id)) if (!ids.has(user.id)) back.add(user.name);
  });
  // An event may come again, and other events may come behind it. All of them know what these steps leave.
  if (part.kind === "on") {
    for (const name of made) {
      if (gets.has(name) || elsewhere((other) => readsOf(script, other).includes(name) && !namesAt(script, other.id).some((one) => one.name === name && one.sure))) back.add(name);
    }
  }

  if (back.size > 1) return { why: `${listed([...back])} are read behind these steps, and a function gives back only one value. ${NOTHING}` };
  const [gives = null] = back;
  if (gives === null) return { gets: [...gets], gives };
  if (!isOwn(gives, { list: room.list.id, at: room.list.items.length })) {
    // Made in some cases only: in the others the value from before has to come back.
    if (inLoop || namesAt(script, roots[0].id).some((one) => one.name === gives)) gets.add(gives);
  }
  const last = roots[roots.length - 1];
  if (!(last.ways.length === 0 && last.result?.name === gives && last.result.path === "") && takesLast(script, last)) {
    return { why: `A step behind these reads the last value ("$"), and a function would give back ${gives} instead. Give that value a name first. ${NOTHING}` };
  }
  return { gets: [...gets], gives };
}

/** What can not go into a function at all. */
function whyNot(script: Script, items: readonly Item[], inside: readonly Step[], name: string): string | null {
  const [from, to] = [items[0].lines.from, items[items.length - 1].lines.to];
  if (script.parts.some((part) => part.kind !== "main" && from <= part.lines.from && part.lines.from < to)) return `A function or an event stands between these steps, and it can only stand in the main list. ${NOTHING}`;
  if (inside.some((step) => step.kind === "code")) return `One of these steps is not understood here, so nobody can say which names it needs. ${NOTHING}`;
  if (inside.some((step) => step.kind === "import")) return `One of these steps takes in another file, and that has to stay at the top of the script. ${NOTHING}`;
  if (runsIn(script.text.slice(from, to)).some((run) => stepsMake(run))) return `One of these steps makes a name inside of "$( )", so nobody can say who reads it. ${NOTHING}`;
  // Behind "with" they are sent by the step that stands there.
  const given = new Set<string>();
  for (const step of inside) if (isRoom(step)) for (const way of step.ways) walk(way.list, ({ id }) => void given.add(id));
  const sent = inside.filter((step) => !given.has(step.id)).flatMap((step) => readsOf(script, step)).find((one) => SENT.test(one));
  if (sent) return `One of these steps reads ${sent}, which is sent along. Inside "${name}" that would be something else. Give it a name first. ${NOTHING}`;
  if (readsBefore(script, items)) return `One of these steps reads the last value ("$") of a step before them, and a function does not know it. Give that value a name first. ${NOTHING}`;
  return null;
}

/** The small scripts `$( … )` in a text. */
function runsIn(text: string): string[] {
  const runs: string[] = [];
  for (let at = text.indexOf("$("); at >= 0; at = text.indexOf("$(", at + 2)) {
    let end = at + 2;
    for (let open = 1; end < text.length && open > 0; end++) open += text[end] === "(" ? 1 : text[end] === ")" ? -1 : 0;
    runs.push(text.slice(at + 2, end - 1));
  }
  return runs;
}

function stepsMake(run: string): boolean {
  let makes = false;
  walk(readScript(run).parts[0], (step) => void (makes ||= step.kind === "code" || makesOf(step).length > 0));
  return makes;
}

/** These leave the last value as it was. */
const SILENT = new Set(["log", "print", "wait", "clear", "forget", "empty", "time.sleep"]);

/** Whether one of these steps could find a last value from before them. `given`: there is one that they made themselves. */
function readsBefore(script: Script, items: readonly Item[], given = false): boolean {
  for (const item of items) {
    if (item.type !== "step") continue;
    if (!given && readsLast(script, item)) return true;
    // The rounds of a loop have a last value of their own: the item, or the number.
    const rounds = item.kind === "for" || item.kind === "count" || isRoom(item);
    if (item.ways.some((way) => readsBefore(script, way.list.items, given || rounds))) return true;
    given ||= item.ways.length === 0 && !(item.kind === "call" && SILENT.has(item.name)) && item.kind !== "break" && item.kind !== "continue";
  }
  return false;
}

/** Whether somebody behind this step reads the last value it leaves. */
function takesLast(script: Script, last: Step): boolean {
  for (let place = placeOfStep(script, last.id); place; place = place.up && placeOfStep(script, place.up.id)) {
    const { list, index, up, part } = place;
    for (const step of stepsOf(listFrom(list.items.slice(index + 1)))) {
      if (readsLast(script, step) || step.ways.some((way) => readsBefore(script, way.list.items))) return true;
      if (step.kind === "return") return step.slots.length === 0;
      if (givesAnew(step)) return false;
    }
    if (up?.kind === "while" && (readsLast(script, up) || readsBefore(script, list.items.slice(0, index)))) return true;
    if (!up) return part.kind === "def";
  }
  return false;
}
