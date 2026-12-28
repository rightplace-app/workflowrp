import React from "react";
import { FiClipboard, FiRotateCcw, FiRotateCw } from "react-icons/fi";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
const modKey = isMac ? "⌘" : "Ctrl";

export interface EmptyBoxContextMenuProps {
  position: { x: number; y: number };
  /** Pixel offset of the portal container so positions can be made portal-relative. */
  portalOffset: { x: number; y: number };
  /** Whether the clipboard has content (Paste enabled when truthy). */
  hasClipboard: boolean;
  onPaste: () => void;
  /** Undo / Redo — most-requested action on the empty-state menu so a
   *  user who deleted their last node can immediately get it back. */
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onClose: () => void;
}

/**
 * Tiny ad-hoc menu shown when right-clicking an empty drop zone (canvas
 * or empty body of `def`/`for`/`do`). Only Paste is available.
 *
 * Reuses existing `.comp-rp-context-menu*` styles for visual parity
 * with the main NodeContextMenu — full BEM rename happens in the wider
 * CSS sweep.
 */
export function EmptyBoxContextMenu({
  position,
  portalOffset,
  hasClipboard,
  onPaste,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onClose,
}: EmptyBoxContextMenuProps) {
  const left = position.x - portalOffset.x;
  const top = position.y - portalOffset.y;

  return (
    <div
      className="comp-rp-context-menu"
      style={{ position: "absolute", left, top, zIndex: 10000, pointerEvents: "auto" }}
      onClick={(e) => e.stopPropagation()}
    >
      {onUndo && (
        <button
          className="comp-rp-context-menu__item"
          onClick={onUndo}
          disabled={!canUndo}
          title={canUndo ? "Undo last change" : "Nothing to undo"}
        >
          <FiRotateCcw className="comp-rp-context-menu__icon" />
          <span>Undo</span>
          <span className="comp-rp-context-menu__shortcut">{modKey}+Z</span>
        </button>
      )}
      {onRedo && (
        <button
          className="comp-rp-context-menu__item"
          onClick={onRedo}
          disabled={!canRedo}
          title={canRedo ? "Redo last undone change" : "Nothing to redo"}
        >
          <FiRotateCw className="comp-rp-context-menu__icon" />
          <span>Redo</span>
          <span className="comp-rp-context-menu__shortcut">Shift+{modKey}+Z</span>
        </button>
      )}
      {(onUndo || onRedo) && <div className="comp-rp-context-menu__divider" />}
      <button
        className={`comp-rp-context-menu__item ${!hasClipboard ? "comp-rp-context-menu__item-disabled" : ""}`}
        onClick={onPaste}
        disabled={!hasClipboard}
      >
        <FiClipboard className="comp-rp-context-menu__icon" />
        <span>Paste</span>
      </button>
      {/* Backdrop to close menu */}
      <div
        style={{
          position: "absolute",
          top: -top,
          left: -left,
          width: "100vw",
          height: "100vh",
          zIndex: -1,
        }}
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
    </div>
  );
}
