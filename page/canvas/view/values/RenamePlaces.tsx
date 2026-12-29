/**
 * Giving a name that is read already another one: every step that will change is listed, and a press on
 * one goes there. That a name is taken is said before anything happens, with the step that makes it.
 */
import { asName, renameName, uses } from "../../model/edit.ts";
import { makesOf, numbersOf, readsOf } from "../../model/names.ts";
import { findStep, walk } from "../../model/read.ts";
import { sentence, tell } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor, ValueRow } from "../../state/editor.ts";
import { partOfStep } from "../../state/rows.ts";
import type { EditorState, Typing, Unfinished } from "../../state/types.ts";
import { isNamePlace } from "../../state/values.ts";
import type { Held } from "../../state/values.ts";
import { Icon } from "../Icon.tsx";
import { isSpot } from "./spots.ts";

export interface Places {
  old: string;
  made: string[];
  used: string[];
  /** Why the name that was typed can not be the new one everywhere. */
  taken?: string;
}

/** The steps that speak of the name in this field; `null` when it is new, or nobody else does. */
export function renaming(ctx: Ctx, unfinished: readonly Unfinished[], typing: Typing, held: Held): Places | null {
  const old = held.text;
  if (!isNamePlace(held) || !/^\$\w+$/.test(old) || unfinished.some((one) => one.id === typing.at.step)) return null;
  const part = partOfStep(ctx, typing.at.step);
  const steps = uses(ctx.script, part, old).flatMap((one) => (one.type === "step" ? (findStep(ctx.script, one.id) ?? []) : []));
  if (steps.length < 2) return null;
  const made = steps.filter((step) => makesOf(step).includes(old)).map((step) => step.id);
  // A running total reads the name that it makes.
  const used = steps.filter((step) => !made.includes(step.id) || readsOf(ctx.script, step).includes(old)).map((step) => step.id);
  const next = asName(typing.text);
  const edit = !typing.fresh && next && next !== old ? renameName(ctx.script, part, old, next) : null;
  return { old, made, used, ...(edit && !edit.ok ? { taken: takenBy(ctx, part, next!) ?? edit.why } : {}) };
}

/** Whether what stands in the field now is not taken: it was refused, or it is a name that something else has. */
export function isRefused(ctx: Ctx, { unsaved, unfinished }: EditorState, typing: Typing, held: Held): boolean {
  return unsaved.some((one) => isSpot(one.at, typing.at) && one.text === typing.text) || renaming(ctx, unfinished, typing, held)?.taken !== undefined;
}

function takenBy(ctx: Ctx, partId: string, name: string): string | null {
  const parts = [...ctx.script.parts].sort((a, b) => Number(b.id === partId) - Number(a.id === partId));
  for (const part of parts) {
    let maker: number | undefined;
    walk(part, (step) => {
      if (maker === undefined && makesOf(step).includes(name)) maker = numbersOf(ctx.script).get(step.id);
    });
    if (maker !== undefined) return `${name} is already made in step ${maker}${part.id === partId ? "" : ` of ${part.name || "the workflow"}`}. Choose another name.`;
  }
  return null;
}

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
  return (
    <div className="wf-value-list__foot wf-value-list__foot--buttons">
      <span>was {places.old}</span>
      <button type="button" className="wf-value-button" tabIndex={-1} onClick={() => editor.cancel()}>Cancel</button>
      <button type="button" className="wf-value-button wf-value-button--main" tabIndex={-1} disabled={!row || row.kind === "keep" || (isEverywhere && places.taken !== undefined)} onClick={() => editor.take()}>
        {row?.kind === "here" ? "Rename only here" : `Rename in ${count} steps`}
      </button>
    </div>
  );
}
