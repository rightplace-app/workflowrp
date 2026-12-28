import { useState, useCallback, useEffect, useRef } from "react";
import { NODE_EDITOR_MIN_WIDTH } from "../atoms/settings";

export function usePanelResize(
  placement: "right" | "left" | "bottom" | "top" | "off",
  initialWidth: number = 400,
  initialHeight: number = 300,
  minWidth: number = NODE_EDITOR_MIN_WIDTH,
  /**
   * Optional dynamic upper bound on the panel's width / height. Pass a
   * function so the limit can be recomputed each mousemove (e.g. to
   * keep a sibling pane above its own min-width). Falls back to the
   * old `window.innerWidth - 100` behavior when omitted.
   */
  getMaxDimension?: () => number
) {
  const [width, setWidth] = useState(initialWidth);
  const [height, setHeight] = useState(initialHeight);
  const [isResizing, setIsResizing] = useState(false);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    startDimension: number;
  } | null>(null);

  const startResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsResizing(true);
      resizeRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startDimension: (placement === "bottom" || placement === "top") ? height : width,
      };
    },
    [placement, height, width]
  );

  useEffect(() => {
    if (!isResizing || placement === "off") return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!resizeRef.current) return;
      const { startX, startY, startDimension } = resizeRef.current;

      if (placement === "right") {
        const delta = startX - e.clientX;
        const max = getMaxDimension ? getMaxDimension() : window.innerWidth - 100;
        setWidth(
          Math.max(minWidth, Math.min(max, startDimension + delta))
        );
      } else if (placement === "left") {
        const delta = e.clientX - startX;
        const max = getMaxDimension ? getMaxDimension() : window.innerWidth - 100;
        setWidth(
          Math.max(minWidth, Math.min(max, startDimension + delta))
        );
      } else if (placement === "bottom") {
        const delta = startY - e.clientY;
        setHeight(
          Math.max(
            100,
            Math.min(window.innerHeight - 100, startDimension + delta)
          )
        );
      } else if (placement === "top") {
        const deltaY = e.clientY - startY;
        setHeight(
          Math.max(
            100,
            Math.min(window.innerHeight - 100, startDimension + deltaY)
          )
        );
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      resizeRef.current = null;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing, placement, getMaxDimension, minWidth]);

  return { width, height, startResize, isResizing };
}
