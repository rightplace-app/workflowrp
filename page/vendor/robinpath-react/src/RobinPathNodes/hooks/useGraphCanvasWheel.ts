import { useEffect } from "react";
import type { MutableRefObject } from "react";

export interface UseGraphCanvasWheelOptions {
  containerRef: React.RefObject<HTMLDivElement>;
  transformRef: MutableRefObject<any>;
  onTransformChange: (ref: any) => void;
}

/**
 * Smooth Figma-like wheel handling on the canvas:
 *  - Ctrl/Cmd/Alt + wheel → zoom toward cursor (with delta accumulation
 *    for smooth trackpad pinch)
 *  - Shift + wheel → horizontal pan
 *  - Plain wheel → vertical pan
 */
export function useGraphCanvasWheel({
  containerRef,
  transformRef,
  onTransformChange,
}: UseGraphCanvasWheelOptions) {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let zoomAccum = 0;
    let zoomTimer: ReturnType<typeof setTimeout> | null = null;

    const applyAccumulatedZoom = (cursorX: number, cursorY: number) => {
      if (!transformRef.current || Math.abs(zoomAccum) < 0.001) {
        zoomAccum = 0;
        return;
      }
      const { positionX, positionY, scale } = transformRef.current.state;
      const factor = Math.pow(2, -zoomAccum);
      const raw = scale * factor;
      const newScale = Math.min(Math.max(raw, 0.25), 3);
      const rect = container.getBoundingClientRect();
      const mx = cursorX - rect.left;
      const my = cursorY - rect.top;
      const sc = newScale / scale;
      const newX = mx - (mx - positionX) * sc;
      const newY = my - (my - positionY) * sc;
      transformRef.current.setTransform(newX, newY, newScale, 80);
      transformRef.current.state = { positionX: newX, positionY: newY, scale: newScale };
      onTransformChange(transformRef.current);
      zoomAccum = 0;
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Ctrl/Cmd/Alt + scroll = zoom toward cursor
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const sensitivity = e.ctrlKey ? 0.005 : 0.002; // trackpad pinch vs mouse wheel
        zoomAccum += e.deltaY * sensitivity;
        if (zoomTimer) clearTimeout(zoomTimer);
        zoomTimer = setTimeout(() => applyAccumulatedZoom(e.clientX, e.clientY), 16);
        applyAccumulatedZoom(e.clientX, e.clientY);
        return;
      }

      // Shift+scroll = horizontal pan; regular = vertical
      if (transformRef.current) {
        const { positionX, positionY, scale } = transformRef.current.state;
        const sensitivity = 0.35;
        let dx = e.deltaX * sensitivity;
        let dy = e.deltaY * sensitivity;
        if (e.shiftKey && Math.abs(e.deltaX) < 1) {
          dx = dy;
          dy = 0;
        }
        const newX = positionX - dx;
        const newY = positionY - dy;
        transformRef.current.setTransform(newX, newY, scale, 50);
        transformRef.current.state = { positionX: newX, positionY: newY, scale };
        onTransformChange(transformRef.current);
      }
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      container.removeEventListener("wheel", handleWheel);
      if (zoomTimer) clearTimeout(zoomTimer);
    };
  }, [containerRef, transformRef, onTransformChange]);
}
