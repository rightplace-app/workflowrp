/**
 * The form of a tool of an Applet: where it works, and the fields that its schema has. They stand in the script as one
 * object, and each has a key of its own here (`fieldKey`), so that it is typed, checked and taken away like every other
 * value of a step. Nothing here knows any Applet.
 */
import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@rightplace/ui";
import { asText } from "../../model/edit-text.ts";
import type { Field } from "../../model/fields.ts";
import type { Ctx } from "../../model/sentence.ts";
import { fieldKey, placeIn, startOf } from "../../model/tool-steps.ts";
import type { ToolField } from "../../model/tool-steps.ts";
import type { Expr } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { EditorState, ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { shown } from "../../state/values.ts";
import { Icon } from "../Icon.tsx";
import { kindOf } from "./kinds.ts";
import { Label } from "./ValueField.tsx";
import { OneValue } from "./OneValue.tsx";
import { addItem, partAt, removeRow } from "./pieces.ts";
import { Rows } from "./Rows.tsx";
import { typingAt, unsavedAt } from "./spots.ts";
import { waits, WAITS } from "./whole.ts";

/* ---------------------------------------------------------- the Resource */

export interface ResourceChoice { value: string; types: readonly string[]; label: string; onValue(id: string): void }
/** The page draws it: only there the Resources are known. Without it the id is typed. */
export const ResourceChoiceContext = createContext<((choice: ResourceChoice) => ReactNode) | null>(null);

/** One of the Resources, or a name that holds one. `children`: the field for what is typed. */
export function ResourceField({ editor, step, field, warnings, children }: { editor: CanvasEditor; step: string; field: Field; warnings?: ReactNode; children: ReactNode }) {
  const draw = useContext(ResourceChoiceContext);
  const state = useEditor(editor);
  /** The person wants to see the list. What stands in the script stays until something is chosen from it. */
  const [isChoosing, setChoosing] = useState(false);
  const at: ValueAt = { step, key: field.key };
  const isTyped = typingAt(state, at) !== null || unsavedAt(state, at) !== null;
  const kind = kindOf(field.text);
  // The fields stand where the Resource belongs: it goes in front of them.
  const isInFront = kind === "object";
  const isPicker = !isTyped && (isChoosing || kind === null || kind === "text" || isInFront);
  if (!draw) return children;
  const choose = (id: string) => {
    if (id === "") return;
    setChoosing(false);
    isInFront ? editor.addValue(step, 0, asText(id)) : editor.setValue(step, field.key, asText(id));
  };
  return (
    <>
      {isPicker ? <div className="wf-value-field"><Label text={field.label} help={field.help} />{draw({ value: kind === "text" ? shown({ text: field.text, plain: false }) : "", types: field.resource ?? [], label: field.label, onValue: choose })}{warnings}</div> : children}
      {!isTyped && !isInFront && (
        <div className="wf-tool__other">
          {!isPicker ? <button type="button" className="wf-value-link" onClick={() => setChoosing(true)}>Choose a Resource</button>
            : isChoosing && kind !== null && kind !== "text" ? <button type="button" className="wf-value-link" onClick={() => setChoosing(false)}>Keep {field.text}</button>
            : <button type="button" className="wf-value-link" onClick={() => editor.startTyping(at, "panel") && editor.type("$")}>Take it from a name</button>}
        </div>
      )}
    </>
  );
}

/** The kinds of Resources the installed Applets have: "docs" of Docs. */
export const ResourceKindsContext = createContext<readonly { type: string; name: string }[]>([]);

/** What the person chooses with an approval: nothing, or a Resource of one kind. */
export function KindOfResource({ editor, step, field, children }: { editor: CanvasEditor; step: string; field: Field; children: ReactNode }) {
  const kinds = useContext(ResourceKindsContext);
  const state = useEditor(editor);
  const at: ValueAt = { step, key: field.key };
  if (kinds.length === 0 || typingAt(state, at) || unsavedAt(state, at)) return children;
  const now = field.text === "" ? "" : shown({ text: field.text, plain: false });
  const choose = (type: string | null) => (type === null ? editor.setValue(step, field.key, null) : editor.setValue(step, field.key, asText(type)));
  return (
    <div className="wf-value-field">
      <Label text={field.label} help={field.help} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="wf-agent" aria-label={`${field.label}: ${now || "nothing"}`}><span className="wf-agent__name">{now === "" ? <span className="wf-value-quiet">Nothing</span> : (kinds.find((one) => one.type === now)?.name ?? now)}</span><Icon name="ChevronDown" size={14} /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="wf-menu">
          <DropdownMenuItem className="wf-menu__row" role="menuitemradio" aria-checked={now === ""} onSelect={() => now !== "" && choose(null)}>Nothing</DropdownMenuItem>
          <DropdownMenuSeparator />
          {kinds.map(({ type, name }) => <DropdownMenuItem key={type} className="wf-menu__row" role="menuitemradio" aria-checked={type === now} onSelect={() => choose(type)}>{name}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/* ------------------------------------------------------------ the fields */

interface Place { editor: CanvasEditor; ctx: Ctx; step: string; /** The slot with the object. */ slot: string; /** The text of the whole of it; "" when nothing is there. */ whole: string }

/** More that may stay empty than this is not shown before one asks for it. */
const QUIET_AT_ONCE = 3;

/** Whether something typed below this place is not saved. A row that moves or goes away would leave it at another one. */
const isHeldBelow = ({ unsaved }: Pick<EditorState, "unsaved">, step: string, key: string): boolean => unsaved.some((one) => one.at.step === step && one.at.key.startsWith(`${key}.`));

/** The fields of one object. `names`: the way to it from the whole. */
export function ToolFields({ names, fields, ...place }: Place & { names: readonly string[]; fields: readonly ToolField[] }) {
  const { editor, whole } = place;
  const state = useEditor(editor);
  const [isAll, setAll] = useState(false);
  const path = placeIn(whole === "" ? "{}" : whole, names);
  const here = path && partAt(whole === "" ? "{}" : whole, path);
  const entries = here?.type === "object" ? here.entries : [];
  const valueOf = (name: string) => entries.find((entry) => entry.key === name)?.value;
  const isOpen = (name: string) => [state.typing, ...state.unsaved].some((one) => one?.at.step === place.step && one.at.key === fieldKey(place.slot, [...names, name]));
  const quiet = fields.filter((field) => !field.required && !valueOf(field.name) && !isOpen(field.name));
  const hidden = isAll || quiet.length <= QUIET_AT_ONCE ? [] : quiet;
  const strange = entries.filter((entry) => !fields.some((field) => field.name === entry.key));
  return (
    <div className="wf-tool">
      {fields.filter((field) => !hidden.includes(field)).map((field) => <OneField key={field.name} {...place} names={[...names, field.name]} value={valueOf(field.name)} field={field} label={field.label} />)}
      {strange.map((entry, index) => <OneField key={`${index} ${entry.key}`} {...place} names={[...names, entry.key]} value={entry.value} label={entry.key} aside="This tool does not know it" />)}
      {hidden.length > 0 && <button type="button" className="wf-value-add" title={hidden.map((field) => field.label).join(", ")} onClick={() => setAll(true)}><Icon name="Plus" size={15} />{hidden.length} more fields</button>}
    </div>
  );
}

/** A value in the form that fits to it: one line, the fields of an object, the items of a list, or free rows. */
function OneField({ names, value, field, label, aside, ...place }: Place & { names: readonly string[]; value?: Expr; field?: ToolField; label: string; aside?: string }) {
  const { editor, ctx, step, slot, whole } = place;
  const state = useEditor(editor);
  const at: ValueAt = { step, key: fieldKey(slot, names) };
  const isText = typingAt(state, at) !== null || unsavedAt(state, at) !== null;
  const isStuck = waits(state, step, slot) || isHeldBelow(state, step, at.key);
  const set = (text: string | null) => {
    editor.leave();
    if (!editor.get().typing) editor.setValue(step, at.key, text);
  };
  const head = <Label text={label} help={field?.help} aside={aside ?? (!value && !field?.required ? "may stay empty" : "")} />;
  const x = value && <button type="button" className="wf-value-x" title={isStuck ? WAITS : "Remove"} aria-label={`Remove ${label}`} aria-disabled={isStuck || undefined} onClick={() => isStuck || set(null)}><Icon name="X" size={14} /></button>;
  const fromName = <button type="button" className="wf-value-link" onClick={() => editor.startTyping(at, "panel") && editor.type("$")}>Take it from a name</button>;

  if (!isText && value?.type === "object" && field?.fields) return <div className="wf-value-field">{head}<div className="wf-tool__inside"><ToolFields {...place} names={names} fields={field.fields} />{x}</div></div>;
  if (!isText && value?.type === "list" && field?.item?.fields) return <div className="wf-value-field">{head}<Items {...place} names={names} items={value.items} item={field.item} x={x} /></div>;
  if (!isText && (value?.type === "object" || value?.type === "list")) {
    return (
      <div className="wf-value-field">
        {head}
        <Rows editor={editor} ctx={ctx} step={step} field={slot} whole={whole} path={placeIn(whole, names) ?? []} label={label} />
        <div className="wf-value-after">
          <button type="button" className="wf-value-link" onClick={() => editor.startTyping(at, "panel")}>Edit as text</button>
          <button type="button" className="wf-value-link" aria-disabled={isStuck || undefined} title={isStuck ? WAITS : undefined} onClick={() => isStuck || set(null)}>Remove it</button>
        </div>
      </div>
    );
  }
  if (!isText && !value && (field?.type === "list" || field?.fields)) {
    return (
      <div className="wf-value-field">
        {head}
        <div className="wf-tool__begin">
          <button type="button" className="wf-value-add" onClick={() => set(field.fields ? "{}" : `[${field.item?.fields ? "{}" : startOf(field.item)}]`)}><Icon name="Plus" size={15} />{field.fields ? "Fill in" : "Add item"}</button>
          {fromName}
        </div>
      </div>
    );
  }
  return (
    <div className="wf-value-field">
      {head}
      <div className="wf-value-many__row">
        <div className={`wf-value-many__value${field?.required && !value ? " wf-tool__missing" : ""}`}><OneValue editor={editor} ctx={ctx} at={at} label={label} placeholder={label} empty={emptyOf(field)} /></div>
        {!isText && x}
      </div>
    </div>
  );
}

const emptyOf = (field: ToolField | undefined): string => (field?.choices ? "Choose" : field?.type === "number" ? "A number, or a name" : field?.type === "flag" ? "Yes or no" : "A text, or a name such as $text");

/** The items of a list of objects: each with all its fields. */
function Items({ names, items, item, x, ...place }: Place & { names: readonly string[]; items: readonly Expr[]; item: ToolField; x: ReactNode }) {
  const { editor, step, slot, whole } = place;
  const state = useEditor(editor);
  const key = fieldKey(slot, names);
  const isStuck = waits(state, step, slot) || isHeldBelow(state, step, key);
  const write = (run: (path: number[]) => string | null) => {
    editor.leave();
    const path = placeIn(whole, names);
    const next = path && !editor.get().typing && !isStuck ? run(path) : null;
    if (next !== null) editor.setValue(step, slot, next);
  };
  return (
    <div className="wf-tool__items">
      {items.map((value, index) => (
        <div key={index} className="wf-tool__item">
          <div className="wf-tool__item-head"><span>{index + 1}</span><button type="button" className="wf-value-x" title={isStuck ? WAITS : "Remove"} aria-label={`Remove item ${index + 1}`} aria-disabled={isStuck || undefined} onClick={() => write((path) => removeRow(whole, path, index))}><Icon name="X" size={14} /></button></div>
          {value.type === "object" ? <ToolFields {...place} names={[...names, String(index)]} fields={item.fields!} /> : <OneValue editor={editor} ctx={place.ctx} at={{ step, key: fieldKey(slot, [...names, String(index)]) }} label={`${index + 1}`} />}
        </div>
      ))}
      <div className="wf-tool__foot">
        <button type="button" className="wf-value-add" aria-disabled={isStuck || undefined} title={isStuck ? WAITS : undefined} onClick={() => write((path) => addItem(whole, path, "{}"))}><Icon name="Plus" size={15} />Add item</button>
        {x}
      </div>
    </div>
  );
}
