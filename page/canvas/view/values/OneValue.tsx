/**
 * One value in the panel: its box, and below it why it is not saved. At rest it is a button that shows
 * the value; with the cursor in it, it is the field that the card has, too.
 */
import type { MouseEvent } from "react";
import type { ValueKind } from "../../model/edit.ts";
import { findStep } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { Typing, ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt, isNamePlace, shown } from "../../state/values.ts";
import type { Held } from "../../state/values.ts";
import { Icon } from "../Icon.tsx";
import { CloseIt, whyNow } from "./ValueList.tsx";
import { KindButton } from "./KindButton.tsx";
import { KIND_NAMES, kindOf, kindOfTyped, markIn } from "./kinds.ts";
import { Message } from "./Message.tsx";
import { isRefused } from "./renaming.ts";
import { inputIn, letterAt, spotName, typingAt, unsavedAt } from "./spots.ts";
import { ValueInput } from "./ValueInput.tsx";
import { TypedText, ValueText } from "./ValueText.tsx";

export interface OneValueProps {
  editor: CanvasEditor;
  ctx: Ctx;
  at: ValueAt;
  /** What it is called, for the field that has no words beside it. */
  label: string;
  /** What an empty one says. */
  empty?: string;
  placeholder?: string;
  /** As `Field.written`, for a value inside of such a list. */
  written?: boolean;
  /** Its kind stands in words above it, at the right of its label. */
  kindAbove?: boolean;
}

/** A value of so many letters may be cut. */
const LONG = 30;

export function OneValue({ editor, ctx, at, label, empty = "Empty", placeholder, written = false, kindAbove = false }: OneValueProps) {
  const state = useEditor(editor);
  const held = heldAt({ ctx, unfinished: state.unfinished }, at);
  const typing = typingAt(state, at);
  const unsaved = unsavedAt(state, at);
  if (!held) return typing ? <LostValue typing={typing} /> : null;

  // A number of `range 1 10` is typed on the card. This field has the whole of it, and shows what it becomes.
  const now = !typing && !unsaved && isInside(state.typing, at) ? editor.preview()?.whole : undefined;
  const isName = isNamePlace(held);
  const isWords = held.plain || isName;
  const isWritten = held.written || written;
  const said = unsaved?.text ?? shown({ text: now ?? held.text, plain: held.plain });
  const isFixed = held.type === "flag" || held.choices.length > 0;
  const kind = kindAt(editor, at, held);
  const isWrong = typing ? isRefused(ctx, state, typing, held) : unsaved !== null;
  // The panel says further down what a step of the script still has, and offers the way back there.
  const isToldBelow = at.key !== "code" && held.text !== "" && findStep(ctx.script, at.step) !== null;
  const open = () => editor.startTyping(unsaved?.at ?? at, "panel");

  const press = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget;
    // The cursor stands where one pressed. For a number, a name, yes and no or one of a fixed set one mostly wants another one.
    const isLong = !isFixed && (held.plain || kindOf(unsaved?.text ?? held.text) === "text" || kindOf(held.text) === "formula");
    const letter = event.detail > 0 && isLong ? letterAt(box, event.clientX, event.clientY) : null;
    const root = box.closest(".wf-value-field");
    if (!open() || letter === null) return;
    const begun = editor.get().typing?.text;
    setTimeout(() => {
      const input = inputIn(root);
      // Unless somebody typed already.
      if (input && editor.get().typing?.text === begun) input.setSelectionRange(letter, letter);
    }, 0);
  };

  const classes = ["wf-value-box", typing && "is-active", isWrong && "is-wrong", ((isWords && !isName) || kindAbove) && "wf-value-box--words", (typing ?? held).text.includes("\n") && "has-lines", at.key === "desc" && "wf-value-box--tall"];
  return (
    <>
      <div className={classes.filter(Boolean).join(" ")}>
        {isName ? <span className="wf-value-kind"><Icon name="Pencil" size={15} /></span>
          : isWritten && !held.plain ? <span className="wf-value-kind" title="Only what is written in quotes can stand here"><Icon name={held.type === "list" ? "List" : "Type"} size={15} /></span>
          : !held.plain && !kindAbove && <KindButton editor={editor} ctx={ctx} at={at} kind={kind} />}
        {typing ? <ValueInput editor={editor} ctx={ctx} at={at} where="panel" label={label} placeholder={placeholder} /> : (
          <>
            <button type="button" className="wf-value-box__value" data-wf-spot={spotName(at)} data-wf-in="panel" aria-label={`${label}: ${said === "" ? "empty" : said}`} title={said.length > LONG || said.includes("\n") ? said : undefined} onClick={press}>
              <Resting text={unsaved ? null : (now ?? held.text)} typed={unsaved ?? undefined} plain={isWords} isName={isName} empty={empty} />
            </button>
            {isFixed && <span className="wf-value-box__more"><Icon name="ChevronDown" size={14} /></span>}
            {!isWords && !isWritten && !isFixed && (
              <button type="button" className="wf-value-dollar" title="Only names" aria-label="Only names" tabIndex={-1} onClick={() => open() && editor.type("$")}>$</button>
            )}
          </>
        )}
      </div>
      {typing?.outside && <Message kind="warn">Not saved. Choose above which version counts.</Message>}
      {unsaved && (!typing || typing.text === unsaved.text) && !typing?.outside && (
        <Message kind="bad">
          Not saved yet. {unsaved.why} <CloseIt editor={editor} typed={unsaved.text} open={open} />
          {!typing && !isToldBelow && <button type="button" className="wf-value-link" onClick={() => open() && editor.cancel()}>Go back to what it was</button>}
        </Message>
      )}
    </>
  );
}

/** Whether something inside of the value at this place is being typed. */
const isInside = (typing: Typing | null, at: ValueAt): boolean => typing !== null && typing.at.step === at.step && typing.at.key === at.key && (typing.at.path?.length ?? 0) > 0 && !at.path?.length;

const kindOfRow = (editor: CanvasEditor): ValueKind | null => {
  const { typing } = editor.get();
  const kind = typing ? editor.rows()[typing.row]?.kind : undefined;
  return kind !== undefined && kind in KIND_NAMES ? (kind as ValueKind) : null;
};

/** What the sign of a value shows: while one types, what Enter would write; for what cannot be saved, what was meant with it; else what stands in the script. */
export function kindAt(editor: CanvasEditor, at: ValueAt, held: Held): ValueKind | null {
  const typing = typingAt(editor.get(), at);
  const unsaved = unsavedAt(editor.get(), at);
  if (typing && !typing.fresh) return kindOfRow(editor) ?? kindOfTyped(typing.text, whyNow(typing, held));
  return unsaved ? kindOfTyped(unsaved.text, unsaved.why) : kindOf(held.text);
}

/** `typed`: what could not be saved. It is shown as it was typed. */
function Resting({ text, typed, plain, isName, empty }: { text: string | null; typed?: { text: string; why: string }; plain: boolean; isName: boolean; empty: string }) {
  if (typed) return <span className="wf-value-text">{typed.text === "" ? <span className="wf-value-quiet">Empty</span> : plain ? typed.text : <TypedText text={typed.text} mark={markIn(typed.text, typed.why)} />}</span>;
  if (!text) return <span className="wf-value-quiet wf-value-cut">{empty}</span>;
  if (isName) return <span className="wf-value-cut">{text.replace(/^\$/, "")}</span>;
  const kind = plain ? "text" : kindOf(text);
  if (kind === "empty") return <span className="wf-value-quiet">Nothing</span>;
  if (!plain && kind === "text" && shown({ text, plain: false }) === "") return <span className="wf-value-quiet">Empty text</span>;
  // An object or a list that stands inside of something else is only told here. It has rows of its own, or its text.
  return <span className={kind === "list" || kind === "object" ? "wf-value-cut" : "wf-value-text"}><ValueText text={text} plain={plain} /></span>;
}

/** The value was taken away elsewhere while one typed into it. What was typed stays until one says what becomes of it. */
function LostValue({ typing }: { typing: Typing }) {
  return (
    <>
      <div className="wf-value-box is-active wf-value-box--words"><span className="wf-value-box__value"><span className="wf-value-text">{typing.text}</span></span></div>
      <Message kind="warn">Not saved. This value is no longer there.</Message>
    </>
  );
}
