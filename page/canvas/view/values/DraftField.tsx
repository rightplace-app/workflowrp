/**
 * A field of a step that is not in the script yet. It is the same field, with less to press: a list and an
 * object are typed as text until the step is there. As soon as nothing is missing the step comes into the
 * script, and has all rows.
 */
import { isMissing } from "../../model/fields.ts";
import type { Field } from "../../model/fields.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { Unfinished, ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { Icon } from "../Icon.tsx";
import { AskField } from "./AskFields.tsx";
import { treeOf } from "./condition.ts";
import { Condition } from "./Condition.tsx";
import { OneValue } from "./OneValue.tsx";
import { asideOf, emptyWords, Label } from "./ValueField.tsx";
import { typingAt, unsavedAt } from "./spots.ts";
import { KindOfResource, ResourceField } from "./ToolFields.tsx";

export interface DraftFieldsProps { editor: CanvasEditor; ctx: Ctx; unfinished: Unfinished; fields: readonly Field[] }

/** All fields of the step. As in the form of a finished one, any number of values stand under one heading. */
export function DraftFields({ editor, ctx, unfinished, fields }: DraftFieldsProps) {
  const many = fields.filter((field) => field.many);
  const isAsk = unfinished.entry === "ask";
  return fields.map((field) => {
    if (field.many && field !== many[0]) return null;
    const own = field.many ? many : [field];
    const isPrompt = isAsk && field.key === "question";
    const typed = (
      <div key={field.key} className={isPrompt ? "wf-value-field wf-value-field--prompt" : "wf-value-field"}>
        {/* What is still missing is said once, above all fields, and its box is dashed. */}
        <Label text={field.label} help={field.help} aside={isPrompt ? "" : asideOf(field)} />
        <div className="wf-value-many">{own.map((one, index) => <DraftRow key={one.key} editor={editor} ctx={ctx} unfinished={unfinished} field={one} name={own.length > 1 ? `${one.label} ${index + 1}` : one.label} />)}</div>
      </div>
    );
    if (field.resource) return <ResourceField key={field.key} editor={editor} step={unfinished.id} field={field}>{typed}</ResourceField>;
    if (unfinished.entry === "approve" && field.key === "choose") return <KindOfResource key={field.key} editor={editor} step={unfinished.id} field={field}>{typed}</KindOfResource>;
    if (!isAsk) return typed;
    return (
      <AskField key={field.key} editor={editor} step={unfinished.id} field={field} form={{ as: unfinished.values.as ?? "", like: unfinished.values.like ?? "" }}>
        {typed}
      </AskField>
    );
  });
}

function DraftRow({ editor, ctx, unfinished, field, name }: Omit<DraftFieldsProps, "fields"> & { field: Field; name: string }) {
  const state = useEditor(editor);
  const at: ValueAt = { step: unfinished.id, key: field.key };
  const canGo = field.many && field.removable && field.text !== "";
  // Typed as one text it is one field, as for a step of the script.
  const isWhole = typingAt(state, at) !== null || unsavedAt(state, at) !== null;
  if (field.type === "condition" && !isWhole && treeOf(field.text)) return <Condition editor={editor} ctx={ctx} step={unfinished.id} field={field.key} text={field.text} isNew />;
  return (
    <div className={isMissing(field) && !typingAt(state, at) ? "wf-value-many__row is-missing" : "wf-value-many__row"}>
      <div className="wf-value-many__value"><OneValue editor={editor} ctx={ctx} at={at} label={name} empty={emptyWords(field)} placeholder={field.type === "condition" ? undefined : (field.hint ?? (field.many ? "Value" : field.label))} /></div>
      {canGo && <button type="button" className="wf-value-x" title="Remove this value" aria-label={`Remove ${name}`} onClick={() => editor.setValue(unfinished.id, field.key, null)}><Icon name="X" size={14} /></button>}
    </div>
  );
}
