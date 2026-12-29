/**
 * What is seen while a step is dragged: the card at the pointer, the bar at the place where it would go,
 * the way lighting up, and the words that say it. The card and the words follow the pointer by one style each.
 * They are drawn anew only when another place is meant.
 */
import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { Spot } from "../../layout/layout.ts";
import type { Box, CardBox, FrameBox, Layout, Word } from "../../layout/types.ts";
import { listsOf } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Place } from "../../model/types.ts";
import type { Unfinished } from "../../state/types.ts";
import { Icon } from "../Icon.tsx";
import { READABLE } from "./camera.ts";
import { useZoom } from "./camera-store.ts";
import type { CameraStore } from "./camera-store.ts";
import { Card } from "./Card.tsx";
import { useDesk } from "./context.ts";
import { barOf, thingsOf, wayArea, wordsFor } from "./drag.ts";
import type { Load, Said } from "./drag.ts";
import type { Drag, Point } from "./drag-run.ts";
import { FrameHead, Folded } from "./Frame.tsx";
import { NO_FAILURE } from "./item.ts";
import { NONE } from "./marks.ts";
import { useDragged } from "./use-dragged.ts";

const FREE = 8;

export interface CarriedProps<P extends Place> {
  drag: Drag<P>;
  /** Where in the card it was taken. */
  grip: Point;
  /** The size of the card at 100%. */
  w: number;
  h: number;
  zoom(): number;
  said: Said | null;
  className?: string;
  children: ReactNode;
}

/** The card at the pointer and the words below it. The element around it has a position; nothing in here can be pressed. */
export function Carried<P extends Place>({ drag, grip, w, h, zoom, said, className, children }: CarriedProps<P>) {
  const layer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const put = () => {
      const at = drag.pointer();
      if (!at || !layer.current || !card.current) return;
      const { left, top, width, height } = layer.current.getBoundingClientRect();
      const [x, y, z] = [at.x - left, at.y - top, zoom()];
      // A card that is narrower or lower than what was taken up still hangs at the pointer.
      const [cardX, cardY] = [x - Math.min(grip.x, w - 24) * z, y - Math.min(grip.y, h - 6) * z];
      card.current.style.transform = `translate(${cardX}px, ${cardY}px) scale(${z})`;
      if (!words.current) return;
      const { offsetWidth, offsetHeight } = words.current;
      const end = cardY + h * z;
      // Below the card, but never far from the pointer; above both where there is no room below.
      let wordsY = Math.max(y + 18, Math.min(end + 10, y + 76));
      if (wordsY + offsetHeight > height - FREE) wordsY = Math.max(FREE, Math.min(cardY, y) - offsetHeight - 10);
      const wordsX = Math.max(FREE, Math.min(x + 22, Math.max(width, 0) - offsetWidth - FREE));
      words.current.style.transform = `translate(${wordsX}px, ${wordsY}px)`;
    };
    put();
    return drag.onMove(put);
  });
  return (
    <div ref={layer} className={className ? `wf-drag ${className}` : "wf-drag"} aria-hidden="true">
      <div ref={card} className="wf-drag__card" style={{ width: w, height: h }}>{children}</div>
      {said && <div ref={words} className="wf-tip wf-drag__words"><span>{said.lead}{said.name && <b>{said.name}</b>}{said.rest}</span></div>}
    </div>
  );
}

/** Several steps go as one: a card with the edges of others below it. */
export function Stack({ count, w }: { count: number; w: number }) {
  return (
    <>
      <div className="wf-edge" style={{ left: 6, top: STACK, width: w - 12 }} />
      <div className="wf-edge wf-edge--low" style={{ left: 12, top: STACK + 4, width: w - 24 }} />
      <div className="wf-card wf-card--chosen" style={{ left: 0, top: 0, width: w, height: STACK }}>
        <div className="wf-card__icon"><Icon name="Layers" size={14} /></div>
        <div className="wf-line" style={{ left: 40, top: 6 }}><span className="wf-word wf-word--bold">{count} steps</span></div>
      </div>
    </>
  );
}
export const STACK = 36;
const STACK_WIDE = 150;

/* ------------------------------------------------------------- the canvas */

/** The card at the pointer is no step: only its picture is the same. */
const CARRIED = "carried";
const LOOK = { chosen: true, alone: false, marked: NONE, label: "", aloud: "", ...NO_FAILURE };

const lengthOf = (words: readonly Word[]): number => words.reduce((sum, word, index) => sum + word.w + (index > 0 && !word.tight ? 4 : 0), 0);

/** An open block goes as its head alone, no wider than what stands on it. */
function headOf(box: FrameBox): FrameBox {
  const right = box.lines.reduce((most, line) => Math.max(most, line.x + lengthOf(line.words)), 0) + (box.count ? 80 : 0) + 60;
  return { ...box, id: CARRIED, x: 0, y: 0, w: Math.min(box.w, Math.max(300, Math.ceil(right))), h: box.head };
}

/** A row of a "Set" card goes as a card of its own. */
function cardOf(box: Extract<Box, { kind: "set" }>, id: string, measure: (text: string, bold: boolean) => number): CardBox | null {
  const row = box.rows.find((one) => one.id === id);
  if (!row) return null;
  const words: Word[] = [{ t: "b", s: "Set", w: measure("Set", true) }, row.name, { t: "w", s: "to", w: measure("to", false) }, row.value];
  return { kind: "card", id: CARRIED, step: null, icon: "Variable", shape: "step", state: "", x: 0, y: 0, w: Math.max(box.w, lengthOf(words) + 52), h: 36, depth: 0, lines: [{ x: 40, y: 7, words }], body: null, note: null, rows: [], more: null, result: null, fix: null };
}

function pictureOf(layout: Layout, load: Load, measure: (text: string, bold: boolean) => number): { w: number; h: number; picture: ReactNode } {
  const id = load.blocks[0] ?? load.steps[0] ?? load.drafts[0];
  const box = thingsOf(load) === 1 ? layout.boxOf(id) : null;
  if (box?.kind === "frame") {
    const head = headOf(box);
    return { w: head.w, h: head.h, picture: <div className="wf-drag__head" style={{ width: head.w, height: head.h }}><FrameHead box={{ ...head, x: -1, y: -1 }} {...LOOK} /></div> };
  }
  const card = box?.kind === "set" ? cardOf(box, id, measure) : box;
  if (card?.kind === "card") return { w: card.w, h: card.h, picture: <Card box={{ ...card, id: CARRIED, x: 0, y: 0 }} {...LOOK} /> };
  if (card?.kind === "folded") return { w: card.w, h: card.h, picture: <Folded box={{ ...card, id: CARRIED, x: 0, y: 0 }} {...LOOK} /> };
  return { w: STACK_WIDE, h: STACK, picture: <Stack count={load.count} w={STACK_WIDE} /> };
}

interface DragPart { drag: Drag<Spot>; layout: Layout; ctx: Ctx }

export function DragOver({ drag, grip, layout, ctx, unfinished, camera }: DragPart & { grip: Point; unfinished: readonly Unfinished[]; camera: CameraStore }) {
  const { measure } = useDesk();
  const now = useDragged(drag);
  if (!now) return null;
  const { load, place, copies } = now;
  const { w, h, picture } = pictureOf(layout, load, measure);
  // The place belongs to the script it was found in. A new one is on its way when that has changed.
  const said = place && listsOf(ctx.script).has(place.list) ? wordsFor(ctx, unfinished, load, place, copies) : null;
  return <Carried drag={drag} grip={grip} w={w} h={h} zoom={() => Math.max(READABLE, camera.get().zoom)} said={said}>{picture}</Carried>;
}

/** The way the place is in. It lies between the frames and the lines. */
export function DropWay({ drag, layout, ctx }: DragPart) {
  const place = useDragged(drag)?.place;
  const area = place ? wayArea(layout, ctx.script, place.list) : null;
  return area && <div className="wf-drop-way" style={{ left: area.x, top: area.y, width: area.w, height: area.h }} aria-hidden="true" />;
}

/** The bar at the place, as thick on the screen at every zoom. An empty way takes the step with its box. */
export function DropBar({ drag, ctx, camera }: Omit<DragPart, "layout"> & { camera: CameraStore }) {
  const zoom = useZoom(camera);
  const place = useDragged(drag)?.place;
  if (!place) return null;
  const { x, y, w, h, isBox } = barOf(ctx.script, place);
  if (isBox) return <div className="wf-add wf-drop-box" style={{ left: x, top: y, width: w, height: h }} aria-hidden="true"><Icon name="Plus" />Put it here</div>;
  return <div className="wf-drop" style={{ left: x, top: y, width: w * zoom, transform: `scale(${1 / zoom}) translateY(-50%)` }} aria-hidden="true" />;
}
