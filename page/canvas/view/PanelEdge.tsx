/** The edge of the panel, to pull it wider. While the run fills the whole place, it keeps the panel's room behind it. */
import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { PANEL, PANEL_LEAST, widthIn } from "./panel-width.ts";

const STEP = 24;

export interface PanelEdgeProps {
  /** What the others beside the panel need. */
  beside: number;
  isFull: boolean;
  onWidth(width: number): void;
}

export function PanelEdge({ beside, isFull, onWidth }: PanelEdgeProps) {
  const pulled = useRef<{ x: number; width: number; now: number } | null>(null);
  const workOf = (edge: HTMLElement) => edge.parentElement!;
  const widthOf = (edge: HTMLElement) => (edge.nextElementSibling as HTMLElement).offsetWidth;
  /** Drawn at once, without the editor being drawn again for each pixel. */
  const set = (edge: HTMLElement, wanted: number): number => {
    const width = widthIn(wanted, workOf(edge).clientWidth, beside);
    workOf(edge).style.setProperty("--wf-panel-width", `${width}px`);
    edge.setAttribute("aria-valuenow", String(width));
    return width;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // The keys stay with whoever has them.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const width = widthOf(event.currentTarget);
    pulled.current = { x: event.clientX, width, now: width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const { current: from } = pulled;
    if (from) from.now = set(event.currentTarget, from.width + from.x - event.clientX);
  };
  const end = () => {
    const { current: from } = pulled;
    pulled.current = null;
    if (from && from.now !== from.width) onWidth(from.now);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const way = event.key === "ArrowLeft" ? STEP : event.key === "ArrowRight" ? -STEP : 0;
    if (way === 0 || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    onWidth(set(event.currentTarget, widthOf(event.currentTarget) + way));
  };
  if (isFull) return <div className="wf-panel-edge wf-panel-edge--room" aria-hidden="true" />;
  return (
    <div
      className="wf-panel-edge" role="separator" aria-orientation="vertical" aria-label="Width of the panel" aria-valuemin={PANEL_LEAST} aria-valuenow={PANEL} tabIndex={0}
      title="Drag to change the width. Double-click for the usual width."
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end}
      onDoubleClick={(event) => onWidth(set(event.currentTarget, PANEL))} onKeyDown={onKeyDown}
    />
  );
}
