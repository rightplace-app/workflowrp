/**
 * Hook for managing draggable/resizable window behavior
 * Used by ThemeEditor and other floating windows
 */

import { localStorage } from "../../../shims/storage";
import { useState, useEffect, useRef, useCallback } from "react";

interface Position {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface ResizeStart {
  x: number;
  y: number;
  width: number;
  height: number;
  left: number;
  top: number;
}

export type ResizeDirection = "nw" | "ne" | "sw" | "se";

interface UseWindowDraggingOptions {
  /** Storage key for persisting position */
  positionStorageKey?: string;
  /** Storage key for persisting size */
  sizeStorageKey?: string;
  /** Default width */
  defaultWidth: number;
  /** Default height */
  defaultHeight: number;
  /** Minimum width */
  minWidth: number;
  /** Minimum height */
  minHeight: number;
  /** Whether the window is open */
  isOpen: boolean;
}

interface UseWindowDraggingReturn {
  position: Position;
  size: Size;
  isDragging: boolean;
  isResizing: boolean;
  menuRef: React.RefObject<HTMLDivElement>;
  handleDragBarMouseDown: (e: React.MouseEvent) => void;
  handleResizeMouseDown: (e: React.MouseEvent, direction: ResizeDirection) => void;
  setPosition: (position: Position) => void;
  setSize: (size: Size) => void;
}

// Load position from localStorage
function loadPosition(key: string): Position | null {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error("Failed to load window position:", e);
  }
  return null;
}

// Save position to localStorage
function savePosition(key: string, position: Position): void {
  try {
    localStorage.setItem(key, JSON.stringify(position));
  } catch (e) {
    console.error("Failed to save window position:", e);
  }
}

// Load size from localStorage
function loadSize(key: string): Size | null {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error("Failed to load window size:", e);
  }
  return null;
}

// Save size to localStorage
function saveSize(key: string, size: Size): void {
  try {
    localStorage.setItem(key, JSON.stringify(size));
  } catch (e) {
    console.error("Failed to save window size:", e);
  }
}

export function useWindowDragging({
  positionStorageKey,
  sizeStorageKey,
  defaultWidth,
  defaultHeight,
  minWidth,
  minHeight,
  isOpen,
}: UseWindowDraggingOptions): UseWindowDraggingReturn {
  const [position, setPosition] = useState<Position>(() => {
    if (positionStorageKey) {
      const saved = loadPosition(positionStorageKey);
      if (saved) return saved;
    }
    return { x: 0, y: 0 };
  });

  const [size, setSize] = useState<Size>(() => {
    if (sizeStorageKey) {
      const saved = loadSize(sizeStorageKey);
      if (saved) return saved;
    }
    return { width: defaultWidth, height: defaultHeight };
  });

  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [resizeStart, setResizeStart] = useState<ResizeStart>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    left: 0,
    top: 0,
  });
  const [resizeDirection, setResizeDirection] = useState<ResizeDirection | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const hasInitializedRef = useRef(false);

  // Initialize position to center of screen (only when first opened and no saved position exists)
  useEffect(() => {
    if (isOpen && !hasInitializedRef.current) {
      const timer = setTimeout(() => {
        if (position.x === 0 && position.y === 0) {
          const centeredPosition = {
            x: window.innerWidth / 2 - size.width / 2 + window.scrollX,
            y: window.innerHeight / 2 - size.height / 2 + window.scrollY,
          };
          setPosition(centeredPosition);
          if (positionStorageKey) {
            savePosition(positionStorageKey, centeredPosition);
          }
        }
        hasInitializedRef.current = true;
      }, 0);

      return () => clearTimeout(timer);
    } else if (!isOpen) {
      hasInitializedRef.current = false;
    }
  }, [isOpen, size.width, size.height, position.x, position.y, positionStorageKey]);

  // Save position to localStorage when it changes
  useEffect(() => {
    if (positionStorageKey && hasInitializedRef.current && position.x !== 0 && position.y !== 0) {
      savePosition(positionStorageKey, position);
    }
  }, [position, positionStorageKey]);

  // Save size to localStorage when it changes
  useEffect(() => {
    if (sizeStorageKey && hasInitializedRef.current && size.width > 0 && size.height > 0) {
      saveSize(sizeStorageKey, size);
    }
  }, [size, sizeStorageKey]);

  // Drag handlers
  const handleDragBarMouseDown = useCallback((e: React.MouseEvent) => {
    if (!menuRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = menuRef.current.getBoundingClientRect();
    setIsDragging(true);
    setDragOffset({
      x: e.clientX - rect.left - window.scrollX,
      y: e.clientY - rect.top - window.scrollY,
    });
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      setPosition({
        x: e.clientX - dragOffset.x,
        y: e.clientY - dragOffset.y,
      });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, dragOffset]);

  // Save position when dragging ends
  useEffect(() => {
    if (positionStorageKey && !isDragging && hasInitializedRef.current && position.x !== 0 && position.y !== 0) {
      savePosition(positionStorageKey, position);
    }
  }, [isDragging, position, positionStorageKey]);

  // Resize handlers
  const handleResizeMouseDown = useCallback((e: React.MouseEvent, direction: ResizeDirection) => {
    if (!menuRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = menuRef.current.getBoundingClientRect();
    setIsResizing(true);
    setResizeDirection(direction);
    setResizeStart({
      x: e.clientX,
      y: e.clientY,
      width: rect.width,
      height: rect.height,
      left: position.x,
      top: position.y,
    });
  }, [position.x, position.y]);

  useEffect(() => {
    if (!isResizing || !resizeDirection) return;

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      const deltaX = e.clientX - resizeStart.x;
      const deltaY = e.clientY - resizeStart.y;

      let newWidth = resizeStart.width;
      let newHeight = resizeStart.height;
      let newLeft = resizeStart.left;
      let newTop = resizeStart.top;

      switch (resizeDirection) {
        case "nw": // top-left
          newWidth = Math.max(minWidth, resizeStart.width - deltaX);
          newHeight = Math.max(minHeight, resizeStart.height - deltaY);
          newLeft = resizeStart.left + (resizeStart.width - newWidth);
          newTop = resizeStart.top + (resizeStart.height - newHeight);
          break;
        case "ne": // top-right
          newWidth = Math.max(minWidth, resizeStart.width + deltaX);
          newHeight = Math.max(minHeight, resizeStart.height - deltaY);
          newTop = resizeStart.top + (resizeStart.height - newHeight);
          break;
        case "sw": // bottom-left
          newWidth = Math.max(minWidth, resizeStart.width - deltaX);
          newHeight = Math.max(minHeight, resizeStart.height + deltaY);
          newLeft = resizeStart.left + (resizeStart.width - newWidth);
          break;
        case "se": // bottom-right
          newWidth = Math.max(minWidth, resizeStart.width + deltaX);
          newHeight = Math.max(minHeight, resizeStart.height + deltaY);
          break;
      }

      setSize({ width: newWidth, height: newHeight });
      setPosition({ x: newLeft, y: newTop });
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      setResizeDirection(null);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing, resizeStart, resizeDirection, minWidth, minHeight]);

  // Save size when resizing ends
  useEffect(() => {
    if (sizeStorageKey && !isResizing && hasInitializedRef.current && size.width > 0 && size.height > 0) {
      saveSize(sizeStorageKey, size);
    }
  }, [isResizing, size, sizeStorageKey]);

  return {
    position,
    size,
    isDragging,
    isResizing,
    menuRef: menuRef as React.RefObject<HTMLDivElement>,
    handleDragBarMouseDown,
    handleResizeMouseDown,
    setPosition,
    setSize,
  };
}
