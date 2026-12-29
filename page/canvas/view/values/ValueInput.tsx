/**
 * The field with the cursor: the same one on the card and in the panel. It has no text of its own. Both
 * show the one draft of the editor, so what is typed in one of them stands in the other at once.
 *
 * On a card it draws its own frame; in the panel the box around it does (`OneValue`).
 */
import { useLayoutEffect, useRef } from "react";
import type { ChangeEvent, CSSProperties, FocusEvent, KeyboardEvent } from "react";
import { findStep } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { EditorState, ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt, isNamePlace, shown } from "../../state/values.ts";
import type { Held } from "../../state/values.ts";
import { keyAt, renameKey } from "./pieces.ts";
import { isRefused } from "./RenamePlaces.tsx";
import { besideIn, entryOfSpot, focusAfter, focusedIn, isKept, isSpot, spotName, typingAt } from "./spots.ts";

export interface ValueInputProps {
  editor: CanvasEditor;
  ctx: Ctx;
  at: ValueAt;
  where: "card" | "panel";
  className?: string;
  style?: CSSProperties;
  placeholder?: string;
  /** What it is called for somebody who can not see it. */
  label?: string;
}

/** Whether Enter makes a new line here: what a model is told, a note, a whole piece of script. */
function hasLines(ctx: Ctx, { unfinished }: EditorState, { step: id, key }: ValueAt): boolean {
  if (key === "note" || key === "desc" || key === "code") return true;
  if (key !== "text") return false;
  const draft = unfinished.find((one) => one.id === id);
  const kind = draft ? draft.entry : findStep(ctx.script, id)?.kind;
  return kind === "think" || kind === "remember";
}

const placeholderOf = (held: Held): string => (isNamePlace(held) ? "A name" : held.type === "list" ? "A list" : held.type === "condition" ? "For example $count > 0" : held.plain ? "" : "Value");

export function ValueInput({ editor, ctx, at, where, className, style, placeholder, label }: ValueInputProps) {
  const state = useEditor(editor);
  const field = useRef<HTMLTextAreaElement>(null);
  const typing = typingAt(state, at);
  const isOwn = typing?.where === where;
  const isFresh = typing?.fresh === true;
  const name = spotName(at);
  const entry = entryOfSpot(at);
  const held = typing && heldAt({ ctx, unfinished: state.unfinished }, at);
  const text = !typing ? "" : entry === undefined ? typing.text : keyAt(typing.text, entry);

  // The cursor comes here when the field opens, and when it opens again with what now stands there.
  useLayoutEffect(() => {
    const input = field.current;
    if (!input || !isOwn || (focusedIn(input) === input && !isFresh)) return;
    if (focusedIn(input) !== input) input.focus({ preventScroll: where === "card" });
    if (isFresh) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }, [isOwn, isFresh, name, where]);

  // As high as what is in it.
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [text, typing !== null]);

  const lines = typing !== null && hasLines(ctx, state, at);
  /** Set by the key that asks for a new line, for the one line that comes from it. */
  const wantsLine = useRef(false);
  const isOpen = typing !== null;
  // The Enter that ends a Korean word can put a new line into the field, too. React has no event for that.
  useLayoutEffect(() => {
    const input = field.current;
    if (!input || lines) return;
    const stop = (event: InputEvent) => {
      if ((event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") && !wantsLine.current) event.preventDefault();
      wantsLine.current = false;
    };
    input.addEventListener("beforeinput", stop);
    return () => input.removeEventListener("beforeinput", stop);
  }, [lines, isOpen]);

  if (!typing) return null;
  const takesNames = held !== null && !held.plain && !held.written && !isNamePlace(held) && entry === undefined;

  const type = (typed: string) => editor.type(entry === undefined ? typed : renameKey(typing.was, entry, typed));

  const goOn = (input: HTMLTextAreaElement, by: 1 | -1) => {
    const isDraft = state.unfinished.some((one) => one.id === at.step);
    // In the panel the next value is the next one that one sees, also inside of a list or a condition.
    editor.take(undefined, by === -1 ? "stay" : "next", where === "panel" && !isDraft ? besideIn(input, by) : undefined);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // The key belongs to the word that is being composed. WebKit says so only with the number 229 at its end.
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      // The browser itself would go to the next button, and leaving the field saves half a word.
      if (event.key === "Tab") event.preventDefault();
      return;
    }
    const input = event.currentTarget;
    const { key, shiftKey, metaKey, ctrlKey, altKey } = event;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (key === "Enter") {
      const isLine = lines ? !(metaKey || ctrlKey) : (shiftKey || altKey) && held !== null && !isNamePlace(held) && entry === undefined;
      wantsLine.current = isLine;
      if (isLine) return event.stopPropagation();
      done();
      editor.take();
      focusAfter(editor, input, where);
    } else if (key === "Tab") {
      done();
      goOn(input, shiftKey ? -1 : 1);
      focusAfter(editor, input, where);
    } else if (key === "Escape") {
      done();
      editor.cancel();
      focusAfter(editor, input, where);
    } else if ((key === "ArrowDown" || key === "ArrowUp") && !shiftKey && !metaKey && !altKey) {
      if (lines || text.includes("\n") || entry !== undefined || editor.rows().length === 0) return event.stopPropagation();
      done();
      editor.moveRow(key === "ArrowDown" ? 1 : -1);
    } else if (key === "ArrowRight" && !shiftKey && !metaKey && !altKey && input.selectionStart === input.value.length) {
      // Behind the last letter the key has nothing else to do.
      const row = entry === undefined ? editor.rows()[typing.row] : undefined;
      if (row?.opens !== "shut") return;
      done();
      editor.openName(row.text);
    }
  };

  const onFocus = () => {
    if (typing.where !== where) editor.startTyping(at, where);
  };

  const onBlur = (event: FocusEvent<HTMLTextAreaElement>) => {
    const now = editor.get().typing;
    const to = event.relatedTarget as HTMLElement | null;
    if (!now || !isSpot(now.at, at) || now.where !== where) return;
    // Another window came to the front, or the same draft goes on in the other field.
    if (focusedIn(event.currentTarget) === event.currentTarget || isKept(to) || to?.dataset?.wfSpot === name) return;
    // "$" alone only asked for the names. As a value it would be the last result.
    if (now.text.trim() === "$" && now.was !== "$") editor.cancel();
    else editor.leave();
  };

  const onlyNames = !isFresh && /^\$[\w.]*$/.test(text.trim());
  return (
    <span className={["wf-value-input", `wf-value-input--${where}`, className].filter(Boolean).join(" ")} style={style}>
      <textarea
        ref={field} rows={1} className="wf-value-input__text" value={text} placeholder={placeholder ?? (held ? placeholderOf(held) : "")}
        aria-label={label ?? "Value"} aria-invalid={(held !== null && isRefused(ctx, state, typing, held)) || undefined}
        aria-activedescendant={typing.row >= 0 && entry === undefined ? `wf-value-row-${typing.row}` : undefined}
        data-wf-spot={name} data-wf-in={where} data-wf-typing={isOwn ? "" : undefined}
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) => type(event.target.value)} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onBlur}
      />
      {takesNames && (
        <button
          type="button" className="wf-value-dollar" title="Only names" aria-label="Only names" aria-pressed={onlyNames} tabIndex={-1} {...KEEP_FOCUS}
          onClick={() => type(text.trim() === "$" ? shown({ text: typing.was, plain: false }) : "$")}
        >$</button>
      )}
    </span>
  );
}

/** A press on it leaves the cursor in the field. */
export const KEEP_FOCUS = { onMouseDown: (event: { preventDefault(): void }) => event.preventDefault() };
