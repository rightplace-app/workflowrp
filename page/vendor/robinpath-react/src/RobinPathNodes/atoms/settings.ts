/**
 * Settings atoms - user preferences and configuration
 */

import { atom } from "jotai";

// Layout constants
export const NODE_EDITOR_MIN_WIDTH = 360;
export const NODE_EDITOR_MIN_HEIGHT = 400;

// Settings types
export type NodeViewStyle = "simplified" | "normal" | "verbose";
export type LayoutMode = "horizontal" | "vertical";
export type PlacementType = "left" | "bottom" | "right" | "floating" | "mini";
export type EditorPlacementType = "top" | "bottom" | "left" | "right" | "off";
export type NavigatorMode = "show" | "collapse" | "hide";
/**
 * Edit mode controls the primary content area:
 *   - "node": node graph only
 *   - "node-code": node graph + docked code editor side panel
 *   - "code": code editor only (full width, graph hidden)
 *   - "result": dev tool panel only (graph + code both hidden)
 *
 * Replaces the old "Code" side-panel toggle in the header.
 */
export type EditMode = "node" | "node-code" | "code" | "result";

export interface RobinPathSettings {
  nodeViewStyle: NodeViewStyle;
  layoutMode: LayoutMode;
  placement: PlacementType;
  editorPlacement: EditorPlacementType;
  isCommentsExpanded: boolean;
  isNodeEditorVisible: boolean;
  isNodeEditorOpen: boolean;
  navigatorCollapsed: boolean;
  navigatorMode: NavigatorMode;
  showMiniMap: boolean;
  nodeEditorWidth: number;
  nodeEditorHeight: number;
  navigatorWidth: number;
  /**
   * Width of the dev tool panel (right column). Despite the legacy
   * "codeEditor" name, this is the dev panel — distinct from the side
   * code editor panel which has its own `sideCodePanelWidth` field.
   */
  codeEditorWidth: number;
  codeEditorHeight: number;
  /**
   * Width of the docked code editor side panel (`editMode === "node-code"`).
   * Separate from `codeEditorWidth` so resizing the side code editor
   * doesn't fight the dev tool panel for the same persisted value.
   */
  sideCodePanelWidth: number;
  /**
   * Last-used code-editor layout — `code` for full and `node-code` for
   * split. Saved when the user toggles the split icon in the editor
   * toolbar so re-opening the editor restores the previous mode.
   */
  codeLayoutPreference: "code" | "node-code";
  selectedNodeKey: string | null;
}

// Unified settings atom — persistence is host-owned. Plain in-memory
// atom seeded from `initialUiState` in the RobinPathNodes wrapper;
// changes flow back to the host via `onUiStateChange`. Standalone
// hosts that don't wire those props get session-only state.
export const settingsAtom = atom<RobinPathSettings>({
  nodeViewStyle: "normal",
  layoutMode: "vertical",
  placement: "left",
  editorPlacement: "right",
  isCommentsExpanded: true,
  isNodeEditorVisible: true,
  isNodeEditorOpen: true,
  navigatorCollapsed: false,
  navigatorMode: "show",
  showMiniMap: false,
  nodeEditorWidth: 360,
  nodeEditorHeight: 300,
  navigatorWidth: 240,
  codeEditorWidth: 400,
  codeEditorHeight: 300,
  sideCodePanelWidth: 480,
  codeLayoutPreference: "code",
  selectedNodeKey: null,
});

// Derived atoms for backward compatibility and convenience
export const selectedNodeKeyAtom = atom(
  (get) => get(settingsAtom).selectedNodeKey,
  (get, set, key: string | null) => {
    set(settingsAtom, { ...get(settingsAtom), selectedNodeKey: key });
  }
);

export const nodeViewStyleAtom = atom(
  (get) => get(settingsAtom).nodeViewStyle,
  (get, set, style: NodeViewStyle) => {
    set(settingsAtom, { ...get(settingsAtom), nodeViewStyle: style });
  }
);

export const layoutModeAtom = atom(
  (get) => get(settingsAtom).layoutMode,
  (get, set, mode: LayoutMode) => {
    set(settingsAtom, { ...get(settingsAtom), layoutMode: mode });
  }
);

// Node editor placement is locked to "left" (overlay-style). Other modes
// (right/bottom/floating/mini) were retired in favor of a single docked
// overlay to keep the canvas layout stable when the editor opens.
export const placementAtom = atom<PlacementType, [PlacementType], void>(
  () => "left",
  () => {}
);

// Dev tool panel is locked to right-or-off. Top/bottom/left were
// retired alongside the placement picker; the only remaining transitions
// are between "right" (visible) and "off" (closed via the X button).
export const editorPlacementAtom = atom(
  (get) => {
    const v = get(settingsAtom).editorPlacement;
    return v === "off" ? "off" : "right";
  },
  (get, set, placement: EditorPlacementType) => {
    const clamped: EditorPlacementType = placement === "off" ? "off" : "right";
    set(settingsAtom, { ...get(settingsAtom), editorPlacement: clamped });
  }
);

export const isCommentsExpandedAtom = atom(
  (get) => get(settingsAtom).isCommentsExpanded,
  (get, set, expanded: boolean) => {
    set(settingsAtom, { ...get(settingsAtom), isCommentsExpanded: expanded });
  }
);

export const isNodeEditorVisibleAtom = atom(
  (get) => get(settingsAtom).isNodeEditorVisible,
  (get, set, visible: boolean) => {
    set(settingsAtom, { ...get(settingsAtom), isNodeEditorVisible: visible });
  }
);

export const isNodeEditorOpenAtom = atom(
  (get) => get(settingsAtom).isNodeEditorOpen,
  (get, set, open: boolean) => {
    set(settingsAtom, { ...get(settingsAtom), isNodeEditorOpen: open });
  }
);

export const navigatorCollapsedAtom = atom(
  (get) => get(settingsAtom).navigatorCollapsed,
  (get, set, collapsed: boolean) => {
    set(settingsAtom, { ...get(settingsAtom), navigatorCollapsed: collapsed });
  }
);

export const navigatorModeAtom = atom(
  (get) => get(settingsAtom).navigatorMode,
  (get, set, mode: NavigatorMode) => {
    set(settingsAtom, { ...get(settingsAtom), navigatorMode: mode });
  }
);

export const showMiniMapAtom = atom(
  (get) => get(settingsAtom).showMiniMap,
  (get, set, show: boolean) => {
    set(settingsAtom, { ...get(settingsAtom), showMiniMap: show });
  }
);

export const showEditorPanelAtom = atom((get) => {
  return get(editorPlacementAtom) !== "off";
});

// True whenever the NodeEditor panel is actually mounted on the canvas
// (selected node OR add-mode + editor slot enabled + has editable
// content). Set imperatively from the mount site in
// `RobinPathGraphSection` so consumers don't have to recompute the
// same logic. Read by `TabBar` to lock the navigator toggle.
export const isNodeEditorMountedAtom = atom<boolean>(false);

// Edit mode — controls whether the primary view shows the node
// graph, the code editor, or both side-by-side. Defaults to "node".
// Persistence is host-owned via the centralized UI-state channel.
export const editModeAtom = atom<EditMode>("node");

// Persistent preference for code-editor layout. Updated when the user
// toggles the split icon so the next time they open the code editor it
// re-opens in the same shape (full vs split). Stored on settingsAtom →
// flows through the host's UI-state channel like every other setting.
export const codeLayoutPreferenceAtom = atom(
  (get) => get(settingsAtom).codeLayoutPreference,
  (get, set, value: "code" | "node-code") => {
    set(settingsAtom, { ...get(settingsAtom), codeLayoutPreference: value });
  }
);

// Unified settings change handler
export const onSettingChangeAtom = atom(
  null,
  (get, set, update: Partial<RobinPathSettings>) => {
    const currentSettings = get(settingsAtom);
    set(settingsAtom, { ...currentSettings, ...update });
  }
);
