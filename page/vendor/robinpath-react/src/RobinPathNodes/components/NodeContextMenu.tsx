import React, { useEffect, useRef, useState } from 'react';
import { FiCopy, FiScissors, FiClipboard, FiTrash2, FiPlus, FiChevronRight, FiArrowUp, FiArrowDown, FiArrowLeft, FiArrowRight, FiBox, FiCheck, FiX, FiCrosshair, FiRotateCcw, FiRotateCw } from 'react-icons/fi';
import { HiOutlineDuplicate } from 'react-icons/hi';
import { VscReplaceAll } from 'react-icons/vsc';
import { LuExternalLink } from 'react-icons/lu';
import { usePortalPositionOffset } from '../contexts/PortalContext';

export interface ContextMenuPosition {
  x: number;
  y: number;
}

export interface RecentNodeItem {
  nodeType: string;
  moduleName: string;
  methodName: string;
}

export type LayoutMode = 'horizontal' | 'vertical';

const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent);
const modKey = isMac ? '⌘' : 'Ctrl';

export interface NodeContextMenuProps {
  position: ContextMenuPosition;
  hasClipboard: boolean;
  canWrapAsGroup?: boolean;
  canUnwrapGroup?: boolean;
  isRunnable?: boolean;
  /** Anchor of an inside-view tab (the parent that owns the body
   *  shown in this canvas). Anchors lose Add-Before and Cut since
   *  they're a representation of the tab, not part of the body. */
  isTabAnchor?: boolean;
  isDisabled?: boolean;
  onToggleDisabled?: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPasteBefore: () => void;
  onPasteAfter: () => void;
  onReplace: () => void;
  onDelete: () => void;
  /** Strip `@pos` from this node and let elk recompute its layout. */
  onResetPosition?: () => void;
  /** True when the node has a `@pos` decorator — drives the
   *  Reset Position item's enabled state. */
  hasPosOverride?: boolean;
  onWrapAsGroup: (title?: string, description?: string) => void;
  onUnwrapGroup: () => void;
  onRunBlock?: () => void;
  onRunFromHere?: () => void;
  onRunUpToHere?: () => void;
  onClose: () => void;
  recentNodes?: RecentNodeItem[];
  onAddBefore?: (moduleName: string, methodName: string) => void;
  onAddAfter?: (moduleName: string, methodName: string) => void;
  onOpenAddMode?: (position: 'before' | 'after') => void;
  /** Parent-block-only: opens the node's child body in a dedicated
   *  tab. Same handler the top-right overhang icon uses. */
  onEditChildren?: () => void;
  /** Undo / Redo — surfaced in the menu when the host has any history
   *  to restore. Disabled state is driven by `canUndo` / `canRedo`. */
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  layoutMode?: LayoutMode;
}

export const NodeContextMenu: React.FC<NodeContextMenuProps> = ({
  position,
  hasClipboard,
  canWrapAsGroup = true,
  canUnwrapGroup = false,
  isRunnable = false,
  isTabAnchor = false,
  isDisabled = false,
  onToggleDisabled,
  onDuplicate,
  onCopy,
  onCut,
  onPasteBefore,
  onPasteAfter,
  onReplace,
  onDelete,
  onResetPosition,
  hasPosOverride = false,
  onWrapAsGroup,
  onUnwrapGroup,
  onRunBlock,
  onRunFromHere,
  onRunUpToHere,
  onClose,
  recentNodes = [],
  onAddBefore,
  onAddAfter,
  onOpenAddMode,
  onEditChildren,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  layoutMode = 'vertical',
}) => {
  const portalOffset = usePortalPositionOffset();
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const submenuTimeoutRef = useRef<number | null>(null);

  // Inline group input state
  const [showGroupInput, setShowGroupInput] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const groupTitleInputRef = useRef<HTMLInputElement>(null);

  // Get icons based on layout mode
  const BeforeIcon = layoutMode === 'horizontal' ? FiArrowLeft : FiArrowUp;
  const AfterIcon = layoutMode === 'horizontal' ? FiArrowRight : FiArrowDown;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  // Adjust position to keep menu in viewport
  useEffect(() => {
    if (menuRef.current) {
      const menu = menuRef.current;
      const rect = menu.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      if (rect.right > viewportWidth) {
        menu.style.left = `${position.x - rect.width}px`;
      }
      if (rect.bottom > viewportHeight) {
        menu.style.top = `${position.y - rect.height}px`;
      }
    }
  }, [position]);

  const handleItemClick = (action: () => void) => {
    action();
    onClose();
  };

  const handleSubmenuEnter = (submenuId: string) => {
    if (submenuTimeoutRef.current) {
      clearTimeout(submenuTimeoutRef.current);
      submenuTimeoutRef.current = null;
    }
    setActiveSubmenu(submenuId);
  };

  const handleSubmenuLeave = () => {
    submenuTimeoutRef.current = window.setTimeout(() => {
      setActiveSubmenu(null);
    }, 100);
  };

  const handleAddNodeClick = (type: 'before' | 'after', moduleName: string, methodName: string) => {
    if (type === 'before' && onAddBefore) {
      onAddBefore(moduleName, methodName);
    } else if (type === 'after' && onAddAfter) {
      onAddAfter(moduleName, methodName);
    }
    onClose();
  };

  const handleOpenAddMode = (position: 'before' | 'after') => {
    if (onOpenAddMode) {
      onOpenAddMode(position);
    }
    onClose();
  };

  // Clean up timeout on unmount
  useEffect(() => {
    return () => {
      if (submenuTimeoutRef.current) {
        clearTimeout(submenuTimeoutRef.current);
      }
    };
  }, []);

  const hasAddMenu = onOpenAddMode || (recentNodes.length > 0 && (onAddBefore || onAddAfter));
  const hasRecentNodes = recentNodes.length > 0;

  // Focus title input when group input mode is shown
  useEffect(() => {
    if (showGroupInput && groupTitleInputRef.current) {
      groupTitleInputRef.current.focus();
    }
  }, [showGroupInput]);

  const handleWrapAsGroupClick = () => {
    setShowGroupInput(true);
  };

  const handleGroupInputConfirm = () => {
    if (!groupTitle || !groupTitle.trim()) return; // Title is required
    onWrapAsGroup(groupTitle.trim(), (groupDescription || '').trim() || undefined);
    onClose();
  };

  const handleGroupInputCancel = () => {
    setShowGroupInput(false);
    setGroupTitle('');
    setGroupDescription('');
  };

  const handleGroupInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (groupTitle && groupTitle.trim()) {
        handleGroupInputConfirm();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handleGroupInputCancel();
    }
  };

  // When showing group input, only show the form
  if (showGroupInput) {
    return (
      <div
        ref={menuRef}
        className="comp-rp-context-menu comp-rp-context-menu__wide"
        style={{
          position: 'absolute',
          left: position.x - portalOffset.x,
          top: position.y - portalOffset.y,
          zIndex: 10000,
          pointerEvents: 'auto',
        }}
      >
        <div className="comp-rp-context-menu__content">
          <div className="comp-rp-context-menu__group-input">
            <div className="comp-rp-context-menu__group-input-header">
              <FiBox className="comp-rp-context-menu__icon" />
              <span>Wrap as Do Block</span>
            </div>
            <input
              ref={groupTitleInputRef}
              type="text"
              className="comp-rp-context-menu__group-input-title"
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              onKeyDown={handleGroupInputKeyDown}
              placeholder="Title (required)"
            />
            <textarea
              className="comp-rp-context-menu__group-input-desc"
              value={groupDescription}
              onChange={(e) => setGroupDescription(e.target.value)}
              onKeyDown={handleGroupInputKeyDown}
              placeholder="Description (optional)"
              rows={2}
            />
            <div className="comp-rp-context-menu__group-input-actions">
              <button
                className="comp-rp-context-menu__group-input-btn comp-rp-context-menu__group-input-btn-cancel"
                onClick={handleGroupInputCancel}
                type="button"
              >
                <FiX />
              </button>
              <button
                className="comp-rp-context-menu__group-input-btn comp-rp-context-menu__group-input-btn-confirm"
                onClick={handleGroupInputConfirm}
                type="button"
                disabled={!groupTitle || !groupTitle.trim()}
              >
                <FiCheck />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      className="comp-rp-context-menu"
      style={{
        position: 'absolute',
        left: position.x - portalOffset.x,
        top: position.y - portalOffset.y,
        zIndex: 10000,
        pointerEvents: 'auto',
      }}
    >
      <div className="comp-rp-context-menu__content">
        {/* Edit children — top of the menu for parent blocks
            (def / for / on / do / node). Same icon as the node's
            top-right overhang. */}
        {onEditChildren && (
          <>
            <button
              className="comp-rp-context-menu__item"
              onClick={() => handleItemClick(onEditChildren)}
            >
              <LuExternalLink className="comp-rp-context-menu__icon" />
              <span>Edit children</span>
            </button>
            <div className="comp-rp-context-menu__separator" />
          </>
        )}
        {/* Add Before submenu — hidden on tab anchors since you can't
            insert a sibling above the parent representation. */}
        {hasAddMenu && !isTabAnchor && (
          <div
            className="comp-rp-context-menu__item-with-submenu"
            onMouseEnter={() => handleSubmenuEnter('add-before')}
            onMouseLeave={handleSubmenuLeave}
          >
            <button className="comp-rp-context-menu__item">
              <BeforeIcon className="comp-rp-context-menu__icon" />
              <span>Add Before</span>
              <FiChevronRight className="comp-rp-context-menu__chevron" />
            </button>
            {activeSubmenu === 'add-before' && (
              <div className="comp-rp-context-menu__submenu comp-rp-context-menu__submenu-add">
                {onOpenAddMode && (
                  <button
                    className="comp-rp-context-menu__item comp-rp-context-menu__add-new-btn"
                    onClick={() => handleOpenAddMode('before')}
                  >
                    <FiPlus className="comp-rp-context-menu__icon" />
                    <span>Add New...</span>
                  </button>
                )}
                {hasRecentNodes && (
                  <>
                    <div className="comp-rp-context-menu__submenu-section-label">Recently Used</div>
                    {recentNodes.map((node) => (
                      <button
                        key={`before-${node.nodeType}`}
                        className="comp-rp-context-menu__item"
                        onClick={() => handleAddNodeClick('before', node.moduleName, node.methodName)}
                      >
                        <span>{node.methodName}</span>
                        <span className="comp-rp-context-menu__module">{node.moduleName}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Add After submenu */}
        {hasAddMenu && (
          <div
            className="comp-rp-context-menu__item-with-submenu"
            onMouseEnter={() => handleSubmenuEnter('add-after')}
            onMouseLeave={handleSubmenuLeave}
          >
            <button className="comp-rp-context-menu__item">
              <AfterIcon className="comp-rp-context-menu__icon" />
              <span>Add After</span>
              <FiChevronRight className="comp-rp-context-menu__chevron" />
            </button>
            {activeSubmenu === 'add-after' && (
              <div className="comp-rp-context-menu__submenu comp-rp-context-menu__submenu-add">
                {onOpenAddMode && (
                  <button
                    className="comp-rp-context-menu__item comp-rp-context-menu__add-new-btn"
                    onClick={() => handleOpenAddMode('after')}
                  >
                    <FiPlus className="comp-rp-context-menu__icon" />
                    <span>Add New...</span>
                  </button>
                )}
                {hasRecentNodes && (
                  <>
                    <div className="comp-rp-context-menu__submenu-section-label">Recently Used</div>
                    {recentNodes.map((node) => (
                      <button
                        key={`after-${node.nodeType}`}
                        className="comp-rp-context-menu__item"
                        onClick={() => handleAddNodeClick('after', node.moduleName, node.methodName)}
                      >
                        <span>{node.methodName}</span>
                        <span className="comp-rp-context-menu__module">{node.moduleName}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {hasAddMenu && <div className="comp-rp-context-menu__divider" />}

        <button
          className="comp-rp-context-menu__item"
          onClick={() => handleItemClick(onDuplicate)}
        >
          <HiOutlineDuplicate className="comp-rp-context-menu__icon" />
          <span>Duplicate</span>
          <span className="comp-rp-context-menu__shortcut">{modKey}+D</span>
        </button>
        {canUnwrapGroup ? (
          <button
            className="comp-rp-context-menu__item"
            onClick={() => handleItemClick(onUnwrapGroup)}
          >
            <FiBox className="comp-rp-context-menu__icon" />
            <span>Unwrap Do Block</span>
          </button>
        ) : canWrapAsGroup && (
          <button
            className="comp-rp-context-menu__item"
            onClick={handleWrapAsGroupClick}
          >
            <FiBox className="comp-rp-context-menu__icon" />
            <span>Wrap as Do Block</span>
          </button>
        )}

        {/* ── Block control ── */}
        {onToggleDisabled && (
          <>
            <div className="comp-rp-context-menu__divider" />
            <button className="comp-rp-context-menu__item" onClick={() => handleItemClick(onToggleDisabled)}>
              {isDisabled ? (
                <>
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 5v6M5 8h6"/></svg>
                  <span>Enable Block</span>
                </>
              ) : (
                <>
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="6"/><path d="M5 8h6"/></svg>
                  <span>Disable Block</span>
                </>
              )}
            </button>
          </>
        )}

        {/* ── Execution options ── */}
        {isRunnable && (onRunBlock || onRunFromHere || onRunUpToHere) && (
          <>
            <div className="comp-rp-context-menu__divider" />
            {onRunBlock && (
              <button className="comp-rp-context-menu__item" onClick={() => handleItemClick(onRunBlock)}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2L14 8L4 14V2Z"/></svg>
                <span>Run This Block</span>
              </button>
            )}
            {onRunFromHere && (
              <button className="comp-rp-context-menu__item" onClick={() => handleItemClick(onRunFromHere)}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2L14 8L4 14V2Z"/><rect x="1" y="3" width="2" height="10" rx="0.5"/></svg>
                <span>Run From Here</span>
              </button>
            )}
            {onRunUpToHere && (
              <button className="comp-rp-context-menu__item" onClick={() => handleItemClick(onRunUpToHere)}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M2 2L12 8L2 14V2Z"/><rect x="13" y="3" width="2" height="10" rx="0.5"/></svg>
                <span>Run Up To Here</span>
              </button>
            )}
          </>
        )}

        <div className="comp-rp-context-menu__divider" />

        {/* Undo / Redo — show whenever the host supplies handlers,
            even if currently empty (greyed out). Surfacing them in
            the menu means users without keyboard chords (touchpad,
            mobile, A11y) can still get to history. */}
        {(onUndo || onRedo) && (
          <>
            {onUndo && (
              <button
                className="comp-rp-context-menu__item"
                onClick={() => handleItemClick(onUndo)}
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
                onClick={() => handleItemClick(onRedo)}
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

        <button
          className="comp-rp-context-menu__item"
          onClick={() => handleItemClick(onCopy)}
        >
          <FiCopy className="comp-rp-context-menu__icon" />
          <span>Copy</span>
          <span className="comp-rp-context-menu__shortcut">{modKey}+C</span>
        </button>
        {!isTabAnchor && (
          <button
            className="comp-rp-context-menu__item"
            onClick={() => handleItemClick(onCut)}
          >
            <FiScissors className="comp-rp-context-menu__icon" />
            <span>Cut</span>
            <span className="comp-rp-context-menu__shortcut">{modKey}+X</span>
          </button>
        )}

        {/* Paste submenu */}
        {hasClipboard && (
          <>
            <div
              className="comp-rp-context-menu__item-with-submenu"
              onMouseEnter={() => handleSubmenuEnter('paste')}
              onMouseLeave={handleSubmenuLeave}
            >
              <button className="comp-rp-context-menu__item">
                <FiClipboard className="comp-rp-context-menu__icon" />
                <span>Paste</span>
                <FiChevronRight className="comp-rp-context-menu__chevron" />
              </button>
              {activeSubmenu === 'paste' && (
                <div className="comp-rp-context-menu__submenu comp-rp-context-menu__submenu-paste">
                  <button
                    className="comp-rp-context-menu__item"
                    onClick={() => handleItemClick(onPasteAfter)}
                  >
                    <AfterIcon className="comp-rp-context-menu__icon" />
                    <span>After</span>
                    <span className="comp-rp-context-menu__shortcut">{modKey}+V</span>
                  </button>
                  <button
                    className="comp-rp-context-menu__item"
                    onClick={() => handleItemClick(onPasteBefore)}
                  >
                    <BeforeIcon className="comp-rp-context-menu__icon" />
                    <span>Before</span>
                    <span className="comp-rp-context-menu__shortcut">Shift+{modKey}+V</span>
                  </button>
                  <button
                    className="comp-rp-context-menu__item"
                    onClick={() => handleItemClick(onReplace)}
                  >
                    <VscReplaceAll className="comp-rp-context-menu__icon" />
                    <span>Replace</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* Reset Position — strips `@pos` decorator and lets elk lay
            the node out from scratch. Disabled when no override exists. */}
        {onResetPosition && (
          <>
            <div className="comp-rp-context-menu__divider" />
            <button
              className="comp-rp-context-menu__item"
              onClick={() => handleItemClick(onResetPosition)}
              disabled={!hasPosOverride}
              title={hasPosOverride ? "Reset to auto-layout position" : "No custom position to reset"}
            >
              <FiCrosshair className="comp-rp-context-menu__icon" />
              <span>Reset Position</span>
            </button>
          </>
        )}

        <div className="comp-rp-context-menu__divider" />
        <button
          className="comp-rp-context-menu__item comp-rp-context-menu__item-danger"
          onClick={() => handleItemClick(onDelete)}
        >
          <FiTrash2 className="comp-rp-context-menu__icon" />
          <span>Delete</span>
          <span className="comp-rp-context-menu__shortcut">Del</span>
        </button>
      </div>
    </div>
  );
};
