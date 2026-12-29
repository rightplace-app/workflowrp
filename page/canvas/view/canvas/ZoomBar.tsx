/** The row at the lower right: smaller, how large it is now, larger, and all of it. */
import { Icon } from "../Icon.tsx";
import { useZoom } from "./camera-store.ts";
import type { CameraStore } from "./camera-store.ts";

export interface ZoomBarProps {
  camera: CameraStore;
  onZoom(to: 1 | -1 | "full" | "fit"): void;
}

export function ZoomBar({ camera, onZoom }: ZoomBarProps) {
  const zoom = Math.round(useZoom(camera) * 100);
  return (
    <div className="wf-zoom" role="group" aria-label="Zoom">
      <button type="button" className="wf-zoom__button" title="Smaller" aria-label="Smaller" onClick={() => onZoom(-1)}><Icon name="Minus" size={15} /></button>
      <button type="button" className="wf-zoom__button wf-zoom__button--now" title="Zoom. Press for 100%" aria-label={`Zoom ${zoom}%. Press for 100%`} onClick={() => onZoom("full")}>{zoom}%</button>
      <button type="button" className="wf-zoom__button" title="Larger" aria-label="Larger" onClick={() => onZoom(1)}><Icon name="Plus" size={15} /></button>
      <span className="wf-zoom__edge" />
      <button type="button" className="wf-zoom__button" title="See all of it" aria-label="See all of it" onClick={() => onZoom("fit")}><Icon name="Maximize" size={15} /></button>
    </div>
  );
}
