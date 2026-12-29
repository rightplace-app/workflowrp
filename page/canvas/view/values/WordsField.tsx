/**
 * Fields the model has no `Field` for: the note, the title and the description of a step, the words of a
 * heading, the name of a part and what it gets, and the condition of a way that is not there yet.
 */
import type { Field } from "../../model/fields.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt, isNamePlace } from "../../state/values.ts";
import { Icon } from "../Icon.tsx";
import { MadeName } from "./MadeName.tsx";
import { OneValue } from "./OneValue.tsx";
import { typingAt, unsavedAt } from "./spots.ts";
import { Label } from "./ValueField.tsx";

export interface WordsFieldProps {
  editor: CanvasEditor;
  ctx: Ctx;
  /** With a key of `ValueAt` such as `note`, `title`, `desc`, `text`, `name`, `param:0`. */
  at: ValueAt;
  label: string;
  /** The label is only read out: what stands above it says it already. */
  bare?: boolean;
  empty?: string;
  /** One line below it: where the words will show. */
  help?: string;
}

export function WordsField({ editor, ctx, at, label, bare = false, empty, help }: WordsFieldProps) {
  const { unfinished } = useEditor(editor);
  const held = heldAt({ ctx, unfinished }, at);
  const Value = held && isNamePlace(held) ? MadeName : OneValue;
  return <div className="wf-value-field">{!bare && <Label text={label} />}<Value editor={editor} ctx={ctx} at={at} label={label} empty={empty} />{help && <div className="wf-value-field__help">{help}</div>}</div>;
}

/** "Otherwise if" was chosen: its condition is asked for first. There is nothing to see until then, and nothing after it. */
export function NewWayField({ editor, ctx, step }: { editor: CanvasEditor; ctx: Ctx; step: string }) {
  const state = useEditor(editor);
  const at: ValueAt = { step, key: "elseif" };
  if (!typingAt(state, at) && !unsavedAt(state, at)) return null;
  return <WordsField editor={editor} ctx={ctx} at={at} label="Or this way when" />;
}

/** Values that hardly any step needs. Each has a button until somebody wants it, and a field from then on. */
export function RareFields({ editor, step, fields }: { editor: CanvasEditor; step: string; fields: readonly Field[] }) {
  if (fields.length === 0) return null;
  return (
    <div className="wf-value-rare">
      {fields.map(({ key, label, help }) => <button key={key} type="button" className="wf-value-add" title={help || undefined} onClick={() => editor.startTyping({ step, key }, "panel")}><Icon name="Plus" size={15} />{label}</button>)}
    </div>
  );
}
