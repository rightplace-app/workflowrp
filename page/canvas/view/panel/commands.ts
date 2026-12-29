/**
 * The commands of the step menu when it is opened in the panel. The canvas has the same ones with what it
 * knows about its cards; here only the script says where "above" and "below" is, so they also work
 * beside the code, without a canvas.
 */
import { blocksIn, findStep } from "../../model/read.ts";
import { functionOf } from "../../model/sentence.ts";
import type { Part, Place } from "../../model/types.ts";
import { placeAbove, placeNext } from "../../state/drafts.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { fieldsOf } from "../../model/fields.ts";
import type { CommandId } from "../canvas/keys.ts";
import { goToPart } from "../trail.ts";

/** Behind the start card: behind the functions, too, and behind the comment that says what the workflow is for. */
function topOf({ kind, list }: Part): Place {
  const isNote = kind === "main" && list.items[0]?.type === "section";
  let at = isNote ? 1 : 0;
  while (list.items[at]?.type === "definition") at++;
  return { list: list.id, at };
}

function placeBeside(editor: CanvasEditor, id: string, above: boolean): Place | null {
  const { script, unfinished, folds } = editor.get();
  const part = script.parts.find((one) => one.id === id);
  if (part) return topOf(part);
  return above ? placeAbove(script, unfinished, id) : placeNext(script, unfinished, id, folds);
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
      if (!step) return void editor.startGap(last, "panel");
      const key = fieldsOf(step, editor.ctx())[0]?.key;
      return void (key !== undefined && editor.startTyping({ step: last, key }, "panel"));
    }
    case "title": return void editor.startTyping({ step: last, key: "title" }, "panel");
    case "group": return void editor.wrap("group");
    case "foldIn":
    case "openIn": return step?.ways.length ? blocksIn(step).forEach((id) => (command === "foldIn" ? editor.fold(id) : editor.unfold(id))) : undefined;
    case "open": {
      const own = step?.kind === "call" ? functionOf(script, step.name) : null;
      return void (own && goToPart(editor, own.id));
    }
    default: return;
  }
}
