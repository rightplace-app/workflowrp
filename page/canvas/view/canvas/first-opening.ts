/**
 * How a long part is seen the first time. Up to 60 steps everything is open. Above that the blocks are
 * folded, or one would see the inside of the first loop and nothing of the rest. From then on the folds are
 * the person's own.
 */
import { MOST_SENTENCES } from "../../layout/far.ts";
import { countSteps, walk } from "../../model/read.ts";
import type { Part } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";

/** It is long, and nobody has folded anything in it yet. */
export function opensFolded(part: Part, folds: ReadonlySet<string>): boolean {
  if (countSteps(part) <= MOST_SENTENCES) return false;
  let hasFolds = false;
  walk(part, (step) => void (hasFolds ||= folds.has(step.id) || step.ways.some((way) => folds.has(way.id))));
  return !hasFolds;
}

/** Folds all blocks but those around what is chosen: somebody came to see that. False when there is nothing to fold. */
export function foldLong(editor: CanvasEditor): boolean {
  const { chosen, folds } = editor.get();
  editor.foldAll(true);
  if (chosen.length > 0) editor.choose(chosen);
  return editor.get().folds.size !== folds.size;
}
