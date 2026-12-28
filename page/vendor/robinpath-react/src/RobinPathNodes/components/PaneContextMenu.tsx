/**
 * Right-click menu for the empty canvas (no node under cursor, no
 * selection). Hosts auto-arrange / recenter / orientation toggles —
 * the actions that operate on the canvas as a whole rather than a
 * single node.
 */

import React, { useEffect, useRef } from "react";
import { FiMaximize2, FiRotateCcw, FiRotateCw } from "react-icons/fi";
import { PiTreeStructure, PiBroom } from "react-icons/pi";
import { VscClippy } from "react-icons/vsc";
import { usePortalPositionOffset } from "../contexts/PortalContext";
import type { LayoutMode } from "./NodeContextMenu";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
const modKey = isMac ? "⌘" : "Ctrl";

export interface PaneContextMenuProps {
  position: { x: number; y: number };
  layoutMode: LayoutMode;
  onAutoArrange: () => void;
  onRecenter: () => void;
  onSetLayoutMode: (mode: LayoutMode) => void;
  /** Append the clipboard contents to the end of the current scope. */
  onPasteAtEnd?: () => void;
  /** Show / hide the Paste at End item. */
  canPasteAtEnd?: boolean;
  /** Undo / Redo — surfaced when the host has any history. Disabled
   *  state driven by `canUndo` / `canRedo`. Crucial on the empty-pane
   *  menu so a user who just deleted their last node can still undo. */
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onClose: () => void;
}

export const PaneContextMenu: React.FC<PaneContextMenuProps> = ({
  position,
  layoutMode,
  onAutoArrange,
  onRecenter,
  onSetLayoutMode,
  onPasteAtEnd,
  canPasteAtEnd,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onClose,
}) => {
  const portalOffset = usePortalPositionOffset();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [onClose]);

  // Keep menu in viewport
  useEffect(() => {
    if (menuRef.current) {
      const menu = menuRef.current;
      const rect = menu.getBoundingClientRect();
      if (rect.right > window.innerWidth) {
        menu.style.left = `${position.x - rect.width}px`;
      }
      if (rect.bottom > window.innerHeight) {
        menu.style.top = `${position.y - rect.height}px`;
      }
    }
  }, [position]);

  const click = (action: () => void) => {
    action();
    onClose();
  };

  const isVertical = layoutMode === "vertical";

  return (
    <div
      ref={menuRef}
      className="comp-rp-context-menu"
      style={{
        position: "absolute",
        left: position.x - portalOffset.x,
        top: position.y - portalOffset.y,
        zIndex: 10000,
        pointerEvents: "auto",
      }}
    >
      <div className="comp-rp-context-menu__content">
        {/* Undo / Redo — at the very top so it's the first thing a user
            who just emptied the canvas reaches for. Always rendered
            when handlers exist (greyed when there's nothing to do). */}
        {(onUndo || onRedo) && (
          <>
            {onUndo && (
              <button
                className="comp-rp-context-menu__item"
                onClick={() => click(onUndo)}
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
                onClick={() => click(onRedo)}
                disabled={!canRedo}
                title={canRedo ? "Redo last undone change" : "Nothing to redo"}
              >
                <FiRotateCw className="comp-rp-context-menu__icon" />
                <span>Redo</span>
                <span className="comp-rp-context-menu__shortcut">Shift+{modKey}+Z</span>
              </button>
            )}
            <div className="comp-rp-context-menu__divider" />
          </>
        )}

        {canPasteAtEnd && onPasteAtEnd && (
          <>
            <button
              className="comp-rp-context-menu__item"
              onClick={() => click(onPasteAtEnd)}
              title="Append clipboard contents to the end of the current scope"
            >
              <VscClippy className="comp-rp-context-menu__icon" />
              <span>Paste at End</span>
            </button>
            <div className="comp-rp-context-menu__divider" />
          </>
        )}

        <button
          className="comp-rp-context-menu__item"
          onClick={() => click(onAutoArrange)}
          title="Strip all custom positions and re-run auto-layout"
        >
          <PiBroom className="comp-rp-context-menu__icon" />
          <span>Auto Arrange</span>
        </button>

        <button
          className="comp-rp-context-menu__item"
          onClick={() => click(onRecenter)}
          title="Fit all nodes into view"
        >
          <FiMaximize2 className="comp-rp-context-menu__icon" />
          <span>Recenter</span>
        </button>

        <div className="comp-rp-context-menu__divider" />

        <button
          className="comp-rp-context-menu__item"
          onClick={() => click(() => onSetLayoutMode("vertical"))}
        >
          <PiTreeStructure className="comp-rp-context-menu__icon comp-rp-layout-icon vertical" />
          <span>Vertical Layout</span>
          {isVertical && (
            <span className="comp-rp-context-menu__shortcut">✓</span>
          )}
        </button>
        <button
          className="comp-rp-context-menu__item"
          onClick={() => click(() => onSetLayoutMode("horizontal"))}
        >
          <PiTreeStructure className="comp-rp-context-menu__icon comp-rp-layout-icon horizontal" />
          <span>Horizontal Layout</span>
          {!isVertical && (
            <span className="comp-rp-context-menu__shortcut">✓</span>
          )}
        </button>
      </div>
    </div>
  );
};
