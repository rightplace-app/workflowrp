/**
 * Which function a call reaches, and which events hear what a step sends.
 *
 * It follows the language (robinpath-rs/spec/03-executor.md, 5.1, 10 and 12):
 * - A function, `do $a` and the steps behind "with" run in a room of their own. They know the functions
 *   made before, but what they make themselves is gone afterwards.
 * - An event is heard only in the room it is sent in.
 * - A function or an event is there from the line where it stands, not before.
 */
import { listsOf, placeOfStep } from "./read.ts";
import type { NameRef, Part, Script, Step, Way } from "./types.ts";

/** `do $a`: the steps inside know only `$a`. */
export const isShut = (step: Step, way: Way): boolean => way.makes.length > 0 && (way.kind === "lane" || ((step.kind === "group" || step.kind === "try") && way.kind !== "catch"));

/** The steps behind "with" run in a room of their own, those of "Repeat" too. */
export const isRoom = (step: Step): boolean => step.kind === "call" || step.kind === "repeat";

export interface Reach {
  part: Part;
  /** `now`: it is there. `later`: it stands further down. `away`: it stands in another room, so it is never there. */
  how: "now" | "later" | "away";
}

interface Room { id: string; up: Room | null; /** When its steps run, as a place in the room around it. */ at: number }
interface Made { part: Part; room: string; at: number; /** It stands in an "If" or a loop, so nobody can say when it is there. */ loose: boolean }
interface Plan { rooms: Map<string, Room>; made: Made[] }

const plans = new WeakMap<Script, Plan>();
/** An event can be sent at any time, and a function called. */
const ANY = Infinity;

function planOf(script: Script): Plan {
  const known = plans.get(script);
  if (known) return known;
  const plan: Plan = { rooms: new Map(), made: [] };
  plans.set(script, plan);
  const lists = listsOf(script);
  const stands = new Map<string, { list: string; at: number }>();
  for (const [id, { list }] of lists) for (const item of list.items) if (item.type === "definition") stands.set(item.part, { list: id, at: item.lines.from });

  const roomOf = (listId: string): Room => {
    const old = plan.rooms.get(listId);
    if (old) return old;
    const { up, way, part } = lists.get(listId)!;
    let room: Room;
    if (up && way) {
      room = roomOf(placeOfStep(script, up.id)!.list.id);
      if (isShut(up, way) || isRoom(up)) room = { id: way.id, up: room, at: part.kind === "on" ? ANY : up.text.from };
    } else {
      const place = stands.get(part.id);
      const around = part.kind === "main" || !place ? null : roomOf(place.list);
      room = part.kind === "on" && around ? around : { id: part.id, up: around, at: ANY };
    }
    plan.rooms.set(listId, room);
    return room;
  };
  for (const listId of lists.keys()) roomOf(listId);
  for (const part of script.parts) {
    const place = stands.get(part.id);
    if (place) plan.made.push({ part, room: roomOf(place.list).id, at: place.at, loose: lists.get(place.list)!.up !== null });
  }
  return plan;
}

/** The functions or events of this name that can be there, seen from this step; the last one counts. */
function reach(script: Script, stepId: string, kind: "def" | "on", name: string, at: number): Reach | null {
  const { rooms, made } = planOf(script);
  const place = placeOfStep(script, stepId);
  const all = made.filter(({ part }) => part.kind === kind && part.name === name);
  if (!place || all.length === 0) return null;
  let later: Part | null = null;
  let time = place.part.kind === "on" ? ANY : at;
  for (let room: Room | null = rooms.get(place.list.id)!; room; time = room.at, room = room.up) {
    const here = all.filter((one) => one.room === room!.id);
    const now = here.findLast((one) => one.at < time || one.loose);
    if (now) return { part: now.part, how: "now" };
    later ??= here[0]?.part ?? null;
    if (kind === "on") break;
  }
  return later ? { part: later, how: "later" } : { part: all[all.length - 1].part, how: "away" };
}

/** The function that is called with this name at this place of a step; null when the script has none of that name. */
export const calledBy = (script: Script, stepId: string, name: string, at: number): Reach | null => reach(script, stepId, "def", name, at);

/** Whether an event of the script hears what this step sends; null when the script has none of that name. */
export const heardBy = (script: Script, stepId: string, name: string, at: number): Reach | null => reach(script, stepId, "on", name, at);

/** Whether each of these two functions stands in the same room, so that the later one takes the place of the other. */
export function replacedBy(script: Script, part: Part): Part | null {
  const { made } = planOf(script);
  const own = made.find((one) => one.part === part);
  if (!own || part.kind !== "def") return null;
  return made.findLast((one) => one.part.kind === "def" && one.part.name === part.name && one.room === own.room && one.at > own.at)?.part ?? null;
}

/** `think observe $why`: the name for how the model came to its answer. The step gives a value to it, as to its result. */
export function thoughtOf(step: Step): NameRef | null {
  const slot = step.kind === "think" ? step.slots.find((one) => one.key === "observe") : undefined;
  return slot?.expr.type === "name" ? slot.expr : null;
}
