/** What happens in the editor before a workflow runs. */
import { isOver } from "../../lib/run/types.ts";
import type { LeftOut, Run } from "../../lib/run/types.ts";
import type { CanvasEditor } from "../state/editor.ts";
import type { EditorState } from "../state/types.ts";
import { isSame } from "../state/values.ts";

// The footer cuts a text after 48 letters.
const CHOOSE_FIRST = "Choose a step from the list first, then run";
const NO_STEP = "This is no step yet, so nothing ran";
export const NOT_READ = "Not run: this workflow cannot be read";

/**
 * Takes what is just being typed, so that the script that runs has it. False when it can not stand there:
 * then nothing may run, and its field is open with the reason. A script that lacks what a person sees on the
 * screen would do something else than they mean. The row of the list that is marked is taken, as with Enter.
 */
export function takeTyped(editor: CanvasEditor): boolean {
  const { typing, adding, unsaved } = editor.get();
  if (adding && adding.text.trim() !== "") {
    // A whole line of the language is a step. Words that only look for one are not, and none is chosen here for them.
    const row = editor.addRows()[adding.row];
    if (row?.kind === "line") return editor.pick();
    editor.refuseAdd(row ? CHOOSE_FIRST : NO_STEP);
    return false;
  }
  if (!typing) return true;
  if (typing.outside) {
    // The step was changed elsewhere, and the panel asks what counts.
    editor.setPanel(true);
    return false;
  }
  // Nobody said yet whether it belongs there. That is no matter for the key that runs.
  if (unsaved.some((one) => one.ask && isSame(one.at, typing.at) && one.text === typing.text)) return false;
  // "$" alone only asked for the names.
  if (typing.text.trim() === "$" && typing.was !== "$" && !typing.picked) return editor.cancel();
  return editor.take(undefined, "stay");
}

/** For so long after the button was "Stop", a press on it was still meant for that. */
const LATE_MS = 600;

/**
 * What a press on the one button for all of it does. `at`: when it was made, which can be long before it comes
 * here, when a page is busy with a flood of lines. `turnedAt`: when the button was "Stop" for the last time.
 */
export function pressOf({ isStop, isStopping, count, at, turnedAt }: { isStop: boolean; isStopping: boolean; count: number; at: number; turnedAt: number }): "run" | "stop" | null {
  // The second press of a double click would stop what the first one began.
  if (count === 2 || isStopping) return null;
  if (isStop) return "stop";
  return at < turnedAt + LATE_MS ? null : "run";
}

/** What one sees in the editor and the script does not have. */
export function leftOutOf({ unfinished, unsaved, begun }: Pick<EditorState, "unfinished" | "unsaved" | "begun">): LeftOut {
  const isDraft = (id: string) => unfinished.some((one) => one.id === id);
  // What waits in a step that is not finished is left out with that step.
  return { steps: unfinished.length + begun.length, values: unsaved.filter((one) => !isDraft(one.at.step)).length };
}

export const isGoing = (run: Run | null): boolean => run !== null && (!isOver(run) || run.state === "waiting");
