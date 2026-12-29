/**
 * What a block holds back.
 *
 * Some steps speak to what is around them: "return" ends the workflow, "break" leaves a loop, "forget"
 * takes a name away, "emit" calls the events. In a group they reach only the group. So putting a block
 * around them, or taking one away, would change what the script does although no step looks different.
 * (robinpath-rs/spec/03-executor.md, 5.1, 11.6 and 11.7, and tried in the runner.)
 */
import type { Item, Part, Step, Way } from "./types.ts";

type Held = "return" | "break" | "forget" | "emit";
/** `with`: the steps behind "with", of a repeat or of a call. */
export type Holder = "group" | "try" | "catch" | "together" | "with";

const HELD: Record<Holder, readonly Held[]> = { group: ["return", "forget"], together: ["return", "forget"], try: ["return", "forget", "break"], catch: ["forget"], with: ["return", "emit"] };

/** Where "break" and "continue" have their loop. */
const LOOPS: ReadonlySet<Step["kind"]> = new Set(["for", "count", "while"]);

const is = (step: Step, held: Held): boolean =>
  held === "break" ? step.kind === "break" || step.kind === "continue" : held === "forget" ? step.kind === "call" && step.name === "forget" : step.kind === held;

/** What holds the steps of this way back; `null` for an "If" or a loop, which hold back nothing. */
export function holderOf(step: Step, way: Way): Holder | null {
  if (way.kind === "lane") return way.head.from === way.head.to ? null : "group";
  if (step.kind === "group") return "group";
  if (step.kind === "try") return way.kind === "catch" ? (step.form === "catch" ? null : "catch") : "try";
  return step.kind === "repeat" || step.kind === "call" ? "with" : null;
}

/** Whether such a step in this way is held back already, or, for "break", has its loop there. */
function isHeld(step: Step, way: Way, held: Held): boolean {
  if (held === "break" && LOOPS.has(step.kind)) return true;
  const holder = holderOf(step, way);
  return holder !== null && HELD[holder].includes(held);
}

function find(items: readonly Item[], held: Held): Step | null {
  for (const item of items) {
    if (item.type !== "step") continue;
    if (is(item, held)) return item;
    for (const way of item.ways) {
      const inside = isHeld(item, way, held) ? null : find(way.list.items, held);
      if (inside) return inside;
    }
  }
  return null;
}

const WHOLE = { main: "the workflow", def: "the function", on: "the event" };
const NOTHING = "Nothing was changed.";

/** Why these steps would mean something else in such a block; `null` when they would not. `within`: they stand in a group already. */
export function heldInside(items: readonly Item[], holder: Holder, name: string, part: Part, within = false): string | null {
  for (const held of HELD[holder]) {
    if (within && HELD.group.includes(held)) continue;
    const step = find(items, held);
    if (!step) continue;
    if (held === "return") return `One of these steps ends ${WHOLE[part.kind]} with "return". Inside "${name}" it would only end that. ${NOTHING}`;
    if (held === "break") return `One of these steps leaves the loop with "${step.name}". Inside "${name}" that would count as a failure. ${NOTHING}`;
    if (held === "forget") return `What is forgotten inside "${name}" comes back behind it, and one of these steps forgets a value. ${NOTHING}`;
    return `An event that is sent inside "${name}" reaches nobody, and one of these steps sends one. ${NOTHING}`;
  }
  // A "break" passes through "with", but it leaves the loop around it, or stops the script when there is none.
  const leaves = holder === "with" ? find(items, "break") : null;
  return leaves && `"${name}" can not be left early, and one of these steps would do that with "${leaves.name}". ${NOTHING}`;
}

/** Why the steps of this way would mean something else without their block; `null` when they would not. */
export function heldOutside(step: Step, way: Way, name: string, part: Part): string | null {
  const holder = holderOf(step, way);
  const leaves = LOOPS.has(step.kind) ? find(way.list.items, "break") : null;
  if (leaves) return `The "${leaves.name}" inside belongs to "${name}" now. Without it, it would count for the loop around it, or stop the workflow when there is none. ${NOTHING}`;
  for (const held of holder ? HELD[holder] : []) {
    if (!find(way.list.items, held)) continue;
    if (held === "return") return `A "return" inside ends only "${name}" now. Without it, it would end ${WHOLE[part.kind]}. ${NOTHING}`;
    if (held === "break") return `A "break" inside counts as a failure now. Without "${name}" it would leave the loop. ${NOTHING}`;
    if (held === "forget") return `A value that is forgotten inside comes back behind "${name}" now. Without it, it would stay forgotten. ${NOTHING}`;
    return `An event that is sent inside "${name}" reaches nobody now. Without it, it would be heard. ${NOTHING}`;
  }
  return null;
}
