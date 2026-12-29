/** Dragging on the canvas: which card was taken up, which place lies where, and how the canvas moves along. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { RefObject } from "react";
import type { Spot } from "../../layout/layout.ts";
import type { Layout } from "../../layout/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { Camera, Size } from "./camera.ts";
import type { CameraStore } from "./camera-store.ts";
import { edgeSpeed, foldedAt, moveAlong, spotAt } from "./drag.ts";
import { createDrag } from "./drag-run.ts";
import type { Drag, Point } from "./drag-run.ts";
import { isOwn } from "./press.ts";
import { useGhosts } from "./use-dragged.ts";

export interface CanvasDragging {
  drag: Drag<Spot>;
  dragging: boolean;
  /** The steps whose place is drawn as left. */
  ghosts: ReadonlySet<string>;
  /** Where in the card it was taken, in the canvas's own pixels. */
  grip: RefObject<Point>;
}

export interface CanvasGround {
  editor: CanvasEditor;
  view: RefObject<HTMLElement | null>;
  camera: CameraStore;
  layout: Layout | null;
  size: Size | null;
  locked: boolean;
  look(camera: Camera): void;
  hold(id: string): void;
  /** The steps were dropped by hand, so they are where one looks already. */
  dropped(): void;
}

/** What is taken up here: the whole card, the head of a frame, a row of a "Set" card. The title of that card stands for all its rows. */
function taken(target: EventTarget | null): { ids: string[]; from: HTMLElement } | null {
  const from = target instanceof Element && !isOwn(target) ? target.closest<HTMLElement>(".wf-set__row, .wf-card, .wf-frame__head") : null;
  if (!from) return null;
  const { step } = from.dataset;
  if (step !== undefined) return from.classList.contains("wf-card--start") ? null : { ids: [step], from };
  const ids = [...from.querySelectorAll<HTMLElement>("[data-step]")].flatMap((row) => row.dataset.step ?? []);
  return ids.length > 0 ? { ids, from } : null;
}

export function useCanvasDrag(ground: CanvasGround): CanvasDragging {
  const latest = useRef(ground);
  latest.current = ground;
  const grip = useRef<Point>({ x: 0, y: 0 });

  const [drag] = useState(() => {
    const paperOf = ({ width, height }: Layout): Size => ({ w: width, h: height });
    /** A place on the screen, counted from the corner of the window of the canvas. */
    const inView = ({ x, y }: Point): Point => {
      const { left, top } = latest.current.view.current!.getBoundingClientRect();
      return { x: x - left, y: y - top };
    };
    const onPaper = (at: Point): Point => {
      const { x, y, zoom } = latest.current.camera.get();
      const here = inView(at);
      return { x: (here.x - x) / zoom, y: (here.y - y) / zoom };
    };
    const isInside = (at: Point): boolean => {
      const { x, y } = inView(at);
      const { size } = latest.current;
      return size !== null && x >= 0 && y >= 0 && x <= size.w && y <= size.h;
    };
    return createDrag<Spot>(() => ({
      editor: latest.current.editor,
      element: () => latest.current.view.current,
      pick(event) {
        const found = latest.current.locked ? null : taken(event.target);
        if (!found) return null;
        const { left, top } = found.from.getBoundingClientRect();
        const { zoom } = latest.current.camera.get();
        grip.current = { x: (event.clientX - left) / zoom, y: (event.clientY - top) / zoom };
        return found.ids;
      },
      // Over the panel or the step list there is no place, also when the canvas goes on below them.
      find(load, at) {
        const { layout, camera } = latest.current;
        if (!layout || !isInside(at)) return null;
        const here = onPaper(at);
        return spotAt(layout, load, { ...here, top: here.y - grip.current.y }, camera.get().zoom);
      },
      folded: (load, at) => (latest.current.layout && isInside(at) ? foldedAt(latest.current.layout, load, onPaper(at)) : null),
      hold: (id) => latest.current.hold(id),
      speed(at, began) {
        const { size } = latest.current;
        if (!size) return { x: 0, y: 0 };
        const [now, then] = [inView(at), inView(began)];
        return { x: edgeSpeed(now.x, then.x, size.w), y: edgeSpeed(now.y, then.y, size.h) };
      },
      along(dx, dy) {
        const { layout, size, camera, look } = latest.current;
        if (layout && size) look(moveAlong(camera.get(), dx, dy, paperOf(layout), size));
      },
      look() {
        const was = latest.current.camera.get();
        return () => {
          // First the blocks fold again. That moves the canvas, too.
          flushSync(() => undefined);
          if (latest.current.camera.get() !== was) latest.current.look(was);
        };
      },
      dropped(beside) {
        const { layout, hold, dropped } = latest.current;
        const stays = beside.find((id) => layout?.boxOf(id));
        if (stays !== undefined) hold(stays);
        dropped();
      },
    }));
  });

  const { layout, camera } = ground;
  // A block has opened, or somebody else changed the script: another place may be under the pointer.
  useLayoutEffect(() => drag.again(), [drag, layout]);
  useEffect(() => camera.subscribe(drag.again), [drag, camera]);
  useEffect(() => drag.stop, [drag]);
  return { drag, grip, ...useGhosts(drag) };
}
