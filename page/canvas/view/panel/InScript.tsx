/** The step as the script has it, with the way to change that line itself. */
import { Fragment, useMemo, useState } from "react";
import { lineAt } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Span, Step } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { EditorState } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { isMac } from "../canvas/keys.ts";
import { WordsField } from "../values/WordsField.tsx";
import { typingAt, unsavedAt } from "../values/spots.ts";
import { around, groups, markFrom, ownLines, paint, spanOf } from "./paint.ts";
import type { Mark } from "./paint.ts";
import { Section } from "./Section.tsx";

/** In a field for script Enter is a new line, so the key that saves has to be told, and that the other one does more. */
export const HOW_TO_SAVE = `Tab saves it, Escape leaves it as it was. ${isMac ? "⌘ Enter" : "Ctrl + Enter"} saves it and runs the workflow.`;

/** More lines than this are only counted. */
const MOST = 14;
const AROUND = 2;

/** The value with the cursor, and what will stand there when one leaves the field now. */
function markOf(editor: CanvasEditor, { typing }: EditorState, step: Step): Mark | null {
  if (typing?.at.step !== step.id || typing.outside) return null;
  const preview = editor.preview();
  const span = spanOf(step, typing.at.key, typing.at.path);
  // The lines for a model are typed without the blanks they have in the script.
  const isLines = step.end !== null && typing.at.key === "text";
  if (span && !isLines) return { span, text: preview ? preview.text : editor.get().script.text.slice(span.from, span.to) };
  return (preview && markFrom(editor.get().script, ownLines(step), preview.splices)) ?? (span && { span, text: editor.get().script.text.slice(span.from, span.to) });
}

export function InScript({ editor, ctx, step, onOpenCode }: { editor: CanvasEditor; ctx: Ctx; step: Step; onOpenCode?(line: number): void }) {
  const state = useEditor(editor);
  const [isWide, setWide] = useState(false);
  const at = { step: step.id, key: "code" };
  const isOpen = step.kind !== "code" && (typingAt(state, at) !== null || unsavedAt(state, at) !== null);
  const isMany = step.text.to > step.head.to;
  return (
    <Section title="In the script" aside={onOpenCode && <button type="button" className="wf-link wf-panel__open" onClick={() => onOpenCode(lineAt(ctx.script, step.text.from))}>Open in Code</button>}>
      {isOpen
        ? <WordsField editor={editor} ctx={ctx} at={at} label={isMany ? "These lines" : "This line"} bare help={HOW_TO_SAVE} />
        : <Lines ctx={ctx} own={ownLines(step)} mark={markOf(editor, state, step)} isWide={isWide} onWide={() => setWide(!isWide)} />}
      {/* What changes the line stands below it when one looks closer. */}
      {!isOpen && isWide && (
        <div className="wf-panel__after">
          {step.kind !== "code" && <button type="button" className="wf-link" onClick={() => editor.startTyping(at, "panel")}>{isMany ? "Edit these lines" : "Edit this line"}</button>}
          <span className="wf-panel__space" />
          {onOpenCode && <span className="wf-panel__keys" title="Shows the code beside the steps, and hides it"><kbd>{isMac ? "⌘" : "Ctrl"}</kbd><kbd>E</kbd></span>}
        </div>
      )}
    </Section>
  );
}

/** Pressing the lines shows those above and below them, too. */
export function Lines({ ctx: { script }, own, mark = null, isWide, onWide }: { ctx: Ctx; own: Span; mark?: Mark | null; isWide: boolean; onWide(): void }) {
  const [from, to, text] = [mark?.span.from, mark?.span.to, mark?.text];
  const shown = useMemo(() => {
    const range = isWide ? around(script, own, AROUND) : own;
    const lines = paint(script, range, from === undefined || to === undefined || text === undefined ? null : { span: { from, to }, text });
    const above = isWide ? paint(script, { from: range.from, to: own.from }).length - 1 : 0;
    const count = paint(script, own).length;
    return { lines, isOwn: (index: number) => index >= above && index < above + count };
  }, [script, own.from, own.to, isWide, from, to, text]);
  const rest = shown.lines.length - MOST - (isWide ? 2 * AROUND : 0);
  return (
    <button type="button" className="wf-panel__code" aria-expanded={isWide} title={isWide ? "Show only the lines of this step" : "Show the lines above and below, too"} onClick={onWide}>
      {shown.lines.slice(0, rest > 0 ? shown.lines.length - rest : undefined).map(({ number, indent, pieces }, index) => (
        <span key={number} className={isWide && shown.isOwn(index) ? "wf-panel__line is-own" : "wf-panel__line"}>
          <span className="wf-panel__line-number">{number}</span>
          <span className="wf-panel__line-text" style={{ paddingLeft: Math.min(indent * 5, 80) }}>
            {/* One frame around the whole value, not one around each of its pieces. */}
            {groups(pieces).map((group, at) => {
              const words = group.map((piece, place) => <span key={place} className={piece.kind ? `wf-panel__code-${piece.kind}` : undefined}>{piece.text}</span>);
              return group[0].marked ? <mark key={at}>{words}</mark> : <Fragment key={at}>{words}</Fragment>;
            })}
          </span>
        </span>
      ))}
      {rest > 0 && <span className="wf-panel__line"><span className="wf-panel__line-number" /><span className="wf-panel__code-quiet">+{rest} {rest === 1 ? "line" : "lines"}</span></span>}
    </button>
  );
}
