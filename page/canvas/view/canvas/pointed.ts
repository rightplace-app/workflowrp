/**
 * What the pointer is over: a step, or a name on its card. Then one can read what did not fit on the card,
 * and a name shows where it is made and who reads it.
 */
import { makersOf, makesOf, numbersOf, readsOf, usersOf } from "../../model/names.ts";
import { findStep } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Script, Step } from "../../model/types.ts";
import { heldAt } from "../../state/values.ts";
import type { ValueAt } from "../../state/types.ts";
import { labelOfStep } from "./item-text.ts";
import { isMadeAt, joined } from "./marks.ts";
import type { Marks } from "./marks.ts";

/** `word`: the place of a value with names in it; `null` for the rest of the card. */
export interface Pointed { id: string; word: ValueAt | null }

/** The same place in one text, to compare it with that of a word. */
export const placeOf = ({ key, path }: { key?: string; path?: readonly number[] }): string => `${key ?? ""} ${path?.join() ?? ""}`;

export const isSamePlace = (a: Pointed | null, b: Pointed | null): boolean => a?.id === b?.id && (a?.word ? placeOf(a.word) : null) === (b?.word ? placeOf(b.word) : null);

/** The names in the value at this place, and whether the step makes them there. */
export function pointedNames(ctx: Ctx, { id, word }: Pointed): { names: string[]; isMade: boolean } {
  const { script } = ctx;
  const step = findStep(script, id);
  const text = word ? (heldAt({ ctx, unfinished: [] }, word)?.text ?? "") : "";
  const names = [...new Set(text.match(/\$[A-Za-z_]\w*/g) ?? [])];
  // On the first card of a function stands what it gets.
  if (!step) return { names, isMade: true };
  const isMade = word !== null && isMadeAt(word.key);
  const known = isMade ? makesOf(step) : readsOf(script, step);
  return { names: names.filter((name) => known.includes(name)), isMade };
}

const steps = (script: Script, ids: readonly string[]): string => {
  const numbers = [...new Set(ids)].flatMap((id) => numbersOf(script).get(id) ?? []).sort((a, b) => a - b);
  if (numbers.length === 1) return `step ${numbers[0]}`;
  const shown = numbers.slice(0, 8);
  const rest = numbers.length - shown.length;
  return `${numbers.length} steps: ${rest > 0 ? `${shown.join(", ")} and ${rest} more` : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`}`;
};

/** What the card has no room for: the whole sentence, what the step is for, and its name in the script. */
function tipOfStep(step: Step, ctx: Ctx): string {
  const about = step.marks.find((mark) => mark.name === "desc" || mark.name === "description");
  return [labelOfStep(step, ctx), about?.text ?? about?.args ?? "", step.kind === "call" ? step.name : ""].filter(Boolean).join("\n");
}

function tipOfName(ctx: Ctx, id: string, name: string, isMade: boolean): string {
  const { script } = ctx;
  if (isMade) {
    const readers = usersOf(script, id).filter((user) => user.name === name && user.id !== id);
    return readers.length === 0 ? "No other step reads it" : `Read by ${steps(script, readers.map((user) => user.id))}`;
  }
  const by = makersOf(script, id).find((one) => one.name === name)?.by ?? [];
  if (by.length === 0) return "No step before makes it";
  const given = by.find(({ how }) => how === "input");
  const makers = by.filter(({ how }) => how !== "input");
  if (makers.length === 0 && !script.parts.some((part) => part.kind !== "main" && part.id === given!.id)) return "Asked for before the workflow runs";
  if (makers.length === 0) return `Given to this ${script.parts.find((part) => part.id === given!.id)?.kind === "on" ? "event" : "function"}`;
  return `Made by ${steps(script, makers.map((maker) => maker.id))}`;
}

/** The marks while the pointer is over something. Over a name they are about this name, and not about the chosen step. */
export function marksWhile(ctx: Ctx, pointed: Pointed | null, marks: Marks): Marks {
  if (!pointed) return marks;
  const { script } = ctx;
  const { id } = pointed;
  const step = findStep(script, id);
  const { names, isMade } = pointedNames(ctx, pointed);
  if (names.length === 0) return (one) => (one === id && step ? { ...marks(one), tip: tipOfStep(step, ctx) } : marks(one));

  const [made, read] = [new Map<string, string[]>(), new Map<string, string[]>()];
  const note = (map: Map<string, string[]>, one: string, name: string) => map.set(one, [...(map.get(one) ?? []), name]);
  for (const name of names) {
    const makers = isMade ? [id] : (makersOf(script, id).find((one) => one.name === name)?.by ?? []).map((maker) => maker.id);
    if (!isMade) note(read, id, name);
    for (const maker of makers) {
      note(made, maker, name);
      for (const user of usersOf(script, maker)) if (user.name === name) note(read, user.id, name);
    }
  }
  const at = placeOf(pointed.word!);
  const tip = names.map((name) => (names.length > 1 ? `${name}: ` : "") + tipOfName(ctx, id, name, isMade)).join("\n");
  return (one) => ({ made: joined(made.get(one)), read: joined(read.get(one)), ...(one === id ? { at, tip } : {}) });
}
