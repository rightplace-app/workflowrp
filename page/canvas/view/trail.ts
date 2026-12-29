/**
 * The way through the parts of a workflow: from a step to the function it calls and back, and from a name
 * to the step that makes it and to all that use it.
 */
import { callersOf, makersOf, makesOf, readsOf } from "../model/names.ts";
import { findStep, placeOfStep, walk } from "../model/read.ts";
import type { Part, Script } from "../model/types.ts";
import type { CanvasEditor } from "../state/editor.ts";

/** What a part is called: in the header, the footer and the picture of all of it. */
export const partLabel = ({ kind, name }: Pick<Part, "kind" | "name">): string => (kind === "on" ? `on ${name}` : name);

/**
 * From a step to the function or event it is about. The first card is chosen there: so the panel stays, and
 * says what the function gets and who calls it. When nothing was chosen, there is no panel, and none comes.
 */
export function goToPart(editor: CanvasEditor, id: string): void {
  const { part, chosen } = editor.get();
  if (part !== id && editor.openPart(id) && chosen.length > 0) editor.choose(id);
}

/* ---------------------------------------------------------- back to where one was */

/** A part one has left, with what was chosen there. */
export interface Left { part: string; chosen: readonly string[] }

export interface Trail {
  /** Back to the part one came from, with the steps chosen that were chosen there. False when there is no way back. */
  back(): boolean;
  stop(): void;
}

/** More than anybody goes back one by one. */
const LONGEST = 50;

/** Remembers each part one leaves, however one leaves it. `tell` hears where `back` leads: `null` when one came from nowhere. */
export function followTrail(editor: CanvasEditor, tell?: (last: Left | null) => void): Trail {
  let last = editor.get();
  let isGoingBack = false;
  const left: Left[] = [];
  /** The part may be gone since. */
  const leadsTo = (): Left | null => {
    const { script, part } = editor.get();
    return left.findLast((one) => one.part !== part && script.parts.some((other) => other.id === one.part)) ?? null;
  };
  const stop = editor.subscribe(() => {
    const now = editor.get();
    if (now.part !== last.part && !isGoingBack) {
      left.push({ part: last.part, chosen: last.chosen });
      if (left.length > LONGEST) left.shift();
    }
    if (now.part !== last.part || now.script !== last.script) tell?.(leadsTo());
    last = now;
  });
  const goTo = (part: string, chosen: readonly string[]): void => {
    isGoingBack = true;
    editor.openPart(part);
    const there = chosen.filter((id) => id === part || findStep(editor.get().script, id));
    if (there.length > 0) editor.choose(there);
    isGoingBack = false;
  };
  return {
    stop,
    back() {
      const { script, part } = editor.get();
      for (let one = left.pop(); one; one = left.pop()) {
        const { part: to, chosen } = one;
        // A part may be gone since.
        if (to === part || !script.parts.some((other) => other.id === to)) continue;
        goTo(to, chosen);
        return true;
      }
      // Nobody came here from another part: then to the first step that uses this one, or to the workflow itself.
      const here = script.parts.find((one) => one.id === part);
      if (!here || here.kind === "main") return false;
      const [caller] = callersOf(script, here).filter((id) => placeOfStep(script, id)?.part.id !== part);
      goTo(placeOfStep(script, caller ?? "")?.part.id ?? script.parts[0].id, caller === undefined ? [] : [caller]);
      return true;
    },
  };
}

/* ------------------------------------------------------------------- names */

const NAME = /\$[\p{L}_][\p{L}\p{N}_]*/gu;

/** `$order` of `$order.total`: only the name itself is made by a step. */
const bare = (name: string): string => name.match(NAME)?.[0] ?? name;

/** The name at the cursor of a field, or the first one in it. */
export function nameAt(text: string, cursor: number): string | null {
  const names = [...text.matchAll(NAME)];
  const at = names.find(({ 0: name, index }) => index <= cursor && cursor <= index + name.length);
  return (at ?? names[0])?.[0] ?? null;
}

/** The steps of the part that give this name a value, as they stand in the script. */
function stepsMaking(script: Script, part: string, name: string): string[] {
  const ids: string[] = [];
  const here = script.parts.find((one) => one.id === part);
  if (here) walk(here, (step) => void (makesOf(step).map(bare).includes(name) && ids.push(step.id)));
  return ids;
}

/** Where the name gets its value for the chosen step: the id of a step, or of the part that is given it. Else why not. */
export function makerOf(editor: CanvasEditor, wanted: string | null): { id: string } | { why: string } {
  const { script, part, cursor } = editor.get();
  const from = cursor === null ? [] : makersOf(script, cursor);
  const found = wanted === null ? from.find(({ by }) => by.some((one) => one.id !== cursor)) ?? from[0] : from.find((one) => bare(one.name) === wanted);
  const name = wanted ?? (found ? bare(found.name) : null);
  if (name === null) return { why: cursor === null ? "Choose a step first." : "This step uses no name." };
  // What is typed just now stands in no step yet.
  const ids = found ? found.by.map((one) => one.id) : stepsMaking(script, part, name);
  const other = ids.find((id) => id !== cursor);
  if (other !== undefined) return { id: other };
  return { why: ids.length > 0 ? `No other step makes ${name}.` : `No step makes ${name}.` };
}

/** The name whose steps are looked for: the one at the cursor, the one the chosen step makes, or the first one it reads. */
export function nameOfStep({ script, cursor }: Pick<ReturnType<CanvasEditor["get"]>, "script" | "cursor">): string | null {
  if (cursor === null) return null;
  const step = findStep(script, cursor);
  if (step) return [...makesOf(step), ...readsOf(script, step)].map(bare)[0] ?? null;
  // On the start card of a function: what it is given.
  return script.parts.find((one) => one.id === cursor)?.params?.[0]?.name ?? null;
}
