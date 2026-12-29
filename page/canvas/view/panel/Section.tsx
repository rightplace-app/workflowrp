/** The pieces every part of the panel is made of. */
import type { ReactNode } from "react";
import { findStep, placeOfStep } from "../../model/read.ts";
import { numbersOf } from "../../model/names.ts";
import { draftSentence, say, sentence, tell } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { Icon } from "../Icon.tsx";

/** One part of the panel under its heading. `aside` stands at the right of the heading. */
export function Section({ title, aside, children }: { title?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="wf-panel__section">
      {title !== undefined && <h4 className="wf-panel__heading"><span>{title}</span>{aside && <><span className="wf-panel__space" />{aside}</>}</h4>}
      {children}
    </section>
  );
}

/** A part that is folded until somebody wants it. `hint`: what is in it, in few words, so that it is not missed. */
export function Fold({ title, hint, open, onOpen, children }: { title: string; hint?: string; open: boolean; onOpen(open: boolean): void; children: ReactNode }) {
  return (
    <section className={open ? "wf-panel__section wf-panel__section--fold is-open" : "wf-panel__section wf-panel__section--fold"}>
      <h4 className="wf-panel__fold-head">
        <button type="button" className="wf-panel__fold" aria-expanded={open} onClick={() => onOpen(!open)}>
          <span>{title}</span>
          <span className="wf-panel__hint" title={open ? undefined : hint}>{open ? "" : hint}</span>
          <Icon name={open ? "ChevronDown" : "ChevronRight"} size={15} />
        </button>
      </h4>
      {open && <div className="wf-panel__inside">{children}</div>}
    </section>
  );
}

export const Pill = ({ name }: { name: string }) => <span className="wf-value-pill wf-value-pill--name wf-value-cut" title={name}>{name}</span>;

/** A row that leads to a step. `text`: other words than its sentence. `still`: it is the step itself, so there is nowhere to go. */
export function GoRow({ editor, ctx, id, text, quiet = "", still = false }: { editor: CanvasEditor; ctx: Ctx; id: string; text?: string; quiet?: string; still?: boolean }) {
  const { script, catalog } = ctx;
  const step = findStep(script, id);
  const draft = step ? undefined : editor.get().unfinished.find((one) => one.id === id);
  const entry = draft && catalog.byId.get(draft.entry);
  const said = step ? sentence(step, ctx) : entry && draft ? draftSentence(entry, draft.values) : null;
  if (!said) return null;
  const words = (
    <>
      <span className="wf-panel__number">{numbersOf(script).get(id) ?? ""}</span>
      <span className="wf-value-cut">{text ?? (said.body ? tell(said) : say(said.atoms))}{quiet && <span className="wf-value-quiet"> {quiet}</span>}</span>
    </>
  );
  if (still) return <div className="wf-panel__go wf-panel__go--still">{words}</div>;
  return (
    <button type="button" className="wf-panel__go" title={tell(said)} onClick={() => editor.choose(id)}>
      {words}
      <span className="wf-panel__space" />
      <Icon name="ChevronRight" size={14} />
    </button>
  );
}

/** "in main", when a step stands in another part than the one that is shown. */
export function partWords({ script }: Ctx, id: string, here: string | undefined): string {
  const part = placeOfStep(script, id)?.part;
  if (!part || part.id === here) return "";
  return part.kind === "on" ? `on ${part.name}` : `in ${part.name}`;
}
