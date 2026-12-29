/**
 * Giving a name that is read already another one: every step that will change is listed, and a press on
 * one goes there. That a name is taken is said before anything happens, with the step that makes it.
 */
import { numbersOf } from "../../model/names.ts";
import { findStep } from "../../model/read.ts";
import { sentence, tell } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor, ValueRow } from "../../state/editor.ts";
import { Icon } from "../Icon.tsx";
import type { Places } from "./renaming.ts";

export function RenamePlaces({ editor, ctx, places }: { editor: CanvasEditor; ctx: Ctx; places: Places }) {
  return (
    <div className="wf-value-places">
      {places.made.length > 0 && <div className="wf-value-places__head">Made in</div>}
      {places.made.map((id) => <Place key={id} editor={editor} ctx={ctx} id={id} />)}
      {places.used.length > 0 && <div className="wf-value-places__head">Used in</div>}
      {places.used.map((id) => <Place key={id} editor={editor} ctx={ctx} id={id} />)}
    </div>
  );
}

function Place({ editor, ctx, id }: { editor: CanvasEditor; ctx: Ctx; id: string }) {
  const step = findStep(ctx.script, id);
  if (!step) return null;
  const go = () => {
    // Half a name is not what one wants to have when one only looks who reads it.
    editor.cancel();
    editor.choose(id);
  };
  return (
    <button type="button" className="wf-value-places__go" tabIndex={-1} onClick={go}>
      <span className="wf-value-places__number">{numbersOf(ctx.script).get(id)}</span><span className="wf-value-cut">{tell(sentence(step, ctx))}</span><Icon name="ChevronRight" size={14} />
    </button>
  );
}

/** The two buttons of the window. The main one does what Enter does. */
export function RenameFoot({ editor, places, row }: { editor: CanvasEditor; places: Places; row: ValueRow | undefined }) {
  const isEverywhere = row?.kind === "rename";
  const count = new Set([...places.made, ...places.used]).size;
  const isOff = !row || row.kind === "keep" || (isEverywhere && places.taken !== undefined);
  return (
    <div className="wf-value-list__foot wf-value-list__foot--buttons">
      <span>was {places.old}</span>
      <button type="button" className="wf-value-button" tabIndex={-1} onClick={() => editor.cancel()}>Cancel</button>
      {/* Not `disabled`: a press on such a button takes the cursor out of the field, and leaving the field writes what stands there. */}
      <button type="button" className="wf-value-button wf-value-button--main" tabIndex={-1} aria-disabled={isOff || undefined} onClick={() => isOff || editor.take()}>
        {row?.kind === "here" ? "Rename only here" : `Rename in ${count === 1 ? "1 step" : `${count} steps`}`}
      </button>
    </div>
  );
}
