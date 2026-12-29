/**
 * What is left to do, step by step: a value that is needed and not there, a name that has no value yet,
 * a result that is lost. It is the amber line of a card, and what the footer counts.
 *
 * Nothing is kept from one script to the next: most of these lines depend on the steps around a step,
 * so two steps with the same words can have different ones.
 */
import { missing, missingText } from "../model/names.ts";
import { lineOf, problemsOf, problemsOfPart } from "../model/problems.ts";
import { walk } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Script } from "../model/types.ts";

const found = new WeakMap<Script, { ctx: Ctx; fixes: Map<string, string> }>();

/** The amber lines of a script by the id of the step or the function. Nothing is said about a script that cannot be read. */
export function fixesOf(ctx: Ctx): ReadonlyMap<string, string> {
  const { script, catalog } = ctx;
  const known = found.get(script);
  if (known?.ctx.catalog === catalog) return known.fixes;
  const fixes = new Map<string, string>();
  if (!script.problems.some((problem) => problem.locks)) {
    const names = missing(script);
    for (const part of script.parts) {
      const own = problemsOfPart(part, ctx).join(" ");
      if (own) fixes.set(part.id, own);
      walk(part, (step) => {
        const gone = names.get(step.id);
        const text = lineOf([...problemsOf(step, ctx), ...(gone ? [{ key: "", text: missingText(gone) }] : [])]);
        if (text) fixes.set(step.id, text);
      });
    }
  }
  found.set(script, { ctx, fixes });
  return fixes;
}
