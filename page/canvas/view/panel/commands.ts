/**
 * The commands of the step menu when it is opened in the panel. The canvas has the same ones with what it
 * knows about its cards; here only the script says where "above" and "below" is, so they also work
 * beside the code, without a canvas.
 */
import { placeAfter, placeBefore } from "../../model/identity.ts";
import { findStep } from "../../model/read.ts";
import { functionOf } from "../../model/sentence.ts";
import type { Part, Place } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { fieldsOf } from "../../model/fields.ts";
import type { CommandId } from "../canvas/keys.ts";

/** Behind the start card: behind the functions, too, and behind the comment that says what the workflow is for. */
function topOf({ kind, list }: Part): Place {
  const isNote = kind === "main" && list.items[0]?.type === "section";
  let at = isNote ? 1 : 0;
  while (list.items[at]?.type === "definition") at++;
  return { list: list.id, at };
}

function placeBeside(editor: CanvasEditor, id: string, above: boolean): Place | null {
  const { script, unfinished } = editor.get();
  const part = script.parts.find((one) => one.id === id);
  if (part) return topOf(part);
  // A step that is not in the script yet has no place of its own: both sides of it are the same one there.
  return unfinished.find((one) => one.id === id)?.place ?? (above ? placeBefore(script, id) : placeAfter(script, id));
}

export function runHere(editor: CanvasEditor, command: CommandId): void {
  const { chosen, script } = editor.get();
  const [first] = chosen;
  const last = chosen.at(-1);
  if (first === undefined || last === undefined) return;
  const step = findStep(script, last);
  switch (command) {
    case "above":
    case "below": {
      const place = placeBeside(editor, command === "above" ? first : last, command === "above");
      return void (place && editor.openAdd(place));
    }
    case "pasteAbove": {
      const place = placeBeside(editor, first, true);
      return void (place && editor.paste(place));
    }
    case "edit": {
      const draft = editor.get().unfinished.find((one) => one.id === last);
      const key = step ? fieldsOf(step, editor.ctx())[0]?.key : (draft && editor.ctx().catalog.byId.get(draft.entry)?.values[0]?.key);
      return void (key !== undefined && editor.startTyping({ step: last, key }, "panel"));
    }
    case "title": return void editor.startTyping({ step: last, key: "title" }, "panel");
    case "group": return void editor.wrap("group");
    case "open": {
      const own = step?.kind === "call" ? functionOf(script, step.name) : null;
      return void (own && editor.openPart(own.id));
    }
    default: return;
  }
}
