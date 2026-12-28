import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useAtom, useSetAtom } from "jotai";
import { VscColorMode, VscSymbolMethod, VscSymbolEvent, VscSparkle, VscHome, VscCode } from "react-icons/vsc";
import { LuSettings2 } from "react-icons/lu";
import { PiTreeView } from "react-icons/pi";
import { IconToggle } from "./ui/IconToggle";
import { SegmentedToggle } from "./ui/SegmentedToggle";
import type { TabInfo } from "../types";
import { getNodeIcon } from "../utils/nodeUtils";
import { tabsAtom } from "../atoms";
import {
  nodeViewStyleAtom,
  onSettingChangeAtom,
  editorPlacementAtom,
  navigatorModeAtom,
  showMiniMapAtom,
  isNodeEditorMountedAtom,
  codeLayoutPreferenceAtom,
  editModeAtom,
  layoutModeAtom,
  type NodeViewStyle,
  type EditorPlacementType,
  type NavigatorMode,
  type EditMode,
} from "../atoms";
import { useAtomValue } from "jotai";
import { devToolTabAtom, appErrorsAtom, devToolFormTabAvailableAtom } from "../atoms";
import type { DevToolTabType } from "../atoms";
import { usePortalContainer } from "../contexts/PortalContext";
import { ThemeEditor } from "./ThemeEditor";

/**
 * AI panel button config — rendered next to the Node/Code toggle when
 * provided. Hosts control connection state, visibility, and the click
 * behavior; core-react owns the rendering so the button looks identical
 * in every host.
 */
export interface AiPanelButtonConfig {
  /** Whether the host is connected to an AI backend. Governs button label + color. */
  connected: boolean;
  /** Whether the AI chat panel is currently visible (for "pressed" state). */
  visible: boolean;
  /** Called when the user clicks the button — host toggles panel visibility. */
  onToggle: () => void;
  /** Label when connected. @default "Ask AI" */
  labelConnected?: string;
  /** Label when not connected. @default "Connect AI" */
  labelDisconnected?: string;
  /** Tooltip shown on hover. @default "Ask AI to write RobinPath code" */
  title?: string;
}

/** Run control config — when present, renders a primary Run/Stop
 *  button in the toolbar's right cluster (alongside AI / dev panel /
 *  menu) instead of as a floating overlay on the canvas. */
export interface RunControlConfig {
  isRunning?: boolean;
  onRun: () => void;
  onStop?: () => void;
  /** Show a small "n selected" partial-run button when a multi-node
   *  selection exists and not currently running. */
  selectedCount?: number;
  onRunPartial?: () => void;
}

interface TabBarProps {
  tabs: TabInfo[];
  /** The host shows the tabs itself. */
  hideTabs?: boolean;
  activeTab: string;
  onSetActiveTab: (tabId: string) => void;
  onCloseTab: (tabId: string, nodeKey: string) => void;
  availableNodeEditorPosition?: Array<"left" | "bottom" | "right" | "floating" | "mini">;
  hideThemeEditor?: boolean;
  headerLeft?: React.ReactNode;
  headerRight?: React.ReactNode;
  /**
   * Host-supplied controls rendered immediately before the Edit |
   * Result `SegmentedToggle`. Lets a host bolt on additional view
   * toggles (e.g. an "Inputs" button) without the library learning
   * about them. Common shape: a `<SegmentedToggle>` or a `<button>`.
   */
  viewModeExtras?: React.ReactNode;
  /**
   * Extra option injected at the START of the Edit | Result toggle so
   * it lives INSIDE the same SegmentedToggle (shared sliding-thumb
   * chrome) instead of as a sibling pill. Library does not manage the
   * activation state — the host's `active` flag drives the visual.
   */
  viewModeExtraOption?: {
    value: string;
    label: React.ReactNode;
    active: boolean;
    onSelect: () => void;
    onDeselect?: () => void;
    title?: string;
  };
  showCodeToggle?: boolean;
  codeMode?: boolean;
  onCodeModeChange?: (codeMode: boolean) => void;
  navigatorCollapsed?: boolean;
  onNavigatorCollapsedChange?: (collapsed: boolean) => void;
  navigatorMode?: NavigatorMode;
  onNavigatorModeChange?: (mode: NavigatorMode) => void;
  /** When true, the navigator is force-shown by the host (a node is
   *  selected and the editor is open). The toggle is locked off so the
   *  user can't dismiss the navigator while the editor is mounted. */
  isNodeEditorActive?: boolean;
  aiPanel?: AiPanelButtonConfig;
  runControl?: RunControlConfig;
}

export function TabBar({
  tabs,
  hideTabs,
  activeTab,
  onSetActiveTab,
  onCloseTab,
  availableNodeEditorPosition = [],
  hideThemeEditor,
  headerLeft,
  headerRight,
  viewModeExtras,
  viewModeExtraOption,
  showCodeToggle,
  codeMode,
  onCodeModeChange,
  navigatorCollapsed: navigatorCollapsedProp,
  onNavigatorCollapsedChange,
  navigatorMode: navigatorModeProp,
  onNavigatorModeChange,
  isNodeEditorActive,
  aiPanel,
  runControl,
}: TabBarProps) {
  const portalContainer = usePortalContainer();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState({
    top: 0,
    right: 0,
  });
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const tabsStripRef = useRef<HTMLDivElement>(null);

  // Theme menu state
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);

  // Calculate dropdown position
  useEffect(() => {
    if (isMenuOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setDropdownPosition({
        top: rect.bottom + window.scrollY + 4,
        right: window.innerWidth - rect.right + window.scrollX,
      });
    }
  }, [isMenuOpen]);

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };

    if (isMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isMenuOpen]);

  const [nodeViewStyle] = useAtom(nodeViewStyleAtom);
  const [editorPlacement] = useAtom(editorPlacementAtom);
  const [navigatorModeInternal] = useAtom(navigatorModeAtom);
  const [showMiniMap] = useAtom(showMiniMapAtom);
  const [editMode, setEditMode] = useAtom(editModeAtom);
  const codeLayoutPreference = useAtomValue(codeLayoutPreferenceAtom);
  const layoutMode = useAtomValue(layoutModeAtom);
  // Remember the last "edit"-family mode so the Edit | Result outer
  // toggle can restore it when the user flips back from Result.
  // Post-drawer migration: `editMode === "result"` no longer exists,
  // so `lastEditModeRef` is just a passthrough for `editMode`. Kept
  // as a ref to avoid touching every reader inline.
  const lastEditModeRef = React.useRef<EditMode>(editMode);
  React.useEffect(() => {
    lastEditModeRef.current = editMode;
  }, [editMode]);
  // Host alt-view (e.g. plugin's "Configure" form-builder tab) replaces
  // the canvas with the host's content. Code editor and navigator
  // toggles are meaningless while it's active so we hide chrome.
  const isAltView = !!viewModeExtraOption?.active;
  const editorChromeHidden = isAltView;
  const onSettingChange = useSetAtom(onSettingChangeAtom);

  // `isNodeEditorActive` + `isNodeEditorMountedAtom` previously gated
  // the navigator toggle (locked while editing). Removed at the user's
  // request — the toggle is always live now, and the prop / atom stay
  // for any consumer reading them externally.

  // Drag-and-drop reorder state for tabs. Plain HTML5 drag API — no
  // dnd-kit dep. The atom is the source of truth so the new order
  // also reaches `onTabsChange` consumers via the host's atom-watcher.
  const setTabs = useSetAtom(tabsAtom);
  const [dragSourceId, setDragSourceId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const handleTabReorder = (sourceId: string, targetId: string) => {
    if (!sourceId || sourceId === targetId) return;
    setTabs((prev) => {
      const fromIdx = prev.findIndex((t) => t.id === sourceId);
      const toIdx = prev.findIndex((t) => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = prev.slice();
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const navigatorMode = navigatorModeProp ?? navigatorModeInternal;

  const handleViewStyleChange = (style: NodeViewStyle) => {
    onSettingChange({ nodeViewStyle: style });
  };

  const handleEditorPlacementChange = (editorPlacement: EditorPlacementType) => {
    onSettingChange({ editorPlacement });
  };

  const navigatorOpen = navigatorMode === "show";
  const handleNavigatorToggle = () => {
    const next: NavigatorMode = navigatorOpen ? "collapse" : "show";
    if (onNavigatorModeChange) onNavigatorModeChange(next);
    else onSettingChange({ navigatorMode: next });
    if (onNavigatorCollapsedChange) onNavigatorCollapsedChange(next !== "show");
  };

  return (
    <div className="comp-rp-graph-tab-bar">
      {headerLeft}

      {/* Navigator (node tree) toggle — hidden in Result OR host alt-view
          since the navigator panel itself is hidden there. */}
      {!editorChromeHidden && (
        <IconToggle
          active={navigatorOpen}
          onClick={handleNavigatorToggle}
          title={navigatorOpen ? "Hide node tree" : "Show node tree"}
          icon={<PiTreeView />}
        />
      )}

      {/* Standalone code-toggle button retired — Code is now the
          third segment in the right-side SegmentedToggle group
          (Edit | Config | Code). The same `codeLayoutPreference`
          drives the layout the user gets when they click Code. */}

      {/* Result mode replaces the editor tab strip with the dev-tool
          tabs (Errors / Result / Log / Variables). The X close button
          is intentionally hidden — Result view is dismissed via the
          Edit | Result toggle on the right. */}
      {/* Post-drawer migration: the chrome-mirrored dev-tool tabs
          strip is gone. The drawer (right-side, auto-opens on Run)
          renders its own tab strip in its header. */}

      {!hideTabs && <div
        className="comp-rp-graph-tab-bar__tabs-strip"
        ref={tabsStripRef}
        style={editorChromeHidden ? { display: "none" } : undefined}
        onWheel={(e) => {
          // VS Code-style: vertical wheel scrolls the tab strip
          // horizontally. Trackpad horizontal swipes (deltaX) pass
          // through unchanged. Don't preventDefault unless we actually
          // moved the strip — otherwise normal page scroll above the
          // toolbar is suppressed.
          const el = e.currentTarget;
          const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
          if (delta === 0) return;
          el.scrollLeft += delta;
        }}
      >
        {/* Synthetic "main" tab — always the first, never closable.
            Mirrors the breadcrumb "main" anchor so the user always
            has a one-click way back to the top-level canvas. */}
        <div
          className={`comp-rp-graph-tab-bar__tab comp-rp-graph-tab-bar__tab--main node-type-main ${
            activeTab === "main" ? "comp-rp-graph-tab-bar__tab--active" : ""
          }`}
          onClick={() => onSetActiveTab("main")}
          title="main"
        >
          <span className="comp-rp-graph-tab-bar__tab-icon"><VscHome /></span>
          <span className="comp-rp-graph-tab-bar__tab-label">main</span>
        </div>
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const tabType =
            tab.nodeKey.startsWith("func-")
              ? "define"
              : tab.nodeKey.startsWith("event-")
                ? "onBlock"
                : tab.node?.type ?? "";
          const icon =
            tab.nodeKey.startsWith("func-")
              ? <VscSymbolMethod />
              : tab.nodeKey.startsWith("event-")
                ? <VscSymbolEvent />
                : (tab.node ? getNodeIcon(tab.node.type, tab.node) : null);
          const isDragOver = dragOverId === tab.id && dragSourceId !== tab.id;
          return (
            <div
              key={tab.id}
              className={`comp-rp-graph-tab-bar__tab node-type-${tabType} ${
                isActive ? "comp-rp-graph-tab-bar__tab--active" : ""
              }${isDragOver ? " comp-rp-graph-tab-bar__tab--drag-over" : ""}`}
              draggable
              onDragStart={(e) => {
                setDragSourceId(tab.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", tab.id);
              }}
              onDragEnd={() => {
                setDragSourceId(null);
                setDragOverId(null);
              }}
              onDragOver={(e) => {
                if (!dragSourceId || dragSourceId === tab.id) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (dragOverId !== tab.id) setDragOverId(tab.id);
              }}
              onDragLeave={() => {
                if (dragOverId === tab.id) setDragOverId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const sourceId = dragSourceId ?? e.dataTransfer.getData("text/plain");
                handleTabReorder(sourceId, tab.id);
                setDragSourceId(null);
                setDragOverId(null);
              }}
              onClick={() => onSetActiveTab(tab.id)}
              title={tab.label}
            >
              {icon && <span className="comp-rp-graph-tab-bar__tab-icon">{icon}</span>}
              <span className="comp-rp-graph-tab-bar__tab-label">{tab.label}</span>
              <button
                className="comp-rp-graph-tab-bar__tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id, tab.nodeKey);
                }}
                aria-label="Close tab"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>}
      <div className="comp-rp-graph-tab-bar__menu-container" ref={menuRef}>
        {viewModeExtras}
        {/* Outer Edit / Result toggle — picks which top-level view
            the content area shows. When the host provides
            `viewModeExtraOption` (e.g. an "Inputs" button), it's
            injected as the first option so all three buttons share
            one container + sliding thumb. The host owns the extra
            option's activation state; we route its onChange to the
            host callback or to the built-in edit/result handler. */}
        <SegmentedToggle<string>
          ariaLabel="View"
          value={
            viewModeExtraOption?.active
              ? viewModeExtraOption.value
              : editMode === "code" || editMode === "node-code"
                ? "code"
                : "edit"
          }
          onChange={(v) => {
            if (viewModeExtraOption && v === viewModeExtraOption.value) {
              viewModeExtraOption.onSelect();
              return;
            }
            // User picked Edit / Code while the host's extra option
            // was active — tell the host to deactivate so its
            // `active` flag flips and the library stops rendering
            // its content. Without this the toggle's thumb would
            // animate but the canvas would stay hidden.
            if (viewModeExtraOption?.active) {
              viewModeExtraOption.onDeselect?.();
            }
            if (v === "code") {
              // Toggle to code mode using the user's last-picked
              // layout (split / fullscreen). Same logic the retired
              // standalone code-toggle icon button used.
              setEditMode(codeLayoutPreference);
              return;
            }
            // Edit — back to node graph view.
            setEditMode("node");
          }}
          options={[
            // Order: Edit | Config | Code. Edit first because it's
            // the primary mode; Config (the host's form-builder
            // surface) is the secondary review surface; Code is the
            // power-user fallback. Code is intentionally LAST so the
            // visual progression goes "easiest → hardest".
            { value: "edit", shape: "text", label: "Edit", title: "Edit (node graph)" },
            ...(viewModeExtraOption
              ? [
                  {
                    value: viewModeExtraOption.value,
                    shape: "text" as const,
                    label: viewModeExtraOption.label,
                    title: viewModeExtraOption.title,
                  },
                ]
              : []),
            { value: "code", shape: "text", label: "Code", title: "Code editor" },
          ]}
        />

        {headerRight}
        <ThemeEditor
          isOpen={isThemeMenuOpen}
          onClose={() => setIsThemeMenuOpen(false)}
        />
        {/* Run/Node + Code header toggles retired — primary view is
            now governed by the "Edit Mode" group in the settings
            dropdown (Node / Node & Code / Code). */}
        {aiPanel && (
          <button
            className={`comp-rp-ast-ai-toggle ${aiPanel.visible ? 'active' : ''} ${aiPanel.connected ? 'connected' : ''}`}
            onClick={aiPanel.onToggle}
            title={
              aiPanel.title ??
              (aiPanel.connected
                ? (aiPanel.labelConnected ?? 'Ask AI')
                : (aiPanel.labelDisconnected ?? 'Connect AI'))
            }
            aria-label={
              aiPanel.connected
                ? (aiPanel.labelConnected ?? 'Ask AI')
                : (aiPanel.labelDisconnected ?? 'Connect AI')
            }
            aria-pressed={aiPanel.visible}
            type="button"
          >
            <VscSparkle aria-hidden />
            <span className="comp-rp-ast-ai-toggle__label">
              {aiPanel.connected
                ? (aiPanel.labelConnected ?? 'Ask AI')
                : (aiPanel.labelDisconnected ?? 'Connect AI')}
            </span>
          </button>
        )}
        {/* Code toggle moved to the left side, next to the navigator
            toggle — the two view-mode controls live together. */}
        {/* Dev panel toggle removed — Result is now a top-level edit
            mode in the segmented control. Selecting Result hides
            graph + code and shows the dev tool panel full-width. */}
        <button
          ref={buttonRef}
          className="comp-rp-graph-tab-bar__menu-button"
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          aria-label="Menu"
        >
          <LuSettings2 />
        </button>
        {/* Run / Stop / partial-run moved to canvas top-right
            (GraphToolbar) — they're contextual to the active selection
            and live closer to the action. The runControl prop is
            accepted for backward compat but no longer rendered here. */}
        {isMenuOpen &&
          createPortal(
            <div
              ref={dropdownRef}
              className="comp-rp-graph-tab-bar__dropdown"
              style={{
                top: `${dropdownPosition.top}px`,
                right: `${dropdownPosition.right}px`,
              }}
            >
              {/* Edit Mode — replaces the old Run/Node + Code header
                  toggles. Three mutually-exclusive options: pure node
                  graph, graph + docked code editor, or code editor
                  only (graph hidden). */}
              <div className="comp-rp-graph-tab-bar__view-style-group">
                <div className="comp-rp-graph-tab-bar__view-style-label">
                  Edit Mode
                </div>
                <div className="comp-rp-graph-tab-bar__view-style-buttons">
                  <button
                    className={`comp-rp-graph-tab-bar__view-style-button ${
                      editMode === "node"
                        ? "comp-rp-graph-tab-bar__view-style-button--active"
                        : ""
                    }`}
                    onClick={() => setEditMode("node")}
                  >
                    Node
                  </button>
                  <button
                    className={`comp-rp-graph-tab-bar__view-style-button ${
                      editMode === "node-code"
                        ? "comp-rp-graph-tab-bar__view-style-button--active"
                        : ""
                    }`}
                    onClick={() => setEditMode("node-code")}
                  >
                    Both
                  </button>
                  <button
                    className={`comp-rp-graph-tab-bar__view-style-button ${
                      editMode === "code"
                        ? "comp-rp-graph-tab-bar__view-style-button--active"
                        : ""
                    }`}
                    onClick={() => setEditMode("code")}
                  >
                    Code
                  </button>
                </div>
              </div>

              <div className="comp-rp-graph-tab-bar__view-style-group">
                <div className="comp-rp-graph-tab-bar__view-style-label">
                  Mini Map
                </div>
                <div className="comp-rp-graph-tab-bar__view-style-buttons">
                  <button
                    className={`comp-rp-graph-tab-bar__view-style-button ${
                      showMiniMap
                        ? "comp-rp-graph-tab-bar__view-style-button--active"
                        : ""
                    }`}
                    onClick={() => onSettingChange({ showMiniMap: true })}
                  >
                    Show
                  </button>
                  <button
                    className={`comp-rp-graph-tab-bar__view-style-button ${
                      !showMiniMap
                        ? "comp-rp-graph-tab-bar__view-style-button--active"
                        : ""
                    }`}
                    onClick={() => onSettingChange({ showMiniMap: false })}
                  >
                    Hide
                  </button>
                </div>
              </div>

              <div className="comp-rp-graph-tab-bar__view-style-group">
                <div className="comp-rp-graph-tab-bar__view-style-label">
                  View Style
                </div>
                <div className="comp-rp-graph-tab-bar__view-style-buttons">
                  <button
                    className={`comp-rp-graph-tab-bar__view-style-button ${
                      nodeViewStyle === "simplified"
                        ? "comp-rp-graph-tab-bar__view-style-button--active"
                        : ""
                    }`}
                    onClick={() => handleViewStyleChange("simplified")}
                  >
                    Simplified
                  </button>
                  <button
                    className={`comp-rp-graph-tab-bar__view-style-button ${
                      nodeViewStyle === "normal"
                        ? "comp-rp-graph-tab-bar__view-style-button--active"
                        : ""
                    }`}
                    onClick={() => handleViewStyleChange("normal")}
                  >
                    Normal
                  </button>
                </div>
              </div>

              {!hideThemeEditor && (
              <div className="comp-rp-graph-tab-bar__theme-group">
                <div className="comp-rp-graph-tab-bar__theme-label">Theme</div>
                <button
                  className="comp-rp-graph-tab-bar__theme-button"
                  onClick={() => {
                    setIsThemeMenuOpen(true);
                    setIsMenuOpen(false);
                  }}
                >
                  <VscColorMode />
                  Open Theme Editor
                </button>
              </div>
              )}
            </div>,
            portalContainer
          )}
      </div>
    </div>
  );
}

/**
 * Dev-tool tab strip surfaced into the main tab bar when Result view
 * is active. Renders the same Errors / Result / Log / Variables tabs
 * as `DevToolPanel`, minus the X close button (Result view is exited
 * via the Edit | Result outer toggle on the right). Reads / writes
 * the same `devToolTabAtom` so picking a tab here drives the panel
 * content below.
 */
const DEV_TOOL_TAB_LABELS: Record<DevToolTabType, string> = {
  errors: "Errors",
  result: "Result",
  log: "Log",
  variable: "Variables",
  form: "Form",
};

function DevToolTabsStrip() {
  const [devToolTab, setDevToolTab] = useAtom(devToolTabAtom);
  const appErrors = useAtomValue(appErrorsAtom);
  const formTabAvailable = useAtomValue(devToolFormTabAvailableAtom);

  return (
    <div className="comp-rp-graph-tab-bar__dev-tool-tabs">
      {(["errors", "result", "log", "form"] as DevToolTabType[]).map((tab) => {
        if (tab === "errors" && appErrors.length === 0) return null;
        if (tab === "form" && !formTabAvailable) return null;
        const isActive = devToolTab === tab;
        return (
          <button
            key={tab}
            type="button"
            className={`comp-rp-dev-tool__tab ${isActive ? "active" : ""}${
              tab === "errors" ? " comp-rp-dev-tool__tab--errors" : ""
            }`}
            onClick={() => setDevToolTab(tab)}
          >
            {DEV_TOOL_TAB_LABELS[tab]}
            {tab === "errors" && appErrors.length > 0 && (
              <span className="comp-rp-dev-tool__tab-badge">{appErrors.length}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
