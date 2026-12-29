/** "Paste in its place": other steps where these stood. */
import { inTurn, NO_STEP, refuse } from "./edit-base.ts";
import { insert, remove, rootsOf } from "./edit-lines.ts";
import { placeBefore } from "./identity.ts";
import { doneTo } from "./names.ts";
import type { Edit, Script } from "./types.ts";

/** The steps go, with all that belongs to them, and what the text says stands where the first of them stood. */
export function pasteOver(script: Script, stepIds: readonly string[], text: string): Edit {
  const roots = rootsOf(script, stepIds);
  if (roots.length === 0) return refuse(NO_STEP);
  const place = placeBefore(script, roots[0].id)!;
  return inTurn(script, doneTo(script, roots, "Replaced"), [(now) => remove(now, stepIds), (now) => insert(now, place, text)]);
}
