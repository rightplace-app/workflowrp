/**
 * A list or an object as rows. One row for each item or entry; what stands inside of one is set in below
 * it. Each value is typed at its own place, so everything else in the list stays as it is written.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { asText, childrenOf } from "../../model/edit.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Expr } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditor } from "../../state/use-editor.ts";
import { Icon } from "../Icon.tsx";
import { Grip } from "./Grip.tsx";
import { kindOf } from "./kinds.ts";
import { Message } from "./Message.tsx";
import { OneValue } from "./OneValue.tsx";
import { addEntry, addItem, freeKey, isWorkedOut, keyAt, moveRow, partAt, removeRow, textAt } from "./pieces.ts";
import type { Path } from "./pieces.ts";
import { focusRows, spotName, typingAt, unsavedAt } from "./spots.ts";
import type { Spot } from "./spots.ts";
import { ValueInput } from "./ValueInput.tsx";
import { change, waits, WAITS } from "./whole.ts";

export interface RowsProps {
  editor: CanvasEditor;
  ctx: Ctx;
  step: string;
  field: string;
  /** The text of the whole value, and the list or object in it that is shown here. */
  whole: string;
  path: Path;
  label: string;
  /** Only what is written in quotes can stand in it: no names, no other kinds. */
  written?: boolean;
}

/** A list can be as long as a file. More rows come when one asks for them. */
const AT_ONCE = 50;

/** "list of 2", "3 entries". */
export function countOf(expr: Expr): string {
  if (expr.type === "list") return expr.items.length === 0 ? "empty list" : `list of ${expr.items.length}`;
  const count = expr.type === "object" ? expr.entries.length : 0;
  return count === 0 ? "no entries" : count === 1 ? "1 entry" : `${count} entries`;
}

/** What a new item begins with: a number in a list of numbers, else a text. */
function firstText(rows: Expr): string {
  const last = rows.type === "list" ? rows.items.at(-1) : undefined;
  return last?.type === "number" ? "0" : last?.type === "flag" ? "false" : asText("");
}

export function Rows({ editor, ctx, step, field, whole, path, label, written }: RowsProps) {
  const state = useEditor(editor);
  const [shown, setShown] = useState(AT_ONCE);
  const rows = partAt(whole, path);
  if (rows?.type !== "list" && rows?.type !== "object") return null;
  const isList = rows.type === "list";
  const values = childrenOf(rows);
  const isStuck = waits(state, step, field);
  const write = (run: (now: string) => string | null, own?: Path) => change(editor, step, field, run, own);
  const at = (rest: readonly number[]): number[] => [...path, ...rest];

  const add = () => {
    const count = values.length;
    const next = write((now) => {
      const here = partAt(now, path);
      return !here ? null : isList ? addItem(now, path, firstText(here)) : addEntry(now, path, freeKey(here), asText(""));
    });
    if (next === null) return;
    setShown((now) => Math.max(now, count + 1));
    const spot: Spot = isList ? { step, key: field, path: at([count]) } : { step, key: field, ...(path.length > 0 ? { path: [...path] } : {}), entry: count };
    editor.startTyping(spot, "panel", true);
  };

  return (
    <div className={path.length > 0 ? "wf-value-rows wf-value-rows--inside" : "wf-value-rows"} data-wf-rows="">
      {values.slice(0, shown).map((value, index) => (
        <Row
          key={index} editor={editor} ctx={ctx} step={step} field={field} whole={whole} path={at([index])} written={written} label={isList ? `${label}, ${index + 1}` : `${label}, ${rows.type === "object" ? rows.entries[index].key : ""}`} value={value}
          name={isList
            ? <><Grip label={`Move item ${index + 1}`} index={index} count={values.length} disabled={isStuck} title={isStuck ? WAITS : undefined} onMove={(from, to) => void write((now) => moveRow(now, path, from, to))} /><span className="wf-value-row__number">{index + 1}</span></>
            : <EntryName editor={editor} ctx={ctx} step={step} field={field} whole={whole} path={path} index={index} />}
          isList={isList} isStuck={waits(state, step, field, at([index]))} onRemove={(button) => {
            focusRows(button, { step, key: field, path: [...path] });
            write((now) => removeRow(now, path, index), at([index]));
          }}
        />
      ))}
      {values.length > shown && <button type="button" className="wf-value-add" onClick={() => setShown(shown + AT_ONCE)}>Show {Math.min(AT_ONCE, values.length - shown)} more of {values.length}</button>}
      <button type="button" className="wf-value-add" aria-disabled={isStuck || undefined} title={isStuck ? WAITS : undefined} onClick={add}><Icon name="Plus" size={15} />{isList ? "Add item" : "Add entry"}</button>
    </div>
  );
}

interface RowProps extends RowsProps { value: Expr; name: ReactNode; isList: boolean; isStuck: boolean; onRemove(button: Element): void }

function Row({ editor, ctx, step, field, whole, path, label, written, value, name, isList, isStuck, onRemove }: RowProps) {
  const state = useEditor(editor);
  const [isShut, setShut] = useState(false);
  const at = { step, key: field, path: [...path] };
  const entry: Spot = { step, key: field, ...(path.length > 1 ? { path: path.slice(0, -1) } : {}), entry: path.at(-1)! };
  // On the card such a value is one text. When it is typed there, the panel shows the same one.
  const isText = typingAt(state, at) !== null || unsavedAt(state, at) !== null;
  const inside = !isText && (value.type === "list" || value.type === "object") ? value : null;
  const nameTyping = isList ? null : typingAt(state, entry);
  const nameUnsaved = isList ? null : unsavedAt(state, entry);
  return (
    <div className="wf-value-row" data-wf-row="">
      <div className={isList ? "wf-value-row__line wf-value-row__line--item" : "wf-value-row__line"}>
        {inside && <button type="button" className="wf-value-x wf-value-row__fold" aria-expanded={!isShut} aria-label={isShut ? `Show what is in ${label}` : `Hide what is in ${label}`} onClick={() => setShut(!isShut)}><Icon name={isShut ? "ChevronRight" : "ChevronDown"} size={14} /></button>}
        <div className="wf-value-row__name">{name}</div>
        <div className="wf-value-row__value">
          {inside
            ? <button type="button" className="wf-value-row__count" title="Edit as text" aria-label={`${label}: ${countOf(inside)}. Edit as text`} onClick={() => editor.startTyping(at, "panel")}>{countOf(inside)}</button>
            : <OneValue editor={editor} ctx={ctx} at={at} label={label} written={written} />}
        </div>
        <button type="button" className="wf-value-x" title={isStuck ? WAITS : "Remove"} aria-label={`Remove ${label}`} aria-disabled={isStuck || undefined} onClick={(event) => onRemove(event.currentTarget)}><Icon name="X" size={14} /></button>
      </div>
      {nameUnsaved && (!nameTyping || nameTyping.text === nameUnsaved.text) && <Message kind="bad">Not saved yet. {keyAt(nameUnsaved.text, entry.entry!) === "" ? "An entry needs a name." : nameUnsaved.why}</Message>}
      {inside && !isShut && kindOf(textAt(whole, value)) !== null && <Rows editor={editor} ctx={ctx} step={step} field={field} whole={whole} path={path} label={label} written={written} />}
    </div>
  );
}

/** What an entry is called. It is changed like a value, only that the object with the new name in it is what is written. */
function EntryName({ editor, ctx, step, field, whole, path, index }: Pick<RowsProps, "editor" | "ctx" | "step" | "field" | "whole" | "path"> & { index: number }) {
  const state = useEditor(editor);
  const rows = partAt(whole, path);
  const entry = rows?.type === "object" ? rows.entries[index] : undefined;
  if (!entry || rows?.type !== "object") return null;
  if (isWorkedOut(whole, entry)) return <span className="wf-value-quiet wf-value-cut" title="This name is made while the workflow runs. Change it with “Edit as text”">{entry.key}</span>;
  const at: Spot = { step, key: field, ...(path.length > 0 ? { path: [...path] } : {}), entry: index };
  const typing = typingAt(state, at);
  const unsaved = unsavedAt(state, at);
  const isTwice = rows.entries.some((other, place) => place !== index && other.key === entry.key);
  const classes = ["wf-value-box", "wf-value-box--name", typing && "is-active", unsaved && "is-wrong"];
  return (
    <div className={classes.filter(Boolean).join(" ")} title={isTwice ? `Two entries are called ${entry.key}` : undefined}>
      {typing
        ? <ValueInput editor={editor} ctx={ctx} at={at} where="panel" label="Name of the entry" placeholder="Name" />
        : (
          <button type="button" className="wf-value-box__value" data-wf-spot={spotName(at)} data-wf-in="panel" aria-label={`Name of the entry: ${entry.key}`} onClick={() => editor.startTyping(unsaved?.at ?? at, "panel")}>
            <span className="wf-value-cut">{unsaved ? keyAt(unsaved.text, index) : entry.key}</span>{isTwice && <Icon name="TriangleAlert" size={14} className="wf-value-warn" />}
          </button>
        )}
    </div>
  );
}
