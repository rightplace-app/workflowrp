/**
 * The whole part in a strip at the right edge: where one is in it, what is chosen, what was found, and what
 * is left to do. A press goes there, a drag moves the window along. Everything it does can be done with the
 * keys on the canvas, so it is no stop for Tab.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import type { PointerEvent, WheelEvent } from "react";
import { MAP, mapGoTo, mapMarks, mapPaths, mapScale, mapTicks, mapWindow } from "../../layout/map.ts";
import type { Layout } from "../../layout/types.ts";
import type { Camera, Size } from "./camera.ts";
import type { CameraStore } from "./camera-store.ts";

export interface MapStripProps {
  layout: Layout;
  camera: CameraStore;
  window: Size;
  /** The ids of what is marked, each as it can be seen: for a step in a folded block the block. */
  chosen: readonly string[];
  hits: readonly string[];
  toDo: readonly string[];
  /** What is wrong: the last run failed there, a value is not saved, or the script cannot be read there. */
  bad: readonly string[];
  /** What somebody else changed. */
  news: readonly string[];
  onGo(camera: Camera): void;
}

export function MapStrip({ layout, camera, window, chosen, hits, toDo, bad, news, onGo }: MapStripProps) {
  const strip = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  /** How far below the middle of the frame it was taken. */
  const taken = useRef<number | null>(null);
  const { width, height } = layout;
  const scale = useMemo(() => mapScale({ w: width, h: height }, window.h), [width, height, window.h]);
  const { frames, cards } = useMemo(() => mapPaths(layout, scale), [layout, scale]);
  const marks = (ids: readonly string[]) => mapMarks(layout, scale, ids);

  // As the canvas itself: one style, and nothing is drawn anew while one scrolls.
  useLayoutEffect(() => {
    const place = () => {
      const now = mapWindow(camera.get(), window.h, scale);
      if (frame.current) Object.assign(frame.current.style, { top: `${now.top}px`, height: `${now.height}px` });
      const { y, zoom } = camera.get();
      strip.current?.setAttribute("aria-valuenow", String(Math.round(Math.min(100, Math.max(0, (-y / Math.max(height * zoom - window.h, 1)) * 100)))));
    };
    place();
    return camera.subscribe(place);
  }, [camera, scale, window.h, height]);

  const go = (event: PointerEvent) => {
    const at = event.clientY - strip.current!.getBoundingClientRect().top - (taken.current ?? 0);
    const now = camera.get();
    onGo({ ...now, y: mapGoTo(at, now.zoom, window.h, scale) });
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = event.clientY - strip.current!.getBoundingClientRect().top;
    const { top, height } = mapWindow(camera.get(), window.h, scale);
    // Taken at the frame, it stays under the pointer. Anywhere else the middle of the window goes there.
    taken.current = at >= top && at <= top + height ? at - top - height / 2 : 0;
    if (taken.current === 0) go(event);
  };
  const end = () => void (taken.current = null);
  const onWheel = (event: WheelEvent) => {
    const now = camera.get();
    onGo({ ...now, y: now.y - event.deltaY * (event.deltaMode === 1 ? 18 : 1) });
  };

  return (
    <div
      ref={strip} className="wf-map" role="scrollbar" aria-orientation="vertical" aria-label="The whole workflow" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} title="The whole workflow. Press or drag to go there"
      // The keys stay where they are.
      onMouseDown={(event) => event.preventDefault()} onPointerDown={onPointerDown} onPointerMove={(event) => taken.current !== null && go(event)} onPointerUp={end} onPointerCancel={end} onWheel={onWheel}
    >
      <svg width={MAP - 1} height={window.h} aria-hidden="true">
        <path className="wf-map__frames" d={frames} />
        <path className="wf-map__cards" d={cards} />
        <path className="wf-map__hits" d={marks(hits)} />
        <path className="wf-map__todo" d={marks(toDo)} />
        <path className="wf-map__chosen" d={marks(chosen)} />
        <path className="wf-map__failed" d={marks(bad)} />
        <path className="wf-map__news" d={mapTicks(layout, scale, news)} />
      </svg>
      <div ref={frame} className="wf-map__window" />
    </div>
  );
}
