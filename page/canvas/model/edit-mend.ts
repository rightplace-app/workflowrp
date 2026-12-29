/**
 * Steps in a form that many write and that the language does not take: they are written in the right one,
 * and say the same. Everything else in them stays.
 */
import { finish, indentAt, inTurn, NO_STEP, refuse } from "./edit-base.ts";
import { mendRepeat } from "./edit-blocks.ts";
import { ownLine } from "./edit-open.ts";
import { doneTo } from "./names.ts";
import { findStep, textOf } from "./read.ts";
import type { Edit, Script, Splice, Step } from "./types.ts";

const ENDS: Partial<Record<Step["kind"], string>> = { think: "endthink", remember: "endremember", forget: "endunremember" };

/** `think "Say hi"` on one line: the language wants the text on lines of its own, and "endthink" below it. */
export const isOpen = (step: Step): boolean => step.end === null && step.kind in ENDS;

const isRepeat = (script: Script, step: Step): boolean => step.end !== null && /^endrepeat$/i.test(textOf(script, step.end));

/** What stands between the name and the value of a "const", where the language wants nothing. */
function betweenOf(script: Script, step: Step): Splice | null {
  const value = step.kind === "set" && step.form === "const" ? step.slots.find((slot) => slot.key === "value") : undefined;
  if (!value || !step.result) return null;
  const span = { from: step.result.span.to, to: value.span.from };
  return textOf(script, span).trim() === "" ? null : { span, text: " " };
}

/** Whether `mendStep` can do something for this step. */
export const canMend = (script: Script, step: Step): boolean => isRepeat(script, step) || isOpen(step) || betweenOf(script, step) !== null;

export function mendStep(script: Script, stepId: string): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  if (isRepeat(script, step)) return mendRepeat(script, stepId);
  const label = doneTo(script, [step], "Repaired", true);
  const between = betweenOf(script, step);
  if (between) return finish(script, { label, splices: [between], changed: [stepId], proof: (after) => betweenOf(after, findStep(after, stepId)!) === null });
  if (!isOpen(step)) return refuse("This step is written the way the language wants it.");
  return inTurn(script, label, [...ownLine(script, stepId), (now) => closed(now, findStep(now, stepId)!, label)]);
}

function closed(script: Script, step: Step, label: string): Edit {
  const { text, eol } = script;
  const end = ENDS[step.kind]!;
  const slot = step.slots.find((one) => one.key === "text");
  const said = !slot ? "" : slot.expr.type === "text" ? slot.expr.value : textOf(script, slot.span);
  const lines = said.split(/\r?\n/).map((line) => line.trimEnd());
  if (lines.some((line) => line.trim().toLowerCase() === end)) return refuse(`A line with only "${end}" would end the text there.`);
  const indent = indentAt(text, step.text.from);
  const body = said.trim() === "" ? [] : lines.map((line) => (line === "" ? "" : indent + script.unit + line));
  const at = step.text.to + /^[^\r\n]*/.exec(text.slice(step.text.to))![0].length;
  const splices: Splice[] = [{ span: { from: at, to: at }, text: [...["", ...body].flatMap((line, index) => (index === 0 ? [] : [eol, line])), eol, indent, end].join("") }];
  if (slot) splices.unshift({ span: { from: slot.span.from - /[ \t]*$/.exec(text.slice(0, slot.span.from))![0].length, to: slot.span.to }, text: "" });
  const proof = (after: Script): boolean => {
    const now = findStep(after, step.id);
    return now?.kind === step.kind && now.end !== null && now.result?.name === step.result?.name;
  };
  return finish(script, { label, splices, changed: [step.id], proof });
}
