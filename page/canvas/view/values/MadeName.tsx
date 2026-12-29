/**
 * A name that a step makes: "Save the result as", the item of a loop, the name of an error. The list
 * below it (`RenamePlaces`) shows who reads the name, and gives all of them the new one with Enter.
 */
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt } from "../../state/values.ts";
import { OneValue } from "./OneValue.tsx";
import type { OneValueProps } from "./OneValue.tsx";
import { focusRows } from "./spots.ts";

export function MadeName(props: OneValueProps) {
  return <><OneValue {...props} /><RenameRest editor={props.editor} ctx={props.ctx} at={props.at} /></>;
}

/** After a name was changed in one step only: the others still read the old one, and can be told here. */
export function RenameRest({ editor, ctx, at }: { editor: CanvasEditor; ctx: Ctx; at: ValueAt }) {
  const { notice, typing, unfinished } = useEditor(editor);
  const left = notice?.left;
  if (!left?.to || typing || left.steps.length === 0 || heldAt({ ctx, unfinished }, at)?.text !== left.to) return null;
  const count = left.steps.length;
  return (
    <div className="wf-value-after">
      <button type="button" className="wf-value-link" title={`${count === 1 ? "1 step still reads" : `${count} steps still read`} ${left.name}`} onClick={(event) => {
        focusRows(event.currentTarget, at);
        editor.renameLeft();
      }}>Rename it in {count === 1 ? "1 step" : `${count} steps`} too</button>
    </div>
  );
}
