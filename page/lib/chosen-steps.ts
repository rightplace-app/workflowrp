/** What "Copy context" says about the chosen steps of a workflow. */
import { copyText } from "../canvas/model/edit.ts";
import { rootsOf } from "../canvas/model/edit-lines.ts";
import { numbersOf } from "../canvas/model/names.ts";
import { lineAt } from "../canvas/model/read.ts";
import { sentence, tell } from "../canvas/model/sentence.ts";
import type { Ctx } from "../canvas/model/sentence.ts";
import type { ChosenSteps } from "./copy-context.js";

/** `null` when none of them stands in the script, as a step that is not finished. A block stands for all that is in it. */
export function chosenSteps(ctx: Ctx, part: string, ids: readonly string[]): ChosenSteps | null {
  const { script } = ctx;
  const roots = rootsOf(script, ids);
  if (roots.length === 0) return null;
  const steps = roots.map((step) => ({
    number: numbersOf(script).get(step.id) ?? 0,
    words: tell(sentence(step, ctx)),
    lines: { from: lineAt(script, step.lines.from), to: lineAt(script, Math.max(step.lines.from, step.lines.to - 1)) },
  }));
  const [first, last] = [steps[0].number, steps[steps.length - 1].number];
  const isRun = roots.length > 1 && steps.every(({ number }, index) => index === 0 || number > steps[index - 1].number) && last - first === steps.length - 1;
  return { title: steps.length === 1 ? `step ${first}` : isRun ? `steps ${first} ${steps.length === 2 ? "and" : "to"} ${last}` : `${steps.length} steps`, part, steps, script: copyText(script, ids) };
}
