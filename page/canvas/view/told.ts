/**
 * What was just done, in words, for somebody who does not see the canvas change: "Moved up, step 2 of 4".
 * It compares the editor before and after. What a screen reader says by itself is left out: another step
 * that is chosen, and the letters one types.
 */
import { numbersOf } from "../model/names.ts";
import { countSteps, placeOfStep } from "../model/read.ts";
import { countChosen } from "../state/places.ts";
import type { EditorState } from "../state/types.ts";

const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);
const nBlocks = (count: number): string => (count === 1 ? "1 block" : `${count} blocks`);

/** How deep a step stands in blocks. */
function depthOf(state: EditorState, id: string): number {
  let depth = 0;
  for (let up = placeOfStep(state.script, id)?.up; up; up = placeOfStep(state.script, up.id)?.up) depth++;
  return depth;
}

/** "Moved up", "Moved out of a block": the notice says how many steps, but not where they went. */
function moved(before: EditorState, now: EditorState): string | null {
  const id = now.chosen[0];
  const from = id === undefined ? undefined : numbersOf(before.script).get(id);
  const to = id === undefined ? undefined : numbersOf(now.script).get(id);
  const place = id === undefined ? null : placeOfStep(now.script, id);
  if (from === undefined || to === undefined || !place) return null;
  const deeper = depthOf(now, id!) - depthOf(before, id!);
  const way = [to < from ? "up" : to > from ? "down" : "", deeper > 0 ? "into a block" : deeper < 0 ? "out of a block" : ""].filter(Boolean).join(", ");
  const what = now.chosen.length > 1 ? `${nSteps(countChosen(now.script, now.chosen))} moved` : "Moved";
  return `${what}${way && ` ${way}`}, step ${to} of ${countSteps(place.part)}`;
}

/** `null` when there is nothing to say. */
export function toldOf(before: EditorState, now: EditorState): string | null {
  if (now.notice !== before.notice && now.notice) {
    const isMove = now.notice.text.startsWith("Moved ") && now.script !== before.script;
    return (isMove && moved(before, now)) || now.notice.text;
  }
  // The drag is over, in whatever way. "Esc puts it back" is not true any more.
  if (!now.notice && before.notice?.text.startsWith("Moving ")) return "";
  if (now.part !== before.part) {
    const part = now.script.parts.find((one) => one.id === now.part);
    return part ? `${part.kind === "main" ? "The workflow itself" : part.name}, ${nSteps(countSteps(part))}` : null;
  }
  if (now.folds !== before.folds && now.script === before.script) {
    const shut = [...now.folds].filter((id) => !before.folds.has(id)).length;
    const opened = [...before.folds].filter((id) => !now.folds.has(id)).length;
    return shut > 0 ? `${nBlocks(shut)} folded` : opened > 0 ? `${nBlocks(opened)} opened` : null;
  }
  if (now.chosen.length > 1 && now.chosen.length !== before.chosen.length) return `${nSteps(countChosen(now.script, now.chosen))} chosen`;
  if (now.list !== before.list) return now.list ? "Step list opened" : "Step list closed";
  // It comes with the first step that is chosen, and that step is what counts then.
  if (now.panel !== before.panel && now.chosen === before.chosen) return now.panel ? "Panel opened" : "Panel closed";
  return null;
}
