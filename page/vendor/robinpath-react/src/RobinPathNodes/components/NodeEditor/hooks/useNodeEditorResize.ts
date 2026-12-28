import { useState, useCallback, useEffect, useRef } from "react";
import { NODE_EDITOR_MIN_WIDTH } from "../../../atoms/settings";

export function useNodeEditorResize(placement: "right" | "left" | "bottom" | "floating" | "mini") {
  const [width, setWidth] = useState(NODE_EDITOR_MIN_WIDTH);
  const [height, setHeight] = useState(300);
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
        startDimension: placement === "bottom" ? height : width,
      };
    },
    [placement, height, width]
  );

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!resizeRef.current) return;
      const { startX, startY, startDimension } = resizeRef.current;

      if (placement === "right") {
        const delta = startX - e.clientX;
        setWidth(
          Math.max(
            NODE_EDITOR_MIN_WIDTH,
            Math.min(window.innerWidth - 100, startDimension + delta)
          )
        );
      } else if (placement === "left") {
        const delta = e.clientX - startX;
        setWidth(
          Math.max(
            NODE_EDITOR_MIN_WIDTH,
            Math.min(window.innerWidth - 100, startDimension + delta)
          )
        );
      } else if (placement === "bottom") {
        const delta = startY - e.clientY;
        setHeight(
          Math.max(
            100,
            Math.min(window.innerHeight - 100, startDimension + delta)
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
  }, [isResizing, placement]);

  return { width, height, startResize, isResizing };
}
