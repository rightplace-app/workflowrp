/**
 * Atom exports - centralized re-exports for all atoms
 * This file maintains backward compatibility with the original atoms.ts
 */

// AST atoms
export {
  astAtom,
  extractedFunctionsAtom,
  eventASTAtom,
  astErrorAtom,
  astScriptAtom,
  treeAtom,
  nodesLockedAtom,
  astLoadingAtom,
  appErrorsAtom,
} from "./ast";
export type { AppError } from "./ast";

// ---------------------------------------------------------------------------
// Script-as-source-of-truth atoms (Phase 3 / Day 3 — infrastructure only).
//
// These atoms ship the new model alongside the existing writable astAtom /
// editorAstAtom for one phase. Day 4 migrates consumers, deletes the old
// `astAtom` / `editorAstAtom` exports above, and re-exports
// `script.astAtom` (the derived async one) under the canonical name.
//
// During Day 3 the new derived `astAtom` is intentionally NOT re-exported
// here — it would shadow the existing writable atom, breaking every
// `useSetAtom(astAtom)` call site. Importers that want to opt in early
// can `import { astAtom as derivedAstAtom } from '.../atoms/script'`.
//
// See: docs/adr/0001-script-as-source-of-truth.md
// ---------------------------------------------------------------------------
export {
  parserAtom,
  printerAtom,
  previousAstAtom,
  parseErrorAtom,
  astLoadableAtom,
  type ParserFn,
  type PrinterFn,
} from "./script";

// Selection atoms
export {
  internalSelectedNodeAtom,
  selectedNodeFromEditorAstAtom,
  selectedNodeKeysAtom,
  lastClickPositionAtom,
} from "./selection";

// Tab atoms
export {
  tabsAtom,
  activeTabAtom,
  expandedNodesAtom,
  sidebarExpandedNodesAtom,
} from "./tabs";

// Settings atoms and types
export {
  NODE_EDITOR_MIN_WIDTH,
  NODE_EDITOR_MIN_HEIGHT,
  type NodeViewStyle,
  type LayoutMode,
  type PlacementType,
  type EditorPlacementType,
  type NavigatorMode,
  type RobinPathSettings,
  settingsAtom,
  selectedNodeKeyAtom,
  nodeViewStyleAtom,
  layoutModeAtom,
  placementAtom,
  editorPlacementAtom,
  isCommentsExpandedAtom,
  isNodeEditorVisibleAtom,
  isNodeEditorOpenAtom,
  navigatorCollapsedAtom,
  navigatorModeAtom,
  showMiniMapAtom,
  showEditorPanelAtom,
  isNodeEditorMountedAtom,
  editModeAtom,
  codeLayoutPreferenceAtom,
  type EditMode,
  onSettingChangeAtom,
} from "./settings";

// Execution atoms and types
export {
  type DevToolTabType,
  type ResultViewMode,
  devToolTabAtom,
  devToolFormTabAvailableAtom,
  resultViewModeAtom,
  resultDrawerOpenAtom,
  resultDrawerWidthAtom,
  resultDrawerEnabledAtom,
  runResultAtom,
  runErrorAtom,
  runLogsAtom,
  executionStepsAtom,
  runViewActiveAtom,
  scriptStructureAtom,
  variablesAtom,
  formVariablesAtom,
  isRunningAtom,
  hasRunOnceAtom,
  stopRunAtom,
  devToolSelectedNodeKeyAtom,
  isEditorFocusedAtom,
  isUpdatingFromNodeEditorAtom,
  lastScriptFromNodeEditorAtom,
  scriptAtom,
  type NodeExecutionState,
  nodeFlowStateAtom,
} from "./execution";

// Navigation atoms and types
export {
  type BreadcrumbItem,
  breadcrumbAtom,
} from "./navigation";

// UI atoms
export {
  isSpacePanningAtom,
  reactFlowInstanceAtom,
  forceLayoutCounterAtom,
  monacoThemeAtom,
  hoveredConnectionAtom,
  nodeMapAtom,
  selectedNodeCodePosAtom,
  astForConnectionsAtom,
} from "./ui";

// Callback atoms
export {
  onToggleNodeAtom,
  onSetActiveTabAtom,
  onCloseTabAtom,
  onNodeClickAtom,
  onNodeDoubleClickAtom,
  onNodeContextMenuAtom,
  onNodeDragStartAtom,
  onNodeDragOverAtom,
  onNodeDropAtom,
  onNodeDragEndAtom,
  dropTargetAtom,
} from "./callbacks";

// Context menu atoms and types
export {
  type ContextMenuState,
  contextMenuAtom,
} from "./contextMenu";

// Clipboard atoms and types
export {
  type RecentNodeUsage,
  type NodeClipboard,
  recentlyUsedNodesAtom,
  nodeClipboardAtom,
} from "./clipboard";

// Theme atoms and types (already separated)
export {
  type ThemeId,
  type Theme,
  themePresets,
  currentThemeIdAtom,
  customThemesAtom,
} from "./theme";
