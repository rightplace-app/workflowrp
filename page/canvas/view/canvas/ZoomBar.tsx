/** The row at the lower right: smaller, how large it is now, larger, and all of it. */
import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../Icon.tsx";
import { KEEP_FOCUS } from "../values/ValueInput.tsx";
import { useZoom } from "./camera-store.ts";
import type { CameraStore } from "./camera-store.ts";
import { keysOf } from "./keys.ts";

export interface ZoomBarProps {
  camera: CameraStore;
  /** One sees the picture of the whole part, and not the canvas. */
  far: boolean;
  /** The map is there, and the row stands beside it. */
  beside: boolean;
  onZoom(to: 1 | -1 | "full" | "fit"): void;
}

export function ZoomBar({ camera, far, beside, onZoom }: ZoomBarProps) {
  const zoom = Math.round(useZoom(camera) * 100);
  // Its buttons bring the map and take it away. Under the pointer the row keeps its place, so that a second press meets the same button.
  const [isBeside, setBeside] = useState(beside);
  const isOver = useRef(false);
  useLayoutEffect(() => {
    if (!isOver.current) setBeside(beside);
  }, [beside]);
  const all = far ? "Back to where you were" : "See all of it";
  return (
    <div
      className={isBeside ? "wf-zoom wf-zoom--beside" : "wf-zoom"} role="group" aria-label="Zoom"
      {...KEEP_FOCUS}
      onPointerEnter={() => void (isOver.current = true)}
      onPointerLeave={() => {
        isOver.current = false;
        setBeside(beside);
      }}
    >
      <button type="button" className="wf-zoom__button" title="Smaller" aria-label="Smaller" aria-disabled={far || undefined} onClick={() => far || onZoom(-1)}><Icon name="Minus" size={15} /></button>
      <button type="button" className="wf-zoom__button wf-zoom__button--now" title={far ? "All of it. Press for 100%" : "Zoom. Press for 100%"} aria-label={`${far ? "All of it" : `Zoom ${zoom}%`}. Press for 100%`} onClick={() => onZoom("full")}>{far ? "All" : `${zoom}%`}</button>
      <button type="button" className="wf-zoom__button" title="Larger" aria-label="Larger" onClick={() => onZoom(1)}><Icon name="Plus" size={15} /></button>
      <span className="wf-zoom__edge" />
      <button type="button" className={far ? "wf-zoom__button wf-zoom__button--on" : "wf-zoom__button"} title={`${all} (${far ? keysOf("none") : keysOf("fit")})`} aria-label={all} aria-pressed={far} onClick={() => onZoom("fit")}><Icon name="Maximize" size={15} /></button>
    </div>
  );
}
