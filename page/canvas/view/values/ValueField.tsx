/**
 * One whole field of the panel, for a `Field` of `model/fields.ts`: what it is called, its value in the
 * form that fits to it, why it is not saved, and what may be wrong with it.
 *
 * The form follows what stands in the script, not a setting: a list is shown as rows because it is a
 * list there. "Edit as text" opens the whole value as it is written, and closes with it.
 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import { entryOf } from "../../model/catalog.ts";
import { fieldsOf, problemsOf } from "../../model/fields.ts";
import type { Field } from "../../model/fields.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { ToolField } from "../../model/tool-steps.ts";
import type { Step } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt } from "../../state/values.ts";
import { Icon } from "../Icon.tsx";
import { AskField } from "./AskFields.tsx";
import { treeOf } from "./condition.ts";
import { Condition } from "./Condition.tsx";
import { Grip } from "./Grip.tsx";
import { KIND_ICONS } from "./icons.ts";
import { KindButton } from "./KindButton.tsx";
import { KIND_NAMES, kindOf, kindOfTyped, shownText } from "./kinds.ts";
import { MadeName } from "./MadeName.tsx";
import { Message } from "./Message.tsx";
import { kindAt, OneValue } from "./OneValue.tsx";
import { partAt } from "./pieces.ts";
import { countOf, Rows } from "./Rows.tsx";
import { focusRows, typingAt, unsavedAt } from "./spots.ts";
import { KindOfResource, ResourceField, ToolFields } from "./ToolFields.tsx";
import { waits, WAITS } from "./whole.ts";

export interface ValueFieldProps { editor: CanvasEditor; ctx: Ctx; step: Step; field: Field }

/** Fields that stand together ("Values") are drawn by the first of them. The others are empty, and take no room. */
export function ValueField({ editor, ctx, step, field }: ValueFieldProps) {
  const all = useMemo(() => fieldsOf(step, ctx), [step, ctx]);
  if (!field.many) return <Single editor={editor} ctx={ctx} step={step} field={field} />;
  const many = all.filter((one) => one.many);
  return many[0]?.key === field.key ? <Many editor={editor} ctx={ctx} step={step} fields={many} /> : null;
}

/** What an empty field says: what is taken without it, or how it could look. */
export function emptyWords(field: Field): string {
  if (field.default) return `${shownText(field.default)}, when it stays empty`;
  if (field.hint) return field.hint;
  if (field.type === "name") return field.proposed ? `Type a name, for example ${field.proposed.slice(1)}` : "Type a name";
  if (field.example) return `For example ${field.key === "text" ? field.example : shownText(field.example)}`;
  return field.type === "list" ? "A list" : "Value";
}

/** At the right of the label, in few words. */
export function asideOf(field: Field): string {
  if (!field.required && field.text === "" && field.type !== "name") return "may stay empty";
  // "$name" would be sent as these letters here.
  return field.written ? (field.type === "list" ? "texts only" : "text only") : "";
}

const isWholeText = (editor: CanvasEditor, at: ValueAt): boolean => typingAt(editor.get(), at) !== null || unsavedAt(editor.get(), at) !== null;

function Single(props: ValueFieldProps) {
  const { editor, ctx, step, field } = props;
  useEditor(editor);
  const warnings = useMemo(() => problemsOf(step, ctx).filter((one) => one.key === field.key).map(({ text }) => <Message key={text} kind="warn">{withEnd(text)}</Message>), [step, ctx, field.key]);
  const tool = step.kind === "call" ? entryOf(ctx.catalog, step)?.tool : undefined;
  const isObject = field.text.trim() === "" || partAt(field.text, [])?.type === "object";
  if (tool && field.key === tool.fieldsKey && isObject && !isWholeText(editor, { step: step.id, key: field.key })) return <ToolForm editor={editor} ctx={ctx} step={step.id} field={field} fields={tool.fields} />;
  if (field.resource) return <ResourceField editor={editor} step={step.id} field={field} warnings={warnings}><OneField {...props} /></ResourceField>;
  if (step.kind === "approve" && field.key === "choose") return <KindOfResource editor={editor} step={step.id} field={field}><OneField {...props} /></KindOfResource>;
  if (step.kind !== "ask") return <OneField {...props} />;
  const written = (key: string): string => {
    const slot = step.slots.find((one) => one.key === key);
    return slot ? ctx.script.text.slice(slot.span.from, slot.span.to) : "";
  };
  return <AskField editor={editor} step={step.id} field={field} form={{ as: written("as"), like: written("like") }} warnings={warnings}><OneField {...props} /></AskField>;
}

/** All fields of a tool, and the way to write them at once. */
function ToolForm({ editor, ctx, step, field, fields }: { editor: CanvasEditor; ctx: Ctx; step: string; field: Field; fields: readonly ToolField[] }) {
  return (
    <div className="wf-value-field">
      <ToolFields editor={editor} ctx={ctx} step={step} slot={field.key} whole={field.text.trim()} names={[]} fields={fields} />
      <div className="wf-value-after"><button type="button" className="wf-value-link" onClick={() => editor.startTyping({ step, key: field.key }, "panel")}>{field.text === "" ? "Write all fields as text" : "Edit as text"}</button></div>
    </div>
  );
}

function OneField({ editor, ctx, step, field }: ValueFieldProps) {
  const { typing } = useEditor(editor);
  const at: ValueAt = { step: step.id, key: field.key };
  const problems = useMemo(() => problemsOf(step, ctx).filter((one) => one.key === field.key), [step, ctx, field.key]);
  const isTyping = typing !== null && typing.at.step === step.id && typing.at.key === field.key;
  // A prompt takes names, and an agent is chosen: neither is a text that somebody could get wrong.
  const label = <Label text={field.label} help={field.help} aside={step.kind === "ask" ? "" : asideOf(field)} />;
  const isEmpty = field.text.trim() === "";
  const warnings = isTyping ? null : problems.map(({ text }) => <Message key={text} kind="warn">{withEnd(text)}</Message>);

  if (field.type === "name") return <div className="wf-value-field">{label}<MadeName editor={editor} ctx={ctx} at={at} label={field.label} empty={emptyWords(field)} />{warnings}</div>;

  if (field.type === "condition" && !isEmpty) {
    const tree = treeOf(field.text);
    // The value of a condition such as `$ready` is the whole condition: it has the same place as its text.
    const isRow = tree?.kind === "test" && tree.left.path.length === 0;
    if (tree && (isRow || !isWholeText(editor, at))) return <div className="wf-value-field">{label}<Condition editor={editor} ctx={ctx} step={step.id} field={field.key} text={field.text} />{warnings}</div>;
  }

  const whole = partAt(field.text, []);
  const rows = whole && (whole.type === "list" || whole.type === "object") && !isWholeText(editor, at) ? whole : null;
  if (rows) {
    const name = rows.type === "list" ? "List" : "Object";
    const count = rows.type === "list" ? rows.items.length : rows.entries.length;
    const said = <><Icon name={KIND_ICONS[rows.type]} size={14} />{count === 0 ? `${name}, empty` : `${name}, ${rows.type === "list" ? (count === 1 ? "1 item" : `${count} items`) : countOf(rows)}`}</>;
    return (
      <div className="wf-value-field">
        <Label text={field.label} help={field.help} aside={field.written ? asideOf(field) : <KindButton editor={editor} ctx={ctx} at={at} kind={rows.type}>{said}</KindButton>} />
        <Rows editor={editor} ctx={ctx} step={step.id} field={field.key} whole={field.text} path={[]} label={field.label} written={field.written} />
        <div className="wf-value-after">
          <button type="button" className="wf-value-link" onClick={() => editor.startTyping(at, "panel")}>Edit as text</button>
          {field.removable && <button type="button" className="wf-value-link" onClick={() => editor.setValue(step.id, field.key, null)}>Remove it</button>}
        </div>
        {warnings}
      </div>
    );
  }
  // The letters of a formula need the whole field. It stays so while one types, whatever that becomes: they would jump to the side.
  const unsaved = unsavedAt(editor.get(), at);
  const held = heldAt({ ctx, unfinished: editor.get().unfinished }, at);
  const isFormula = held !== null && !field.written && (kindOf(field.text) === "formula" || (unsaved !== null && kindOfTyped(unsaved.text, unsaved.why) === "formula"));
  const kind = isFormula ? kindAt(editor, at, held) : null;
  return (
    <div className={step.kind === "ask" && field.key === "question" ? "wf-value-field wf-value-field--prompt" : "wf-value-field"}>
      {isFormula ? <Label text={field.label} help={field.help} aside={<KindButton editor={editor} ctx={ctx} at={at} kind={kind}><Icon name={kind === null ? "Pencil" : KIND_ICONS[kind]} size={14} />{kind === null ? "Empty" : KIND_NAMES[kind]}</KindButton>} /> : label}
      <OneValue editor={editor} ctx={ctx} at={at} label={field.label} empty={emptyWords(field)} placeholder={field.type === "condition" ? undefined : field.label} kindAbove={isFormula} />
      {warnings}
    </div>
  );
}

/** Any number of values under one heading. They can be moved when their order counts, and go down to the smallest number. */
function Many({ editor, ctx, step, fields }: { editor: CanvasEditor; ctx: Ctx; step: Step; fields: Field[] }) {
  const state = useEditor(editor);
  const problems = useMemo(() => problemsOf(step, ctx).filter((one) => fields.some((field) => field.key === one.key)), [step, ctx, fields]);
  const isMovable = fields.some((field) => field.movable);
  const last: ValueAt = { step: step.id, key: `arg:${fields.length}` };
  const isMore = typingAt(state, last) !== null || unsavedAt(state, last) !== null;
  // One of them is still empty: that is the one to fill in, there is no place behind it yet.
  const empty = fields.find((field) => field.text.trim() === "");
  // What could not be saved belongs to its place. It must not stand at another value because that one moved.
  const stuck = state.unsaved.filter((one) => one.at.step === step.id && one.at.key.startsWith("arg:")).map((one) => one.at.key);
  const canGo = (key: string) => stuck.every((one) => one === key);
  const remove = (key: string) => {
    editor.leave();
    if (editor.get().typing || !canGo(key)) return;
    if (stuck.includes(key) && editor.startTyping({ step: step.id, key }, "panel")) editor.cancel();
    editor.removeValue(step.id, key);
  };
  const move = (from: number, to: number) => {
    editor.leave();
    if (!editor.get().typing) editor.moveValue(step.id, from, to);
  };

  return (
    <div className="wf-value-field">
      <Label text={fields[0].label} help={fields[0].help} aside={fields.length === 1 ? asideOf(fields[0]) : ""} />
      <div className="wf-value-many" data-wf-rows="">
        {fields.map((field, index) => (
          <div key={field.key} className={isMovable ? "wf-value-many__row is-movable" : "wf-value-many__row"} data-wf-row="">
            {isMovable && <Grip label={`Move value ${index + 1}`} index={index} count={fields.length} disabled={stuck.length > 0} title={stuck.length > 0 ? WAITS : undefined} onMove={move} />}
            <div className="wf-value-many__value"><Part editor={editor} ctx={ctx} step={step} field={field} label={fields.length > 1 ? `${field.label} ${index + 1}` : field.label} /></div>
            {field.removable && <button type="button" className="wf-value-x" title={canGo(field.key) ? "Remove this value" : WAITS} aria-label={`Remove value ${index + 1}`} aria-disabled={!canGo(field.key) || undefined} onClick={(event) => {
              focusRows(event.currentTarget, { step: step.id, key: fields[Math.max(0, Math.min(index, fields.length - 2))].key });
              remove(field.key);
            }}><Icon name="X" size={14} /></button>}
          </div>
        ))}
        {isMore && <div className={isMovable ? "wf-value-many__row is-movable" : "wf-value-many__row"}>{isMovable && <span className="wf-value-grip" />}<div className="wf-value-many__value"><OneValue editor={editor} ctx={ctx} at={last} label={`${fields[0].label} ${fields.length + 1}`} /></div></div>}
      </div>
      {!isMore && <button type="button" className="wf-value-add wf-value-many__add" onClick={() => editor.startTyping(empty ? { step: step.id, key: empty.key } : last, "panel")}><Icon name="Plus" size={15} />Add a value</button>}
      {!state.typing && problems.map(({ key, text }) => <Message key={key + text} kind="warn">{withEnd(text)}</Message>)}
    </div>
  );
}

/** One of many values. A list or an object among them has rows, too, below its own line. */
function Part({ editor, ctx, step, field, label }: ValueFieldProps & { label: string }) {
  const state = useEditor(editor);
  const at: ValueAt = { step: step.id, key: field.key };
  const whole = partAt(field.text, []);
  if (!whole || (whole.type !== "list" && whole.type !== "object") || typingAt(state, at) || unsavedAt(state, at)) return <OneValue editor={editor} ctx={ctx} at={at} label={label} empty={emptyWords(field)} />;
  return (
    <div className="wf-value-many__rows">
      <div className="wf-value-many__head">
        <KindButton editor={editor} ctx={ctx} at={at} kind={kindOf(field.text)}><Icon name={KIND_ICONS[whole.type]} size={14} />{whole.type === "list" ? "List" : "Object"}, {countOf(whole)}</KindButton>
        <span className="wf-value-space" />
        <button type="button" className="wf-value-link" aria-disabled={waits(state, step.id, field.key) || undefined} onClick={() => waits(state, step.id, field.key) || editor.startTyping(at, "panel")}>Edit as text</button>
      </div>
      <Rows editor={editor} ctx={ctx} step={step.id} field={field.key} whole={field.text} path={[]} label={label} />
    </div>
  );
}

/** A label of so many letters may be cut. */
const LONG_LABEL = 24;

export function Label({ text, help, aside }: { text: string; help?: string; aside?: ReactNode }) {
  return <div className="wf-value-field__label"><span className="wf-value-cut" title={[text.length > LONG_LABEL ? text : "", help].filter(Boolean).join("\n") || undefined}>{text}</span><span className="wf-value-space" />{aside ? <span className="wf-value-field__aside">{aside}</span> : null}</div>;
}

/** "Needs a list" stands alone here, so it gets its end. */
const withEnd = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);
