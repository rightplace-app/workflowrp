/** The pointer and the wheel on the canvas: moving it, zooming, and the box that chooses steps. */
import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import type { Area } from "./camera.ts";
import { zoomAt } from "./camera.ts";
import type { CameraStore } from "./camera-store.ts";
import { isPaper } from "./press.ts";

/** Less than this is a press that was not quite still. */
const STILL = 6;

const isMore = (event: ReactPointerEvent): boolean => event.shiftKey || event.metaKey || event.ctrlKey;

interface Drag { id: number; moves: boolean; x: number; y: number; from: { x: number; y: number }; far: boolean }

/** Safari and the window of RightPlace on a Mac tell of a pinch with this event, not with the wheel. */
interface PinchEvent extends UIEvent { scale: number; clientX: number; clientY: number }

export interface Moving {
  /** Space is held: a drag moves the canvas. */
  space: boolean;
  setSpace(held: boolean): void;
  /** The canvas is being moved with the pointer. */
  moving: boolean;
  /** The box that is being drawn, counted from the corner of the window of the canvas. `more`: what is chosen stays chosen. */
  box: (Area & { more: boolean }) | null;
  /** The press that ends now was a drag, so it is no press. */
  wasDrag(): boolean;
  handlers: {
    onPointerDown(event: ReactPointerEvent): void;
    onPointerMove(event: ReactPointerEvent): void;
    onPointerUp(event: ReactPointerEvent): void;
    onPointerCancel(event: ReactPointerEvent): void;
  };
}

/** `move` gets the new camera, `boxed` the finished box and whether what was chosen stays chosen. Without it there is no box. */
export function useMoving(view: RefObject<HTMLElement | null>, camera: CameraStore, move: (camera: ReturnType<CameraStore["get"]>) => void, boxed: ((box: Area, more: boolean) => void) | null): Moving {
  const [space, setSpace] = useState(false);
  const [moving, setMoving] = useState(false);
  const [box, setBox] = useState<Moving["box"]>(null);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const mover = useRef(move);
  mover.current = move;

  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const placeOf = (event: { clientX: number; clientY: number }) => {
      const { left, top } = element.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      // Some mice count in lines, not in pixels.
      const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? element.clientHeight : 1;
      const now = camera.get();
      if (event.ctrlKey || event.metaKey) {
        const { x, y } = placeOf(event);
        mover.current(zoomAt(now, now.zoom * Math.exp(-event.deltaY * unit * 0.004), x, y));
      } else mover.current({ ...now, x: now.x - event.deltaX * unit, y: now.y - event.deltaY * unit });
    };
    let zoom = 1;
    const pinchStart = (event: Event) => {
      event.preventDefault();
      zoom = camera.get().zoom;
    };
    const pinch = (event: Event) => {
      event.preventDefault();
      const { x, y } = placeOf(event as PinchEvent);
      mover.current(zoomAt(camera.get(), zoom * (event as PinchEvent).scale, x, y));
    };
    const letGo = () => setSpace(false);
    // React would listen without the right to keep the page still.
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("gesturestart", pinchStart);
    element.addEventListener("gesturechange", pinch);
    window.addEventListener("blur", letGo);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("gesturestart", pinchStart);
      element.removeEventListener("gesturechange", pinch);
      window.removeEventListener("blur", letGo);
    };
  }, [view, camera]);

  const rectOf = ({ x, y }: Drag, event: ReactPointerEvent): Area => {
    const { left, top } = view.current!.getBoundingClientRect();
    return { x: Math.min(event.clientX, x) - left, y: Math.min(event.clientY, y) - top, w: Math.abs(event.clientX - x), h: Math.abs(event.clientY - y) };
  };
  const end = () => {
    drag.current = null;
    setMoving(false);
    setBox(null);
  };

  return {
    space, setSpace, moving, box,
    wasDrag: () => dragged.current,
    handlers: {
      onPointerDown(event) {
        dragged.current = false;
        const moves = event.button === 1 || (space && event.button === 0);
        if (!moves && (!boxed || event.button !== 0 || !isPaper(event.target))) return;
        const { x, y } = camera.get();
        drag.current = { id: event.pointerId, moves, x: event.clientX, y: event.clientY, from: { x, y }, far: false };
        if (moves) {
          event.preventDefault();
          setMoving(true);
        }
      },
      onPointerMove(event) {
        const now = drag.current;
        if (!now || now.id !== event.pointerId) return;
        // The button was let go outside of the window.
        if (event.buttons === 0) return end();
        const [dx, dy] = [event.clientX - now.x, event.clientY - now.y];
        if (!now.far) {
          if (Math.hypot(dx, dy) < STILL) return;
          now.far = dragged.current = true;
          view.current?.setPointerCapture(event.pointerId);
        }
        if (now.moves) mover.current({ ...camera.get(), x: now.from.x + dx, y: now.from.y + dy });
        else setBox({ ...rectOf(now, event), more: isMore(event) });
      },
      onPointerUp(event) {
        const now = drag.current;
        if (!now || now.id !== event.pointerId) return;
        // With Space a press moves nothing and chooses nothing.
        if (now.moves) dragged.current = true;
        if (!now.moves && now.far) boxed?.(rectOf(now, event), isMore(event));
        end();
      },
      onPointerCancel: end,
    },
  };
}
