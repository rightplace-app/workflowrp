/**
 * What fits to the words in the card for a new step: each step as the sentence it will be, with its gaps.
 * The cursor stays in the card and its keys move the mark (`WriteCard`), so this only shows and is pressed.
 * Nothing typed shows what is used most, and below that everything there is.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { common } from "../../model/catalog.ts";
import type { CatalogStep } from "../../model/catalog.ts";
import { draftSentence } from "../../model/sentence.ts";
import type { Atom, Ctx } from "../../model/sentence.ts";
import type { AddRow, CanvasEditor } from "../../state/editor.ts";
import { useEditorValue } from "../../state/use-editor.ts";
import { Icon } from "../Icon.tsx";
import { Thumb } from "../Thumb.tsx";
import { placeList } from "../values/place.ts";
import { KEEP } from "../values/spots.ts";
import { KEEP_FOCUS } from "../values/ValueInput.tsx";
import type { Area, Size } from "./camera.ts";
import { useDesk } from "./context.ts";
import { isMac } from "./keys.ts";

export interface AddListProps {
  editor: CanvasEditor;
  ctx: Ctx;
  /** The card on the screen. */
  anchor: Area;
  /** The window of the canvas. */
  bounds: Size;
  /** Below the card and not beside it, for the first step of all. */
  below: boolean;
}

export const ADD_ROW = "wf-add-row-";
const WIDTH = 400, ROW = 32, HEADING = 25, REST = 46;
/** So many are to be seen at once: the first look is short, for one has not said anything yet. */
const FIRST = 5, MOST = 7;
/** Between the card and the list below it. */
const UNDER = 8;

/** How high the list is with this many rows. More are reached by scrolling. */
export const heightOf = (rows: number, isFirst: boolean): number => (isFirst ? HEADING : 0) + Math.max(1, Math.min(rows, isFirst ? FIRST : MOST)) * ROW + REST;

export function AddList({ editor, ctx, anchor, bounds, below }: AddListProps) {
  const text = useEditorValue(editor, ({ adding }) => adding?.text ?? "").trim();
  const marked = useEditorValue(editor, ({ adding }) => adding?.row ?? -1);
  const why = useEditorValue(editor, ({ adding }) => adding?.why);
  const { onAll } = useDesk();
  const rows = editor.addRows();
  const most = useMemo(() => common(ctx.catalog).length, [ctx.catalog]);
  const list = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // The marked row is always to be seen, and only the list is scrolled for it, never the canvas.
  useLayoutEffect(() => {
    const around = scroller.current;
    const row = around?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!around || !row) return;
    const [top, bottom] = [row.offsetTop, row.offsetTop + row.offsetHeight];
    if (marked <= 0) around.scrollTop = 0;
    else if (top < around.scrollTop) around.scrollTop = top - 5;
    else if (bottom > around.scrollTop + around.clientHeight) around.scrollTop = bottom - around.clientHeight + 5;
  }, [marked, text]);

  // The canvas below must not begin to move or to zoom. It listens to the page itself, before React does.
  useLayoutEffect(() => {
    const element = list.current!;
    const stop = (event: Event) => event.stopPropagation();
    for (const kind of ["pointerdown", "wheel"]) element.addEventListener(kind, stop, { passive: true });
    return () => ["pointerdown", "wheel"].forEach((kind) => element.removeEventListener(kind, stop));
  }, []);

  const isFirst = text === "";
  const height = heightOf(rows.length, isFirst);
  const fits = (x: number) => x >= 8 && x + WIDTH <= bounds.w - 8;
  const isBeside = !below && (fits(anchor.x + anchor.w + 12) || fits(anchor.x - 12 - WIDTH));
  // Under the card its middle is the middle of the card.
  const from = isBeside ? anchor : { ...anchor, x: anchor.x + (anchor.w - WIDTH) / 2 };
  const box = placeList(from, bounds, { w: WIDTH, h: height }, isBeside, below ? UNDER : undefined);
  /** With Tab one gets from the card to "All steps", and from there Escape closes the card, too. */
  const leave = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    editor.cancel();
  };
  const pick = (index: number) => ({ shiftKey, metaKey, ctrlKey }: MouseEvent) => editor.pick(index, shiftKey || metaKey || ctrlKey ? "more" : "fill");

  return (
    <div ref={list} className="wf-value-list wf-add-list" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} onKeyDown={leave} {...KEEP} {...KEEP_FOCUS}>
      <div ref={scroller} className="wf-value-list__rows" tabIndex={-1}>
        <div role="listbox" id="wf-add-list" aria-label="Steps" className="wf-add-list__inside">
          {isFirst && <div className="wf-add-list__group" role="presentation">Used most</div>}
          {rows.length === 0 && <div className="wf-add-list__none">Nothing is called “{text}”.</div>}
          {rows.map((row, index) => (
            <Row key={row.kind === "line" ? "line" : row.entry.id} row={row} index={index} isMarked={index === marked} heading={isFirst && index === most ? "All others" : ""} onPick={pick(index)} />
          ))}
        </div>
      </div>
      <Thumb />
      <div className="wf-value-list__foot">
        {why ? <span role="status"><span className="wf-warn"><Icon name="TriangleAlert" size={15} /></span>{why}</span>
          : <><span><kbd>↩</kbd>Add</span><span><kbd>{isMac ? "⇧" : "Shift"}</kbd><kbd>↩</kbd>Add and go on</span></>}
        {onAll && <button type="button" className="wf-value-link wf-add-list__all" onClick={onAll}>All steps</button>}
      </div>
    </div>
  );
}

function Row({ row, index, isMarked, heading, onPick }: { row: AddRow; index: number; isMarked: boolean; heading: string; onPick(event: MouseEvent): void }) {
  return (
    <>
      {heading !== "" && <div className="wf-add-list__group" role="presentation">{heading}</div>}
      <div id={`${ADD_ROW}${index}`} role="option" aria-selected={isMarked} className={`wf-add-list__row${isMarked ? " is-marked" : ""}`} title={row.kind === "step" ? row.entry.help : undefined} onClick={onPick}>
        <Icon name={row.kind === "line" ? "Code" : row.entry.icon} size={15} />
        <span className="wf-add-list__words">{row.kind === "line" ? row.text : draftSentence(row.entry, {}).atoms.map((atom, at) => <Piece key={at} atom={atom} />)}</span>
        <span className="wf-add-list__where">{row.kind === "line" ? "As it is typed" : whereOf(row.entry)}</span>
      </div>
    </>
  );
}

export function Piece({ atom }: { atom: Atom }) {
  if (atom.t === "g") return <span className="wf-pill wf-pill--gap">{atom.s}</span>;
  return <span className={atom.t === "b" ? "wf-word--bold" : undefined}>{atom.s}</span>;
}

/** Where a step comes from. Most of the language itself is "Basic": its headings say little beside a sentence. */
export function whereOf({ module, group }: CatalogStep): string {
  if (module === "own") return "Yours";
  return module === "core" && !["Notes", "Parts", "People and agents"].includes(group) ? "Basic" : group;
}
