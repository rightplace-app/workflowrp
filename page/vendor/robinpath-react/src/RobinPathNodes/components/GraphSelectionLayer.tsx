import React from "react";

export interface SelectionBoxState {
  active: boolean;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

export interface GraphSelectionLayerProps {
  /** Current selection-box state from `useSelectionBox`. */
  selectionBox: SelectionBoxState | null | undefined;
  /** Active tab id. Selection box is suppressed on the React-Flow main tab. */
  activeTab: string;
}

/**
 * Drag-to-select rectangle overlay for legacy (non React-Flow) tab views.
 *
 * BEM block: `comp-rp-selection-box`.
 */
export function GraphSelectionLayer({ selectionBox, activeTab }: GraphSelectionLayerProps) {
  if (!selectionBox?.active || activeTab === "main") return null;

  return (
    <div
      className="comp-rp-selection-box"
      style={{
        left: Math.min(selectionBox.startX, selectionBox.currentX),
        top: Math.min(selectionBox.startY, selectionBox.currentY),
        width: Math.abs(selectionBox.currentX - selectionBox.startX),
        height: Math.abs(selectionBox.currentY - selectionBox.startY),
      }}
    />
  );
}
