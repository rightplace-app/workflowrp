/** Changing the rows of a list, an object or a condition: always the text of the whole value, as it stands at that moment. */
import type { CanvasEditor } from "../../state/editor.ts";
import type { EditorState, Unsaved } from "../../state/types.ts";
import { heldAt } from "../../state/values.ts";
import type { Path } from "./pieces.ts";
import { entryOfSpot } from "./spots.ts";

/** The place of what could not be saved. The name of an entry belongs to its entry. */
const placeOf = ({ at }: Unsaved): number[] => [...(at.path ?? []), ...(entryOfSpot(at) === undefined ? [] : [entryOfSpot(at)!])];
const isIn = (place: readonly number[], row: Path): boolean => row.every((index, at) => place[at] === index);

/**
 * Whether a row of this value holds something that is not saved. Such a text belongs to its place, the
 * second row for example. If rows were added, moved or taken away now, it would stand in another one. `but`: what stands in this row does not count.
 */
export const waits = ({ unsaved }: Pick<EditorState, "unsaved">, step: string, key: string, but?: Path): boolean =>
  unsaved.some((one) => one.at.step === step && one.at.key === key && placeOf(one).length > 0 && !(but && isIn(placeOf(one), but)));

export const WAITS = "First finish the value that is not saved";

/**
 * Writes what `run` makes of the value. What is being typed comes first: it may be in one of the rows.
 * `own`: the row that goes away, together with what could not be saved in it. Gives the new text.
 */
export function change(editor: CanvasEditor, step: string, key: string, run: (whole: string) => string | null, own?: Path): string | null {
  editor.leave();
  if (editor.get().typing || waits(editor.get(), step, key, own)) return null;
  for (const one of own ? editor.get().unsaved : []) {
    if (one.at.step === step && one.at.key === key && placeOf(one).length > 0 && editor.startTyping(one.at, "panel")) editor.cancel();
  }
  const held = heldAt({ ctx: editor.ctx(), unfinished: editor.get().unfinished }, { step, key });
  const next = held && run(held.text);
  if (next === null || !editor.setValue(step, key, next)) return null;
  return heldAt({ ctx: editor.ctx(), unfinished: editor.get().unfinished }, { step, key })?.text ?? null;
}
