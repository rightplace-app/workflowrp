import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NODE_EDITOR_MIN_WIDTH, NODE_EDITOR_MIN_HEIGHT } from "../atoms";

export interface FloatingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UseGraphFloatingRectOptions {
  /** Externally controlled rect (overrides internal state when provided). */
  externalRect?: FloatingRect;
  /** Callback fired when rect changes (drag/resize/auto-center). */
  onRectChange?: (rect: FloatingRect) => void;
  /** Layout placement. Auto-centering only runs when this is "floating". */
  placement: string;
}

export interface UseGraphFloatingRectResult {
  /** Ref for the overlay container that bounds the floating modal. */
  overlayRef: React.RefObject<HTMLDivElement>;
  /** Raw rect (external prop or internal state). May be null before first set. */
  rect: FloatingRect | null;
  /** Resolved rect: centered if null, always clamped to overlay bounds. */
  resolvedRect: FloatingRect;
  /** Set rect (routes through onRectChange when provided). */
  setRect: (rect: FloatingRect) => void;
  /** Pointer-down handler for the modal drag header. */
  onDragStart: (e: React.PointerEvent) => void;
  /** Pointer-down handler for resize edges/corner. */
  onResizeStart: (edge: "right" | "bottom" | "corner", e: React.PointerEvent) => void;
}

const DEFAULT_W = NODE_EDITOR_MIN_WIDTH;
const DEFAULT_H = 450;
const MIN_W = NODE_EDITOR_MIN_WIDTH;
const MIN_H = NODE_EDITOR_MIN_HEIGHT;

export function useGraphFloatingRect({
  externalRect,
  onRectChange,
  placement,
}: UseGraphFloatingRectOptions): UseGraphFloatingRectResult {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [internalRect, setInternalRect] = useState<FloatingRect | null>(null);

  const rect = externalRect ?? internalRect;

  const setRect = useCallback(
    (next: FloatingRect) => {
      if (onRectChange) onRectChange(next);
      else setInternalRect(next);
    },
    [onRectChange],
  );

  const resolvedRect = useMemo<FloatingRect>(() => {
    const container = overlayRef.current;
    const cw = container?.clientWidth ?? 800;
    const ch = container?.clientHeight ?? 600;
    const r = rect ?? { x: 0, y: 0, width: DEFAULT_W, height: DEFAULT_H };
    const w = Math.min(r.width, cw);
    const h = Math.min(r.height, ch);
    const x = rect ? Math.max(0, Math.min(r.x, cw - w)) : Math.max(0, (cw - w) / 2);
    const y = rect ? Math.max(0, Math.min(r.y, ch - h)) : Math.max(0, (ch - h) / 2);
    return { x, y, width: w, height: h };
  }, [rect]);

  const hasAutocentered = useRef(false);
  useEffect(() => {
    if (placement !== "floating" || rect || hasAutocentered.current) return;
    const container = overlayRef.current;
    if (!container) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw > 0 && ch > 0) {
      hasAutocentered.current = true;
      setRect({
        x: Math.max(0, (cw - DEFAULT_W) / 2),
        y: Math.max(0, (ch - DEFAULT_H) / 2),
        width: DEFAULT_W,
        height: DEFAULT_H,
      });
    }
  }, [placement, rect, setRect]);

  const onDragStart = useCallback(
    (e: React.PointerEvent) => {
      const modal = e.currentTarget as HTMLElement;
      modal.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const startRect = { ...resolvedRect };
      const container = overlayRef.current;
      const cw = container?.clientWidth ?? 9999;
      const ch = container?.clientHeight ?? 9999;

      const prevSelect = document.body.style.userSelect;
      document.body.style.userSelect = "none";

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        setRect({
          ...startRect,
          x: Math.max(0, Math.min(cw - startRect.width, startRect.x + dx)),
          y: Math.max(0, Math.min(ch - startRect.height, startRect.y + dy)),
        });
      };
      const onUp = () => {
        document.body.style.userSelect = prevSelect;
        modal.releasePointerCapture(e.pointerId);
        modal.removeEventListener("pointermove", onMove);
        modal.removeEventListener("pointerup", onUp);
        modal.removeEventListener("pointercancel", onUp);
      };
      modal.addEventListener("pointermove", onMove);
      modal.addEventListener("pointerup", onUp);
      modal.addEventListener("pointercancel", onUp);
    },
    [resolvedRect, setRect],
  );

  const onResizeStart = useCallback(
    (edge: "right" | "bottom" | "corner", e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      const target = e.currentTarget as HTMLElement;
      target.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const startRect = { ...resolvedRect };

      const prevSelect = document.body.style.userSelect;
      document.body.style.userSelect = "none";

      const container = overlayRef.current;
      const cw = container?.clientWidth ?? 9999;
      const ch = container?.clientHeight ?? 9999;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const next = { ...startRect };
        if (edge === "right" || edge === "corner") {
          next.width = Math.min(cw - startRect.x, Math.max(MIN_W, startRect.width + dx));
        }
        if (edge === "bottom" || edge === "corner") {
          next.height = Math.min(ch - startRect.y, Math.max(MIN_H, startRect.height + dy));
        }
        setRect(next);
      };
      const onUp = () => {
        document.body.style.userSelect = prevSelect;
        target.releasePointerCapture(e.pointerId);
        target.removeEventListener("pointermove", onMove);
        target.removeEventListener("pointerup", onUp);
        target.removeEventListener("pointercancel", onUp);
      };
      target.addEventListener("pointermove", onMove);
      target.addEventListener("pointerup", onUp);
      target.addEventListener("pointercancel", onUp);
    },
    [resolvedRect, setRect],
  );

  return { overlayRef, rect, resolvedRect, setRect, onDragStart, onResizeStart };
}
