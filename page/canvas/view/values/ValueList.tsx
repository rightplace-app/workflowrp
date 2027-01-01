/**
 * The one list below every value, on the card and in the panel. First stands what was typed, as it will
 * stand in the script, then the names that exist here. For a name that steps read already it is the
 * window that says where: `RenamePlaces`.
 *
 * The cursor stays in the field. The keys go through the editor, so the list only shows what is marked.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { numbersOf } from "../../model/names.ts";
import { findStep } from "../../model/read.ts";
import { verbOf } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor, ValueRow } from "../../state/editor.ts";
import type { Typing } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt, isNamePlace, readings, shown } from "../../state/values.ts";
import type { Held } from "../../state/values.ts";
import { Icon } from "../Icon.tsx";
import { Thumb } from "../Thumb.tsx";
import { Message } from "./Message.tsx";
import { closing } from "./kinds.ts";
import { rowIcon } from "./icons.ts";
import { placeList, TALLEST } from "./place.ts";
import type { Box, Size } from "./place.ts";
import { RenameFoot, RenamePlaces } from "./RenamePlaces.tsx";
import { renaming } from "./renaming.ts";
import { entryOfSpot, KEEP, unsavedAt } from "./spots.ts";
import { hasLines, KEEP_FOCUS } from "./ValueInput.tsx";

export interface ValueListProps {
  editor: CanvasEditor;
  ctx: Ctx;
  /** The field, in the box of the parent, which has a position. */
  anchor: Box;
  /** How large that parent is. */
  bounds: Size;
  /** Next to the field instead of below it. */
  beside?: boolean;
  /** How far from it, when not as on a card. */
  gap?: number;
}

export function ValueList({ editor, ctx, anchor, bounds, beside, gap }: ValueListProps) {
  const { typing, unsaved, unfinished } = useEditor(editor);
  const held = typing && heldAt({ ctx, unfinished }, typing.at);
  const list = useRef<HTMLDivElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(200);

  // It is as high as what is in it, up to the room there is.
  useLayoutEffect(() => {
    if (!inside.current || !foot.current) return;
    const next = inside.current.offsetHeight + foot.current.offsetHeight + 2;
    if (next !== tall) setTall(next);
  });

  // Another height is another list: it begins at its top again.
  useLayoutEffect(() => {
    if (inside.current?.parentElement) inside.current.parentElement.scrollTop = 0;
  }, [tall]);

  // The marked row is always to be seen. Only the list itself is scrolled, never the canvas around it.
  const row = typing?.row ?? -1;
  useLayoutEffect(() => {
    const around = inside.current?.parentElement;
    if (!around) return;
    const marked = around.querySelector<HTMLElement>("[aria-selected=true]");
    if (!marked) {
      around.scrollTop = 0;
      return;
    }
    const [top, bottom] = [marked.offsetTop, marked.offsetTop + marked.offsetHeight];
    if (top < around.scrollTop) around.scrollTop = row === 0 ? 0 : top - 6;
    else if (bottom > around.scrollTop + around.clientHeight) around.scrollTop = bottom - around.clientHeight + 6;
  }, [row, typing?.text, typing?.open, tall]);

  // The canvas below must not begin to move or to zoom. It listens to the page itself, before React does.
  const isOpen = typing !== null && held !== null;
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const stop = (event: Event) => event.stopPropagation();
    for (const kind of ["pointerdown", "wheel"]) element.addEventListener(kind, stop, { passive: true });
    return () => ["pointerdown", "wheel"].forEach((kind) => element.removeEventListener(kind, stop));
  }, [isOpen]);

  if (!typing || !held || typing.outside || entryOfSpot(typing.at) !== undefined) return null;
  const rows = editor.rows();
  const refused = unsavedAt({ unsaved }, typing.at);
  const names = renaming(ctx, unfinished, typing, held);
  // Which step has the name already is more than that it is taken.
  const why = refused?.text === typing.text ? `Not saved yet. ${names?.taken ?? refused.why}` : whyNow(typing, held);
  if (held.plain && why === "") return null;

  // Below a wide field it is as wide as that. Beside a block it is not: it would find no room there.
  const width = Math.max(names ? 330 : 304, beside ? 0 : Math.min(anchor.w, 420));
  const box = placeList(anchor, bounds, { w: width, h: Math.min(tall, TALLEST) }, beside, gap);
  const hint = why === "" ? hintOf(typing, held, rows) : "";
  return (
    <div ref={list} className="wf-value-list" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} {...KEEP} {...KEEP_FOCUS}>
      <div className="wf-value-list__rows">
        <div ref={inside} className="wf-value-list__inside">
          {why !== "" && <div className="wf-value-list__why"><Message kind="bad"><span>{why}</span> <CloseIt editor={editor} typed={typing.text} /></Message></div>}
          {names?.taken && why === "" && <div className="wf-value-list__why"><Message kind="bad">{names.taken}</Message></div>}
          {hint !== "" && <div className="wf-value-list__group">{hint}</div>}
          <div role="listbox" aria-label="Values">
            {rows.map((one, index) => (
              <Row key={index} editor={editor} ctx={ctx} row={one} index={index} isMarked={index === typing.row} heading={one.group !== (rows[index - 1]?.group ?? "") ? one.group : ""} isOff={one.kind === "rename" && names?.taken !== undefined} />
            ))}
          </div>
          {!held.plain && !isNamePlace(held) && !held.written && noNames(typing, rows) && <div className="wf-value-list__group">No name here has “{typing.text.trim()}” in it.</div>}
          {names && <RenamePlaces editor={editor} ctx={ctx} places={names} />}
        </div>
      </div>
      <Thumb />
      <div ref={foot}>
        {names ? <RenameFoot editor={editor} places={names} row={rows[typing.row]} /> : (
          <div className="wf-value-list__foot">
            {/* Where Enter makes a new line, Tab is the key that takes it: ⌘ and Enter runs the workflow, too. */}
            {hasLines(ctx, { unfinished }, typing.at) ? <span><kbd>Tab</kbd>Take it</span> : <>{rows[typing.row] && <span><kbd>↩</kbd>Take it</span>}<span><kbd>Tab</kbd>Next value</span></>}<span><kbd>Esc</kbd>Back</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Why Enter would not take what stands there now. Said while one types, for one who is still typing it is a help. */
export function whyNow(typing: Typing, held: Held): string {
  if (typing.fresh || typing.text.trim() === "" || held.plain || isNamePlace(held) || (!held.written && /^\$[\w.]*$/.test(typing.text.trim()))) return "";
  return readings(typing.text, held).why;
}

const isEmpty = ({ text }: Typing): boolean => text.trim() === "";

function hintOf(typing: Typing, held: Held, rows: readonly ValueRow[]): string {
  if (isNamePlace(held)) return typing.text.trim() === "" ? "Type a name, for example total" : rows.length === 0 ? "A name has letters, digits and “_”, and begins with a letter." : "";
  if (!isEmpty(typing)) return "";
  if (held.type === "flag" || held.choices.length > 0 || held.named.length > 0) return "Choose one of these";
  if (held.written) return held.type === "list" ? "Type a list, for example [\"Yes\", \"No\"]" : "Type a text";
  if (held.type === "list") return "Choose a list";
  if (held.type === "condition") return "Type a condition, for example $count > 0";
  return rows.length === 0 ? "Type a value" : "Type a value, or choose a name";
}

const noNames = (typing: Typing, rows: readonly ValueRow[]): boolean => !typing.fresh && !isEmpty(typing) && !rows.some((row) => row.by !== undefined) && !rows.some((row) => row.kind === "number" || row.kind === "flag") && /^\$?[\p{L}\p{N}_.]+$/u.test(typing.text.trim());

/** "Close it at the end", when a bracket or a quote is all that is missing. */
export function CloseIt({ editor, typed, open }: { editor: CanvasEditor; typed: string; open?: () => void }) {
  const end = closing(typed);
  if (end === "") return null;
  const close = () => {
    open?.();
    editor.type(typed + end);
  };
  return <button type="button" className="wf-value-link" onClick={close}>Close it at the end</button>;
}

interface RowProps { editor: CanvasEditor; ctx: Ctx; row: ValueRow; index: number; isMarked: boolean; heading: string; isOff: boolean }

function Row({ editor, ctx, row, index, isMarked, heading, isOff }: RowProps) {
  const isName = row.by !== undefined || (row.kind === "name" && row.about !== undefined);
  const from = useMemo(() => (row.by === undefined || row.part ? "" : madeBy(ctx, row.by)), [ctx, row.by, row.part]);
  const classes = ["wf-value-list__row", isMarked && "is-marked", row.part && "wf-value-list__row--part", !isName && !row.part && "wf-value-list__row--typed", isOff && "is-off"];
  let inside: ReactNode;
  if (row.part) inside = <span>{row.part}</span>;
  else if (isName) {
    inside = (
      <>
        <span className="wf-value-list__fold">
          {row.opens && (
            <button type="button" tabIndex={-1} aria-label={row.opens === "open" ? `Hide the parts of ${row.label}` : `Show the parts of ${row.label}`} onClick={(event) => {
              event.stopPropagation();
              editor.openName(row.text);
            }}><Icon name={row.opens === "open" ? "ChevronDown" : "ChevronRight"} size={13} /></button>
          )}
        </span>
        <span className="wf-value-pill wf-value-pill--name wf-value-cut">{row.label}</span>
        <span className="wf-value-quiet">{row.about}</span>
        <span className="wf-value-list__from wf-value-cut">{from}</span>
      </>
    );
  } else {
    // "Yes", or one of the words the step knows, says everything. "Text" wants to show how it will stand there.
    const shows = row.kind === "rename" || row.kind === "keep" || row.label === "Rename" || row.label.startsWith("Use another") ? null : row.label === "A new name" || KIND_WORDS.has(row.label) ? shownRow(row) : null;
    inside = (
      <>
        <Icon name={rowIcon(row.kind)} size={15} />
        <span>{row.label}</span>
        {shows !== null && (row.label === "A new name" ? <span className="wf-value-pill wf-value-pill--name wf-value-cut">{shows}</span> : <span className="wf-value-pill wf-value-cut">{shows.replace(/\s+/g, " ")}</span>)}
        {row.kind === "keep" && <span className="wf-value-pill wf-value-pill--name wf-value-cut">{row.text}</span>}
      </>
    );
  }
  return (
    <>
      {heading !== "" && <div className="wf-value-list__group" role="presentation">{heading}</div>}
      <div id={`wf-value-row-${index}`} role="option" aria-selected={isMarked} aria-disabled={isOff || undefined} className={classes.filter(Boolean).join(" ")} onClick={() => isOff || editor.take(index)}>{inside}</div>
    </>
  );
}

const shownRow = ({ kind, text }: ValueRow): string => (kind === "flag" ? shown({ text, plain: false }) : text);
const KIND_WORDS = new Set(["Text", "Text with names filled in", "Number", "Yes or no", "List", "Object", "Formula", "Nothing"]);

/** "13 makeInvoice": the number of the step, and what it does. */
export function madeBy(ctx: Ctx, by: string): string {
  const step = findStep(ctx.script, by);
  return step ? `${numbersOf(ctx.script).get(by) ?? ""} ${verbOf(step, ctx)}`.trim() : "given to it";
}
