/** "Take the steps out": whose steps can stay, and what goes with the block then. */
import { unwrap } from "../../model/edit.ts";
import { countSteps } from "../../model/read.ts";
import { say, waySentence } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Step } from "../../model/types.ts";

export interface WayToKeep {
  way: number;
  /** As it stands on the canvas: "Otherwise". */
  name: string;
  /** What is lost besides the block, as a sentence. */
  lost: string | null;
}

const NOTHING_CHANGED = / Nothing was changed\.$/;

/** Every way with steps. Of a block without any there is nothing to keep. */
export function waysToKeep(ctx: Ctx, step: Step): WayToKeep[] {
  const full = step.ways.flatMap((way, index) => (way.list.items.length > 0 ? [{ way: index, name: say(waySentence(step, way, ctx)) || "Then", steps: countSteps(way.list) }] : []));
  return full.map(({ way, name }) => {
    const others = full.filter((one) => one.way !== way).map((one) => `${one.steps === 1 ? "1 step" : `${one.steps} steps`} of “${one.name}”`);
    if (others.length > 0) return { way, name, lost: `Deletes ${others.join(" and ")}.` };
    const edit = unwrap(ctx.script, step.id, { way });
    return { way, name, lost: edit.ok ? null : edit.why.replace(NOTHING_CHANGED, "") };
  });
}
