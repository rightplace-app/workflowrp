/**
 * What happens when a name gets another one: the steps that make and read it, and what has the new name
 * already. It is worked out while one types, so that it is said before anything happens.
 */
import { asName, inTheWay, renameName, uses } from "../../model/edit.ts";
import { makesOf, numbersOf, readsOf } from "../../model/names.ts";
import { findStep, walk } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Step } from "../../model/types.ts";
import { partOfStep } from "../../state/rows.ts";
import type { EditorState, Typing, Unfinished } from "../../state/types.ts";
import { editOf, isNamePlace } from "../../state/values.ts";
import type { Held } from "../../state/values.ts";
import { isSpot } from "./spots.ts";

export interface Places {
  old: string;
  made: string[];
  used: string[];
  /** Why the name that was typed can not be the new one everywhere. */
  taken?: string;
}

/** The steps that speak of the name in this field; `null` when it is new, or nobody else does. */
export function renaming(ctx: Ctx, unfinished: readonly Unfinished[], typing: Typing, held: Held): Places | null {
  const old = held.text;
  if (!isNamePlace(held) || !/^\$\w+$/.test(old) || unfinished.some((one) => one.id === typing.at.step)) return null;
  const part = partOfStep(ctx, typing.at.step);
  const steps = uses(ctx.script, part, old).flatMap((one) => (one.type === "step" ? (findStep(ctx.script, one.id) ?? []) : []));
  const next = typing.fresh ? null : asName(typing.text);
  // What a function gets has another name in all its steps, or none. So it can be taken also when only one step reads it.
  const isInput = typing.at.key.startsWith("param:");
  const edit = !next || next === old ? null : isInput ? editOf(ctx, typing.at, next) : renameName(ctx.script, part, old, next);
  const taken = edit && !edit.ok ? (takenBy(ctx, part, old, next!) ?? edit.why) : undefined;
  if (steps.length < 2 && !(isInput && taken)) return null;
  const made = steps.filter((step) => makesOf(step).includes(old)).map((step) => step.id);
  // A running total reads the name that it makes.
  const used = steps.filter((step) => !made.includes(step.id) || readsOf(ctx.script, step).includes(old)).map((step) => step.id);
  return { old, made, used, ...(taken === undefined ? {} : { taken }) };
}

/** Whether what stands in the field now is not taken: it was refused, or it is a name that something else has. */
export function isRefused(ctx: Ctx, { unsaved, unfinished }: EditorState, typing: Typing, held: Held): boolean {
  return unsaved.some((one) => isSpot(one.at, typing.at) && one.text === typing.text) || renaming(ctx, unfinished, typing, held)?.taken !== undefined;
}

/** What has the name already, in words: an input of the function, or the step that makes it, or the first one that reads it. */
export function takenBy({ script }: Pick<Ctx, "script">, partId: string, old: string, name: string): string | null {
  const part = inTheWay(script, partId, old, name);
  if (!part) return null;
  const where = part.id === partId ? "" : ` of ${part.name || "the workflow"}`;
  if (part.params.some((param) => param.name === name)) return `${name} is an input of ${part.name} already. Choose another name.`;
  const numberOf = (isIt: (step: Step) => boolean): number | undefined => {
    let first: number | undefined;
    walk(part, (step) => void (first ??= isIt(step) ? numbersOf(script).get(step.id) : undefined));
    return first;
  };
  const maker = numberOf((step) => makesOf(step).includes(name));
  if (maker !== undefined) return `${name} is already made in step ${maker}${where}. Choose another name.`;
  const reader = numberOf((step) => readsOf(script, step).includes(name));
  return reader === undefined ? null : `${name} is already read in step ${reader}${where}. Choose another name.`;
}
