import React from "react";
import { NodeEditor } from "./NodeEditor/index";
import type { FloatingRect } from "../hooks/useGraphFloatingRect";

export interface GraphFloatingEditorProps {
  /** Overlay container ref (provided by useGraphFloatingRect). */
  overlayRef: React.RefObject<HTMLDivElement>;
  /** Resolved + clamped rect for modal positioning. */
  resolvedRect: FloatingRect;
  /** When true, modal collapses to content height (Add-Node mode). */
  isAddMode: boolean;
  /** Pointer-down on header → starts drag. */
  onDragStart: (e: React.PointerEvent) => void;
  /** Pointer-down on resize handle → starts resize. */
  onResizeStart: (edge: "right" | "bottom" | "corner", e: React.PointerEvent) => void;
  /** Props forwarded to the inner NodeEditor. */
  nodeEditorProps: React.ComponentProps<typeof NodeEditor>;
}

/**
 * Draggable, resizable floating-modal wrapper around `NodeEditor`.
 * Shrinks-to-fit and disables resize handles in Add-Node mode.
 *
 * BEM block: `pane-rp-floating-editor-modal`.
 */
export function GraphFloatingEditor({
  overlayRef,
  resolvedRect,
  isAddMode,
  onDragStart,
  onResizeStart,
  nodeEditorProps,
}: GraphFloatingEditorProps) {
  return (
    <div className="pane-rp-floating-editor-modal__overlay" ref={overlayRef}>
      <div
        className={
          "pane-rp-floating-editor-modal" +
          (isAddMode ? " pane-rp-floating-editor-modal--addmode" : "")
        }
        style={{
          left: resolvedRect.x,
          top: resolvedRect.y,
          width: resolvedRect.width,
          ...(isAddMode ? {} : { height: resolvedRect.height }),
        }}
        onPointerDown={(e) => {
          // Drag only when grabbing the header — not buttons inside it
          const target = e.target as HTMLElement;
          if (target.closest(".panel-rp-node-editor__header") && !target.closest("button")) {
            onDragStart(e);
          }
        }}
      >
        <NodeEditor {...nodeEditorProps} />
        {!isAddMode && (
          <>
            <div
              className="pane-rp-floating-editor-modal__resize-edge pane-rp-floating-editor-modal__resize-edge--right"
              onPointerDown={(e) => onResizeStart("right", e)}
            />
            <div
              className="pane-rp-floating-editor-modal__resize-edge pane-rp-floating-editor-modal__resize-edge--bottom"
              onPointerDown={(e) => onResizeStart("bottom", e)}
            />
            <div
              className="pane-rp-floating-editor-modal__resize-edge pane-rp-floating-editor-modal__resize-edge--corner"
              onPointerDown={(e) => onResizeStart("corner", e)}
            />
          </>
        )}
      </div>
    </div>
  );
}
