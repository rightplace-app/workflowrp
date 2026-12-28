import { useState, useCallback, RefObject } from "react";

export interface SelectionBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  active: boolean;
}

interface SelectionCallbacks {
  onSingleSelect: (nodeKey: string) => void;
  onMultiSelect: (nodeKeys: string[]) => void;
  onClearSelection: () => void;
}

interface UseSelectionBoxOptions {
  containerRef: RefObject<HTMLDivElement | null>;
  nodesContainerRef: RefObject<HTMLDivElement | null>;
  activeTab: string;
  isSpacePressed: boolean;
  callbacks: SelectionCallbacks;
}

interface UseSelectionBoxResult {
  selectionBox: SelectionBox | null;
  handleContainerMouseDown: (e: React.MouseEvent) => void;
  handleContainerMouseMove: (e: React.MouseEvent) => void;
  handleContainerMouseUp: (e?: React.MouseEvent) => void;
}

/**
 * Hook for handling selection box drag behavior on the graph canvas.
 * Allows users to drag-select multiple nodes by drawing a rectangle.
 */
export function useSelectionBox({
  containerRef,
  nodesContainerRef,
  activeTab,
  isSpacePressed,
  callbacks,
}: UseSelectionBoxOptions): UseSelectionBoxResult {
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);

  const handleContainerMouseDown = useCallback(
    (e: React.MouseEvent) => {
      // Don't start selection if space is pressed (panning mode)
      if (isSpacePressed) return;
      // Only left mouse button
      if (e.button !== 0) return;

      const target = e.target as HTMLElement;
      // Don't start selection if clicking on interactive elements
      if (
        target.closest(".comp-rp-ast-node__box") ||
        target.closest("button") ||
        target.closest(".robinpath-ast-tab") ||
        target.closest(".panel-rp-node-editor") ||
        target.closest(".comp-rp-connection__plus-button")
      ) {
        return;
      }

      const rect = e.currentTarget.getBoundingClientRect();
      setSelectionBox({
        startX: e.clientX - rect.left,
        startY: e.clientY - rect.top,
        currentX: e.clientX - rect.left,
        currentY: e.clientY - rect.top,
        active: true,
      });
    },
    [isSpacePressed]
  );

  const handleContainerMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!selectionBox?.active) return;

      const rect = e.currentTarget.getBoundingClientRect();
      setSelectionBox((prev) =>
        prev
          ? {
              ...prev,
              currentX: e.clientX - rect.left,
              currentY: e.clientY - rect.top,
            }
          : null
      );
    },
    [selectionBox?.active]
  );

  const handleContainerMouseUp = useCallback(
    (e?: React.MouseEvent) => {
      if (!selectionBox?.active) {
        setSelectionBox(null);
        return;
      }

      // Calculate selection box bounds
      const boxLeft = Math.min(selectionBox.startX, selectionBox.currentX);
      const boxTop = Math.min(selectionBox.startY, selectionBox.currentY);
      const boxRight = Math.max(selectionBox.startX, selectionBox.currentX);
      const boxBottom = Math.max(selectionBox.startY, selectionBox.currentY);
      const boxWidth = boxRight - boxLeft;
      const boxHeight = boxBottom - boxTop;

      // Only process selection if box is significant (not just a click)
      if (boxWidth > 10 && boxHeight > 10 && nodesContainerRef.current && containerRef.current) {
        const containerRect = containerRef.current.getBoundingClientRect();
        const nodeElements = nodesContainerRef.current.querySelectorAll("[data-node-key]");

        const selectedKeys: string[] = [];

        nodeElements.forEach((nodeElement) => {
          const htmlElement = nodeElement as HTMLElement;
          const nodeKey = htmlElement.getAttribute("data-node-key");

          // Skip the current tab's parent node when in a tab view
          // This prevents selecting the def/do block when selecting its children
          if (activeTab !== "main" && nodeKey === activeTab) {
            return;
          }

          const nodeRect = htmlElement.getBoundingClientRect();

          // Convert node position to container-relative coordinates
          const nodeLeft = nodeRect.left - containerRect.left;
          const nodeTop = nodeRect.top - containerRect.top;
          const nodeRight = nodeRect.right - containerRect.left;
          const nodeBottom = nodeRect.bottom - containerRect.top;

          // Check if node intersects with selection box
          const intersects = !(
            nodeRight < boxLeft ||
            nodeLeft > boxRight ||
            nodeBottom < boxTop ||
            nodeTop > boxBottom
          );

          if (intersects && nodeKey) {
            selectedKeys.push(nodeKey);
          }
        });

        if (selectedKeys.length > 0) {
          // Filter out parent containers - if a node fully contains other selected nodes, exclude it
          // This prevents selecting onBlock/ifBlock when only their children are meant to be selected
          const filteredKeys = selectedKeys.filter((key) => {
            const element = nodesContainerRef.current?.querySelector(
              `[data-node-key="${key}"]`
            ) as HTMLElement;
            if (!element) return true;
            const elementRect = element.getBoundingClientRect();

            // Check if this element fully contains any other selected element
            const containsOther = selectedKeys.some((otherKey) => {
              if (otherKey === key) return false;
              const otherElement = nodesContainerRef.current?.querySelector(
                `[data-node-key="${otherKey}"]`
              ) as HTMLElement;
              if (!otherElement) return false;
              const otherRect = otherElement.getBoundingClientRect();

              // Check if element fully contains otherElement
              return (
                elementRect.left <= otherRect.left &&
                elementRect.right >= otherRect.right &&
                elementRect.top <= otherRect.top &&
                elementRect.bottom >= otherRect.bottom
              );
            });

            // Exclude this node if it contains other selected nodes (it's a parent container)
            return !containsOther;
          });

          if (filteredKeys.length === 1) {
            callbacks.onSingleSelect(filteredKeys[0]);
          } else if (filteredKeys.length > 1) {
            callbacks.onMultiSelect(filteredKeys);
          }
        }
      } else {
        // Click on empty background (small box = just a click) - unselect all nodes
        callbacks.onClearSelection();
      }

      setSelectionBox(null);
    },
    [selectionBox, nodesContainerRef, containerRef, activeTab, callbacks]
  );

  return {
    selectionBox,
    handleContainerMouseDown,
    handleContainerMouseMove,
    handleContainerMouseUp,
  };
}
