/** The edge of the step list or of the panel: RightPlace's own handle, which looks and feels as everywhere else in the app. */
import { useRef } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { ResizeHandle } from "@rightplace/ui";
import { widthIn } from "./panel-width.ts";

export interface EdgeProps {
  /** What is made wider: the one to the left of the edge, or the one to the right of it. */
  of: "left" | "right";
  /** The width it is drawn with, a property of the place around both (`editor.css`). */
  property: string;
  limits: { usual: number; least: number };
  /** What the others need. */
  beside: number;
  onWidth(width: number): void;
}

export function Edge({ of, property, limits, beside, onWidth }: EdgeProps) {
  const edge = useRef<HTMLDivElement>(null);
  const pulled = useRef<{ x: number; width: number; now: number } | null>(null);
  /** Drawn at once, without the editor being drawn again for each pixel. */
  const set = (wanted: number): number => {
    const work = edge.current!.parentElement!;
    const width = widthIn(wanted, work.clientWidth, beside, limits);
    work.style.setProperty(property, `${width}px`);
    // Whoever lies over the page as a view of its own (a browser, a terminal) is told, as by every handle of RightPlace.
    window.dispatchEvent(new Event("rp-layout-changed"));
    return width;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // The keys stay with whoever has them.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const { previousElementSibling, nextElementSibling } = edge.current!;
    const width = ((of === "left" ? previousElementSibling : nextElementSibling) as HTMLElement).offsetWidth;
    pulled.current = { x: event.clientX, width, now: width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const { current: from } = pulled;
    if (from) from.now = set(from.width + (event.clientX - from.x) * (of === "left" ? 1 : -1));
  };
  const end = () => {
    const { current: from } = pulled;
    pulled.current = null;
    if (from && from.now !== from.width) onWidth(from.now);
  };
  // Its events come through here from another place of the page. The editor would take them for a press on itself.
  const own = (event: MouseEvent) => event.stopPropagation();
  return (
    <div ref={edge} className="wf-edge-of" onClick={own}>
      <ResizeHandle edge="left" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end} onDoubleClick={() => onWidth(set(limits.usual))} />
    </div>
  );
}
