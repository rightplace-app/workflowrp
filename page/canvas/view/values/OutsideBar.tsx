/** Asks what counts when the step one is typing into was changed somewhere else. Nothing is written before that. */
import type { ReactNode } from "react";
import { findStep } from "../../model/read.ts";
import { sentence } from "../../model/sentence.ts";
import type { Atom, Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditor } from "../../state/use-editor.ts";
import type { Typing } from "../../state/types.ts";
import { heldAt, statementOf } from "../../state/values.ts";
import { focusRows } from "./spots.ts";
import { KEEP_FOCUS } from "./ValueInput.tsx";
import { Pill, ValueText } from "./ValueText.tsx";

/** The words of the step with this value among them. Not when more of the step was changed: then only the value itself can be compared. */
function wordsAround(editor: CanvasEditor, { at, was, statement }: Typing, now: string): ((value: ReactNode, text: string) => ReactNode) | null {
  const ctx: Ctx = editor.ctx();
  const step = findStep(ctx.script, at.step);
  const said = statementOf({ ctx, unfinished: editor.get().unfinished }, at);
  if (!step || said === null || was === "" || now === "" || statement.split(was).join("") !== said.split(now).join("")) return null;
  const words = sentence(step, ctx).atoms.filter((atom) => atom.t !== "b");
  const isIt = (atom: Atom) => atom.key === at.key && (atom.path ?? []).join() === (at.path ?? []).join();
  if (words.length > 7 || !words.some(isIt)) return null;
  return (value, text) => words.map((atom, index) => (
    isIt(atom) ? (/^\$[\w.]+$/.test(text) ? <Pill key={index} text={text} /> : <span key={index} className="wf-value-pill">{value}</span>)
    : atom.t === "n" ? <Pill key={index} text={atom.s} /> : atom.t === "v" ? <span key={index} className="wf-value-pill">{atom.s}</span> : <span key={index}>{atom.s}</span>
  ));
}

export function OutsideBar({ editor }: { editor: CanvasEditor }) {
  const { typing, script, unfinished } = useEditor(editor);
  if (!typing?.outside) return null;
  /** The field closes with the answer, and what stands there now gets the focus. */
  const answer = (run: () => unknown) => (event: { currentTarget: Element }) => {
    focusRows(event.currentTarget, typing.at);
    run();
  };
  if (typing.outside === "changed") {
    const now = heldAt({ ctx: editor.ctx(), unfinished }, typing.at);
    // When the change was made to another value of the step, there is nothing to compare here.
    const isOther = now !== null && now.text !== typing.was;
    const around = isOther ? wordsAround(editor, typing, now.text) : null;
    const row = (name: string, text: string, isTyped = false) => {
      const value = text.trim() === "" ? <span className="wf-value-quiet">Empty</span> : isTyped || now?.plain ? text : <ValueText text={text} plain={false} />;
      return <><span className="wf-value-quiet">{name}</span><span className={around ? "wf-value-outside__words" : "wf-value-cut"}>{around ? around(value, text) : value}</span></>;
    };
    return (
      <div className="wf-value-outside" role="alert">
        <b>This step was changed while you were typing.</b>
        {isOther && <div className="wf-value-outside__rows">{row("Before", typing.was)}{row("Yours", typing.text, true)}{row("New", now.text)}</div>}
        <div className="wf-value-outside__buttons wf-value-outside__buttons--end">
          <button type="button" className="wf-value-button" {...KEEP_FOCUS} onClick={answer(editor.useNew)}>Show the new version</button>
          <button type="button" className="wf-value-button" {...KEEP_FOCUS} onClick={answer(editor.keepTyped)}>Keep what I typed</button>
        </div>
      </div>
    );
  }
  // The step can be there still, only without this value: one entry of an object was taken away.
  const isStep = findStep(script, typing.at.step) !== null;
  return (
    <div className="wf-value-outside" role="alert">
      <b>{isStep ? "This value is no longer in the step." : "This step is no longer in the workflow."}</b>
      {typing.text.trim() !== "" && <div className="wf-value-outside__typed">{typing.text}</div>}
      <div className="wf-value-outside__buttons wf-value-outside__buttons--end">
        {typing.text.trim() !== "" && <button type="button" className="wf-value-button" {...KEEP_FOCUS} onClick={() => void editor.copyTyped()}>Copy what I typed</button>}
        <button type="button" className="wf-value-button" {...KEEP_FOCUS} onClick={answer(editor.useNew)}>Close</button>
      </div>
    </div>
  );
}
