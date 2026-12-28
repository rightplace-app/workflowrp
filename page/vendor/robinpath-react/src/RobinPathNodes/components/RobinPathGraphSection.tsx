import React, { useRef, useMemo, useCallback, useState, useEffect } from "react";
import { useAtom, useSetAtom, useAtomValue } from "jotai";
import { createPortal } from "react-dom";
import { ReactFlowCanvas } from "./ReactFlowCanvas";
import { PiTreeStructure } from "react-icons/pi";
import { MdCenterFocusWeak, MdEditNote } from "react-icons/md";
import { VscKebabVertical, VscChevronRight, VscChevronDown, VscClearAll, VscJson, VscTable, VscCode, VscEye, VscLayoutSidebarLeft } from "react-icons/vsc";
import type { ASTNode, TabInfo } from "../types";
import { computeConnectedNodeKeys } from "../utils/connectionUtils";
import { findNodeInAST, findVariableUsages, type VariableUsage } from "../utils/astUtils";
import {
  getNodeLabel,
  getNodeDetails,
  formatValue,
  formatExpr,
  getNodeIcon,
  getNodeTypeLabel,
} from "../utils/nodeUtils";
import { NodeRenderer, SimpleNodeRenderer } from "./NodeRenderer";
import { OnBlockNode } from "./OnBlockNode";
import { NodeEditor } from "./NodeEditor/index";
import { Breadcrumb } from "./Breadcrumb";
import { RobinPathEditorSection } from "./RobinPathEditorSection";
import { usePanelResize } from "../hooks/usePanelResize";
import { useGraphFloatingRect } from "../hooks/useGraphFloatingRect";
import { useGraphScriptStructure } from "../hooks/useGraphScriptStructure";
import { useGraphCanvasShortcuts } from "../hooks/useGraphCanvasShortcuts";
import { useGraphCanvasWheel } from "../hooks/useGraphCanvasWheel";
import { usePanToNode } from "../hooks/usePanToNode";
import { useNodeContextMenu } from "../hooks/useNodeContextMenu";
import { useRobinPathOpsSafe } from "../contexts/RobinPathOpsContext";
import { removeDecoratorByName } from "../utils/metadataUtils";
import { PaneContextMenu } from "./PaneContextMenu";
import { useSelectionBox } from "../hooks/useSelectionBox";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import { useNodePasting } from "../hooks/useNodePasting";
import { useNodeDeletion } from "../hooks/useNodeDeletion";
import { NodeContextMenu } from "./NodeContextMenu";
import { PlusButtonContextMenu } from "./PlusButtonContextMenu";
import { VariableTable } from "./VariableTable";
import { DevToolPanel } from "./DevToolPanel";
import { ResultDrawer } from "./ResultDrawer";
import "./ResultDrawer/ResultDrawer.css";
import { ZoomControls } from "./ZoomControls";
import { ConfirmationModal } from "./ConfirmationModal";
import { ASTNavigator } from "./ASTNavigator";
import { GraphToolbar } from "./GraphToolbar";
import { GraphSelectionLayer } from "./GraphSelectionLayer";
import { GraphFloatingEditor } from "./GraphFloatingEditor";
import { GraphNavigatorPanel } from "./GraphNavigatorPanel";
import { EmptyBoxContextMenu } from "./EmptyBoxContextMenu";
import { usePortalContainer, usePortalPositionOffset } from "../contexts/PortalContext";
import {
  astAtom,
  extractedFunctionsAtom,
  eventASTAtom,
  astErrorAtom,
  treeAtom,
  nodesLockedAtom,
  tabsAtom,
  activeTabAtom,
  expandedNodesAtom,
  sidebarExpandedNodesAtom,
  selectedNodeKeysAtom,
  layoutModeAtom,
  placementAtom,
  settingsAtom,
  onSettingChangeAtom,
  hoveredConnectionAtom,
  internalSelectedNodeAtom,
  selectedNodeKeyAtom,
  astForConnectionsAtom,
  breadcrumbAtom,
  nodeViewStyleAtom,
  devToolTabAtom,
  DevToolTabType,
  runLogsAtom,
  variablesAtom,
  isNodeEditorVisibleAtom,
  isNodeEditorOpenAtom,
  EditorPlacementType,
  devToolSelectedNodeKeyAtom,
  executionStepsAtom,
  scriptStructureAtom,
  onNodeContextMenuAtom,
  recentlyUsedNodesAtom,
  nodeClipboardAtom,
  resultViewModeAtom,
  ResultViewMode,
  resultDrawerEnabledAtom,
  lastClickPositionAtom,
  reactFlowInstanceAtom,
  forceLayoutCounterAtom,
  navigatorCollapsedAtom,
  navigatorModeAtom,
  isNodeEditorMountedAtom,
  editModeAtom,
  type NavigatorMode,
} from "../atoms";
import type { RecentNodeItem } from "./NodeContextMenu";

interface RobinPathGraphSectionProps {
  script: string;
  /** `false`: refused, nothing was changed. */
  onChange?: (script: string, ast: ASTNode[]) => boolean | void;
  onScriptChange?: (script: string) => void;
  /** Puts an earlier script back (undo, redo): it does not depend on the nodes. */
  onRestoreScript?: (script: string) => void;
  /** Shows the code, from the notice that the script cannot be read. */
  onFixInCode?: () => void;
  /** Forwarded to the side-panel's Form tab. See RobinPathNodesProps for shape. */
  formManifest?: import("@robinpath/core").ScriptManifest | null;
  formValues?: Record<string, unknown>;
  onFormChange?: (values: Record<string, unknown>) => void;
  listCredentials?: (typeFilter?: string) => Promise<Array<{ slug: string; type: string; label?: string }>>;
  onCreateCredential?: (typeFilter?: string) => Promise<{ slug: string; type: string; label?: string } | null>;
  selectedNode: ASTNode | null | undefined;
  onNodeSelect: (node: any) => void;
  currentZoomPan?: { scale: number; positionX: number; positionY: number };
  onTransformChange?: (ref: any) => void;
  showEditor?: boolean;
  editorPlacement?: EditorPlacementType;
  onNodeSelectWithTab?: (node: any) => void;
  onRun?: () => void;
  onStop?: () => void;
  onRunPartial?: (nodeKeys: string[]) => void;
  onClearFlow?: () => void;
  isRunning?: boolean;
  /**
   * When true, the AST Navigator collapses into a floating icon
   * in the top-left corner that can be toggled to show/hide.
   */
  floatingNavigator?: boolean;
  /**
   * Array of available node editor positions. When empty, all positions are available.
   */
  availableNodeEditorPosition?: Array<"left" | "bottom" | "right" | "floating" | "mini">;
  /** Externally controlled navigator collapsed state. */
  navigatorCollapsed?: boolean;
  /** Callback when user toggles navigator collapse. */
  onNavigatorCollapsedChange?: (collapsed: boolean) => void;
  /** Externally controlled navigator mode: "show", "collapse", or "hide". */
  navigatorMode?: NavigatorMode;
  /** Callback when user changes navigator mode. */
  onNavigatorModeChange?: (mode: NavigatorMode) => void;
  /** Position/size of the floating node editor modal. */
  floatingEditorRect?: { x: number; y: number; width: number; height: number };
  /** Called when user drags/resizes the floating modal. */
  onFloatingEditorRectChange?: (rect: { x: number; y: number; width: number; height: number }) => void;
  /** Switch the host into code-editor mode (used by the "Fix in Code"
   *  button on the dev panel's Errors tab). */
  onSwitchToCodeMode?: () => void;
  /**
   * When provided, replaces the React Flow canvas with this node
   * inside the same slot. Used for "code-only" edit mode so the
   * navigator and dev panel stay in their normal positions while the
   * canvas area shows the code editor instead.
   */
  canvasReplacement?: React.ReactNode;
  /**
   * When provided, the dev tool panel is portalled into this element
   * instead of rendering inline beside the canvas. Lets the host
   * pin the dev panel as the absolute right-most column even when a
   * code side-panel sits between it and the canvas.
   */
  devPanelPortalTarget?: HTMLElement | null;
  /**
   * "Result"-mode hint: hide the graph canvas + zoom + toolbar but keep
   * the navigator (and the node editor overlay if a node is open)
   * mounted in their normal positions. The dev tool panel — portalled
   * via `devPanelPortalTarget` — takes the remaining width.
   */
  hideCanvas?: boolean;
  /**
   * Optional code-editor side panel rendered between the navigator
   * and the canvas — used by `editMode === "node-code"` so the code
   * sits inside the graph wrapper instead of being a row-level
   * sibling. The host owns the panel JSX (width, resize handle,
   * editor wiring) and we just slot it in the right DOM position.
   */
  sideCodePanel?: React.ReactNode;
  /**
   * Pixel width of the floating side-code overlay above the canvas.
   * Folds into the breadcrumb's `--rp-editor-overlay-pad` so the path
   * shifts right (and stays visible) just like it does when the node
   * editor overlay is open.
   */
  sideCodePanelWidth?: number;
  /**
   * Host-supplied content for the dev tool panel's `Form` tab. When
   * provided, DevToolPanel surfaces a `Form` tab next to Variables and
   * renders this node when active; when omitted, the tab is hidden and
   * `form` is filtered out of the persisted dev-tool-tab state. Lets a
   * host (WP plugin, this playground, etc.) plug `<ScriptForm>` — or
   * any other run-time configuration UI — into the dev tool panel
   * without DevToolPanel knowing about manifests.
   */
  devToolFormTab?: React.ReactNode;
}

export function RobinPathGraphSection({
  script,
  onChange,
  onScriptChange,
  onRestoreScript,
  onFixInCode,
  selectedNode,
  onNodeSelect,
  currentZoomPan = { scale: 1, positionX: 0, positionY: 0 },
  onTransformChange = () => {},
  showEditor,
  editorPlacement = "off",
  onNodeSelectWithTab,
  onRun,
  onStop,
  onRunPartial,
  onClearFlow,
  isRunning,
  floatingNavigator = false,
  availableNodeEditorPosition = [],
  navigatorCollapsed: navigatorCollapsedProp,
  onNavigatorCollapsedChange,
  navigatorMode: navigatorModeProp,
  onNavigatorModeChange,
  floatingEditorRect: floatingEditorRectProp,
  onFloatingEditorRectChange,
  onSwitchToCodeMode,
  canvasReplacement,
  devPanelPortalTarget,
  hideCanvas,
  sideCodePanel,
  sideCodePanelWidth,
  devToolFormTab,
  formManifest,
  formValues,
  onFormChange,
  listCredentials,
  onCreateCredential,
}: RobinPathGraphSectionProps) {
  const portalContainer = usePortalContainer();
  const portalOffset = usePortalPositionOffset();
  const rpOps = useRobinPathOpsSafe();
  const [ast, setAst] = useAtom(astAtom);
  const [extractedFunctions] = useAtom(extractedFunctionsAtom);
  const [eventAST] = useAtom(eventASTAtom);
  const [error] = useAtom(astErrorAtom);
  const setTree = useSetAtom(treeAtom);
  /** The nodes are of an older script; they are shown, and nothing can be done with them. */
  const locked = useAtomValue(nodesLockedAtom);

  const [tabs, setTabs] = useAtom(tabsAtom);
  const [activeTab, setActiveTab] = useAtom(activeTabAtom);
  const setExpandedNodes = useSetAtom(expandedNodesAtom);
  const [sidebarExpandedNodes, setSidebarExpandedNodes] = useAtom(sidebarExpandedNodesAtom);
  const setBreadcrumb = useSetAtom(breadcrumbAtom);

  const [layoutMode] = useAtom(layoutModeAtom);
  const [placement] = useAtom(placementAtom);
  const onSettingChange = useSetAtom(onSettingChangeAtom);
  const setHoveredConnection = useSetAtom(hoveredConnectionAtom);
  const rfInstance = useAtomValue(reactFlowInstanceAtom);
  const setForceLayoutCounter = useSetAtom(forceLayoutCounterAtom);

  // Pane (empty-canvas) context menu state.
  const [paneContextMenu, setPaneContextMenu] = React.useState<
    { position: { x: number; y: number } } | null
  >(null);
  // Auto-arrange confirmation. Strips every `@pos` decorator across
  // the AST — destructive enough to warrant a confirm dialog.
  const [autoArrangeConfirmOpen, setAutoArrangeConfirmOpen] = React.useState(false);

  /**
   * Centralised helper for context-menu (and any) mutations that
   * change the AST. Runs the mutator, then:
   *   1. forces a fresh `astAtom` reference (immediate UI refresh —
   *      without this, subscribers re-render with the same array ref
   *      and React Flow keeps stale data on screen until the script
   *      re-parse debounce fires ~500 ms later).
   *   2. serialises the AST via the host converter and pushes the
   *      script back through `onScriptChange` so the source-of-truth
   *      stays in sync.
   * Every mutation that previously line-spliced or relied on the
   * debounced parse for refresh ("reset position", "@when false"
   * toggle, …) should funnel through here so the canvas updates the
   * moment the user clicks.
   */
  const mutateAstAndSerialize = React.useCallback(
    async (mutator: (ast: any[]) => boolean | void) => {
      const result = mutator(ast as any[]);
      if (result === false) return;
      setAst([...(ast as any[])]);
      if (rpOps?.onAstToCode && script && onScriptChange) {
        try {
          const newScript = await rpOps.onAstToCode(script, ast);
          if (typeof newScript === "string" && newScript !== script) {
            onScriptChange(newScript);
          }
        } catch (err) {
          console.error("[RobinPathGraphSection] AST mutation serialize failed:", err);
        }
      }
    },
    [ast, setAst, rpOps, script, onScriptChange]
  );


  const [internalSelectedNode, setInternalSelectedNode] = useAtom(internalSelectedNodeAtom);
  const [selectedNodeKey, setSelectedNodeKey] = useAtom(selectedNodeKeyAtom);
  const [selectedNodeKeys, setSelectedNodeKeys] = useAtom(selectedNodeKeysAtom);

  const [addContext, setAddContext] = useState<{ fromKey?: string; toKey?: string; preSelectedModule?: string; preSelectedMethod?: string } | null>(null);
  const [isNodeEditorVisible, setIsNodeEditorVisible] = useAtom(isNodeEditorVisibleAtom);

  // Mini popup position tracking - use atom from useNodeSelection
  const [miniPopupPosition, setMiniPopupPosition] = useState<{ x: number; y: number } | null>(null);
  const lastClickPosition = useAtomValue(lastClickPositionAtom);
  const setLastClickPosition = useSetAtom(lastClickPositionAtom);

  // Floating navigator state - starts collapsed when floatingNavigator prop is true
  const [isNavigatorExpanded, setIsNavigatorExpanded] = useState(!floatingNavigator);
  const [navigatorCollapsedInternal, setNavigatorCollapsedInternal] = useAtom(navigatorCollapsedAtom);
  const [navigatorModeInternal, setNavigatorModeInternal] = useAtom(navigatorModeAtom);
  // External prop overrides internal atom when provided
  const navigatorMode = navigatorModeProp ?? navigatorModeInternal;
  const setNavigatorMode = useCallback((mode: NavigatorMode) => {
    if (onNavigatorModeChange) {
      onNavigatorModeChange(mode);
    } else {
      setNavigatorModeInternal(mode);
    }
  }, [onNavigatorModeChange, setNavigatorModeInternal]);
  // Backward compat: derive collapsed from mode
  const navigatorCollapsed = navigatorMode !== "show";
  const navigatorHidden = navigatorMode === "hide";
  const setNavigatorCollapsed = useCallback((collapsed: boolean) => {
    setNavigatorMode(collapsed ? "collapse" : "show");
  }, [setNavigatorMode]);
  const [isNodeEditorOpen, setIsNodeEditorOpen] = useAtom(isNodeEditorOpenAtom);

  // Floating editor rect (drag/resize) — extracted to useGraphFloatingRect
  const {
    overlayRef: floatingOverlayRef,
    resolvedRect: resolvedFloatingRect,
    setRect: setFloatingRect,
    onDragStart: handleFloatingDragStart,
    onResizeStart: handleFloatingResizeStart,
  } = useGraphFloatingRect({
    externalRect: floatingEditorRectProp,
    onRectChange: onFloatingEditorRectChange,
    placement,
  });

  // Dev tool tab state
  const [devToolTab, setDevToolTab] = useAtom(devToolTabAtom);
  const [runLogs, setRunLogs] = useAtom(runLogsAtom);
  const [variables] = useAtom(variablesAtom);
  const [devToolSelectedNodeKey, setDevToolSelectedNodeKey] = useAtom(devToolSelectedNodeKeyAtom);
  const [executionSteps] = useAtom(executionStepsAtom);
  const [scriptStructure] = useAtom(scriptStructureAtom);

  // Self-heal stale dev-tool selection. When the script is wholesale replaced
  // (e.g. user pastes new code, switches automations, or deletes the previously
  // selected node), the previously-selected node key no longer exists in the
  // AST. Without this, Result/Log tabs show "No results for node 'root-N'"
  // even though the new run produced output for the new nodes.
  useEffect(() => {
    if (devToolSelectedNodeKey === "all") return;
    if (!ast || ast.length === 0) {
      setDevToolSelectedNodeKey("all");
      return;
    }
    if (!findNodeInAST(devToolSelectedNodeKey, ast)) {
      setDevToolSelectedNodeKey("all");
    }
  }, [ast, devToolSelectedNodeKey, setDevToolSelectedNodeKey]);

  // Result view mode state
  const [resultViewMode, setResultViewMode] = useAtom(resultViewModeAtom);

  // Feature flag for the new Result Drawer. When true, the drawer
  // shell renders as an additional column on the right side of the
  // editor row, providing an alternative to the fullscreen Result
  // mode. Default is false until phase 4 swaps the default.
  const resultDrawerEnabled = useAtomValue(resultDrawerEnabledAtom);

  // Helper to render script structure recursively — extracted to useGraphScriptStructure
  const { renderStructureNode } = useGraphScriptStructure();

  // Get list of unique node keys that have execution data
  const executedNodeKeys = useMemo(() => {
    // Collect all node keys from execution steps
    const keys = new Set<string>();
    executionSteps.forEach(step => {
      if (step.nodeKey) keys.add(step.nodeKey);
    });
    
    // Sort keys to maintain some order (root-0, root-1, etc.)
    return Array.from(keys).sort((a, b) => {
      // Simple natural sort for root-N
      if (a.startsWith('root-') && b.startsWith('root-')) {
        const numA = parseInt(a.split('-')[1]);
        const numB = parseInt(b.split('-')[1]);
        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      }
      return a.localeCompare(b);
    });
  }, [executionSteps]);

  // Space key detection for panning
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const mouseIsOverRef = useRef(false);

  // Plus button context menu state
  const [plusButtonContextMenu, setPlusButtonContextMenu] = useState<{
    isOpen: boolean;
    position: { x: number; y: number };
    context: { fromKey?: string; toKey?: string };
  } | null>(null);

  // Empty box context menu state (for paste only)
  const [emptyBoxContextMenu, setEmptyBoxContextMenu] = useState<{
    isOpen: boolean;
    position: { x: number; y: number };
    parentNodeKey?: string; // Key of parent node (def/for/do) for empty body, undefined for main canvas
  } | null>(null);

  // Node pasting hook
  const { clipboard, handlePasteToEmpty: pasteToEmpty, handlePlusButtonPaste: plusButtonPaste } = useNodePasting({
    script,
    ast,
    eventAST,
    onScriptChange,
  });

  // Node deletion hook — deletion is now a single synchronous step
  // (no confirmation modal). The legacy `showDeleteConfirm` /
  // confirm/cancel exports are kept as no-ops on the hook side so any
  // older binding keeps type-checking; we don't use them here.
  const { initiateDelete } = useNodeDeletion({
    script,
    onScriptChange,
    onClearSelection: () => {
      setSelectedNodeKey(null);
      setSelectedNodeKeys([]);
      setInternalSelectedNode(null);
      onNodeSelect?.(null);
    },
  });

  // Track if Hand tool is toggled (H key) vs held (Space)
  const handToolActiveRef = React.useRef(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable ||
        !!target.closest?.('.ace_editor') ||
        !!target.closest?.('.monaco-editor');

      // Space = temporary pan (hold). User intent rule: if the focus
      // is on any text-input surface (incl. Monaco), space ALWAYS goes
      // to the input — regardless of where the mouse cursor happens
      // to be. The previous mouse-over fast path violated this and
      // ate spaces typed in the side-panel code editor whenever the
      // pointer was hovering the canvas. Don't stopPropagation — the
      // outer space-pan handler in RobinPathNodes.tsx still needs to
      // see the same event so isSpacePanningAtom flips and ReactFlow
      // switches from selection-on-drag to pan-on-drag.
      if (e.code === "Space") {
        if (isInput) return;
        setIsSpacePressed(true);
        containerRef.current?.focus();
        e.preventDefault();
        return;
      }

      // H = toggle Hand tool (Figma pattern)
      if (e.key === "h" || e.key === "H") {
        if (isInput) return;
        handToolActiveRef.current = !handToolActiveRef.current;
        setIsSpacePressed(handToolActiveRef.current);
        if (handToolActiveRef.current) {
          containerRef.current?.focus();
        }
        return;
      }

      // Escape = exit Hand tool if active
      if (e.key === "Escape" && handToolActiveRef.current) {
        handToolActiveRef.current = false;
        setIsSpacePressed(false);
        return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && !handToolActiveRef.current) {
        setIsSpacePressed(false);
      }
    };

    const handleBlur = () => {
      if (!handToolActiveRef.current) {
        setIsSpacePressed(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  // ── Figma-like smooth zoom/pan helpers ──

  // Snap scale to 100% when close (within 3%)
  const snapScale = React.useCallback((s: number) => {
    if (Math.abs(s - 1) < 0.03) return 1;
    if (Math.abs(s - 0.5) < 0.02) return 0.5;
    if (Math.abs(s - 2) < 0.04) return 2;
    return s;
  }, []);

  // Smooth zoom toward a point with easing
  const zoomTowardSmooth = React.useCallback((
    clientX: number, clientY: number, zoomIn: boolean, animMs = 250
  ) => {
    if (!transformRef.current || !containerRef.current) return;
    const { positionX, positionY, scale } = transformRef.current.state;
    // Small step per keypress — feels deliberate, not jumpy
    const factor = zoomIn ? 1.15 : 1 / 1.15;
    const raw = scale * factor;
    const newScale = snapScale(Math.min(Math.max(raw, 0.4), 3));
    const rect = containerRef.current.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const sc = newScale / scale;
    const newX = mx - (mx - positionX) * sc;
    const newY = my - (my - positionY) * sc;
    transformRef.current.setTransform(newX, newY, newScale, animMs);
    transformRef.current.state = { positionX: newX, positionY: newY, scale: newScale };
    onTransformChange(transformRef.current);
  }, [onTransformChange, snapScale]);

  // Zoom toward canvas center
  const zoomCenter = React.useCallback((zoomIn: boolean) => {
    if (!containerRef.current) return;
    const r = containerRef.current.getBoundingClientRect();
    zoomTowardSmooth(r.left + r.width / 2, r.top + r.height / 2, zoomIn, 250);
  }, [zoomTowardSmooth]);

  // Reset zoom to 100% with smooth animation
  const resetZoom = React.useCallback(() => {
    if (!transformRef.current) return;
    const { positionX, positionY } = transformRef.current.state;
    // Keep position, just reset scale — feels less disorienting
    transformRef.current.setTransform(positionX, positionY, 1, 400);
    setTimeout(() => {
      if (transformRef.current) {
        transformRef.current.state = { ...transformRef.current.state, scale: 1 };
        onTransformChange(transformRef.current);
      }
    }, 450);
  }, [onTransformChange]);

  // Fit all nodes in view with smooth animation
  const fitToView = React.useCallback(() => {
    if (!transformRef.current || !nodesContainerRef.current) return;

    // Use the library's built-in zoomToElement on the main nodes wrapper
    const wrapper = nodesContainerRef.current.querySelector('.comp-rp-ast-main-nodes-wrapper') as HTMLElement | null;
    if (wrapper && wrapper.children.length > 0) {
      // Smooth 300ms animation like Figma — never instant jumps
      transformRef.current.zoomToElement(wrapper, 1, 300, "easeOut");
      return;
    }

    // Fallback: center the view
    transformRef.current.centerView(1, 300, "easeOut");
  }, [onTransformChange]);

  // Auto fit-to-view when nodes first render
  useEffect(() => {
    const el = nodesContainerRef.current;
    if (!el || hasFittedOnLoadRef.current) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0 && !hasFittedOnLoadRef.current) {
          hasFittedOnLoadRef.current = true;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              fitToView();
            });
          });
          observer.disconnect();
        }
      }
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, [fitToView]);

  // Re-center when layout changes: editor open/close or tab switch
  const prevEditorOpenRef = useRef(isNodeEditorOpen);
  const prevActiveTabRef = useRef(activeTab);
  useEffect(() => {
    if (!hasFittedOnLoadRef.current || !transformRef.current) return;
    const editorChanged = prevEditorOpenRef.current !== isNodeEditorOpen;
    const tabChanged = prevActiveTabRef.current !== activeTab;
    prevEditorOpenRef.current = isNodeEditorOpen;
    prevActiveTabRef.current = activeTab;

    if (editorChanged || tabChanged) {
      // Wait for DOM to settle after layout change
      const timer = setTimeout(() => fitToView(), 150);
      return () => clearTimeout(timer);
    }
  }, [isNodeEditorOpen, activeTab, fitToView]);


  // Helper: zoom to selected node(s)
  const zoomToSelection = React.useCallback(() => {
    if (!transformRef.current || !containerRef.current || !selectedNodeKey) return;
    const nodeEl = containerRef.current.querySelector(`[data-node-key="${selectedNodeKey}"]`) as HTMLElement;
    if (!nodeEl) return;

    const cRect = containerRef.current.getBoundingClientRect();
    const nRect = nodeEl.getBoundingClientRect();
    const curScale = transformRef.current.state.scale;
    const cw = nRect.width / curScale;
    const ch = nRect.height / curScale;
    if (cw <= 0 || ch <= 0) return;

    const pad = 120;
    const sX = (cRect.width - pad * 2) / cw;
    const sY = (cRect.height - pad * 2) / ch;
    const newScale = snapScale(Math.min(Math.max(Math.min(sX, sY), 0.5), 2));

    // Get node center relative to the transform origin
    const nodeCX = (nRect.left - cRect.left + nRect.width / 2 - transformRef.current.state.positionX) / curScale;
    const nodeCY = (nRect.top - cRect.top + nRect.height / 2 - transformRef.current.state.positionY) / curScale;
    const newX = cRect.width / 2 - nodeCX * newScale;
    const newY = cRect.height / 2 - nodeCY * newScale;

    transformRef.current.setTransform(newX, newY, newScale, 400);
    setTimeout(() => {
      if (transformRef.current) {
        transformRef.current.state = { positionX: newX, positionY: newY, scale: newScale };
        onTransformChange(transformRef.current);
      }
    }, 450);
  }, [onTransformChange, snapScale, selectedNodeKey]);


  const [settings, setSettings] = useAtom(settingsAtom);

  // Navigator Resizing Logic
  const {
    width: navigatorWidth,
    startResize: startNavigatorResize
  } = usePanelResize(
    "left",
    settings.navigatorWidth,
    200,
    150
  );

  useEffect(() => {
    if (navigatorWidth !== settings.navigatorWidth) {
      setSettings(prev => ({ ...prev, navigatorWidth }));
    }
  }, [navigatorWidth, setSettings, settings.navigatorWidth]);

  // Panel Resizing Logic (Node Editor)
  // Always use actual placement so resize works even when no node is selected
  const {
    width: nodeEditorWidth,
    height: nodeEditorHeight,
    startResize: startNodeEditorResize
  } = usePanelResize(
    placement,
    settings.nodeEditorWidth,
    settings.nodeEditorHeight
  );

  // Update settings when dimensions change
  useEffect(() => {
    if (nodeEditorWidth !== settings.nodeEditorWidth || nodeEditorHeight !== settings.nodeEditorHeight) {
      setSettings(prev => ({
        ...prev,
        nodeEditorWidth,
        nodeEditorHeight
      }));
    }
  }, [nodeEditorWidth, nodeEditorHeight, setSettings, settings.nodeEditorWidth, settings.nodeEditorHeight]);

  const {
    width: codeEditorWidth,
    height: codeEditorHeight,
    startResize: startCodeEditorResize
  } = usePanelResize(
    showEditor ? editorPlacement : "off",
    settings.codeEditorWidth,
    settings.codeEditorHeight
  );

  // Update settings when code editor dimensions change
  useEffect(() => {
    if (codeEditorWidth !== settings.codeEditorWidth || codeEditorHeight !== settings.codeEditorHeight) {
      setSettings(prev => ({
        ...prev,
        codeEditorWidth,
        codeEditorHeight
      }));
    }
  }, [codeEditorWidth, codeEditorHeight, setSettings, settings.codeEditorWidth, settings.codeEditorHeight]);

  const {
    width: devToolSidebarWidth,
    startResize: startDevToolSidebarResize
  } = usePanelResize(
    (showEditor && editorPlacement !== "off") ? "left" : "off",
    180,
    0
  );

  const renderResizeHandle = (panelPlacement: string, onMouseDown: (e: any) => void) => {
    const style: React.CSSProperties = {};
    const handleSize = 10;

    if (panelPlacement === "right") {
      style.left = -handleSize / 2;
      style.width = handleSize;
      style.height = "100%";
      style.top = 0;
      style.cursor = "col-resize";
    } else if (panelPlacement === "left") {
      style.right = -handleSize / 2;
      style.width = handleSize;
      style.height = "100%";
      style.top = 0;
      style.cursor = "col-resize";
    } else if (panelPlacement === "bottom") {
      style.top = -handleSize / 2;
      style.height = handleSize;
      style.width = "100%";
      style.left = 0;
      style.cursor = "row-resize";
    } else if (panelPlacement === "top") {
      style.bottom = -handleSize / 2;
      style.height = handleSize;
      style.width = "100%";
      style.left = 0;
      style.cursor = "row-resize";
    } else {
      return null;
    }

    return (
      <div
        className="panel-rp-node-editor__resize-handle"
        style={style}
        onMouseDown={onMouseDown}
      />
    );
  };

  const getPanelStyle = (panelPlacement: string, w: number, h: number) => {
    const style: React.CSSProperties = { position: "relative" };
    if (panelPlacement === "right" || panelPlacement === "left") {
      style.width = w;
      style.flex = `0 0 ${w}px`;
    } else if (panelPlacement === "bottom" || panelPlacement === "top") {
      style.height = h;
      style.flex = `0 0 ${h}px`;
      style.minHeight = "0";
      style.width = "100%";
    }
    return style;
  };

  const handleAddNode = useCallback((context: { fromKey?: string; toKey?: string }, e?: React.MouseEvent) => {
    // Capture click position for mini popup mode
    if (e) {
      setLastClickPosition({ x: e.clientX, y: e.clientY });
    }
    setIsNodeEditorOpen(true);
    setAddContext(context);
    setInternalSelectedNode(null);
    setSelectedNodeKey(null);
    setSelectedNodeKeys([]);
    onNodeSelect?.(null);
  }, [setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, onNodeSelect, setLastClickPosition]);

  // Handler for plus button context menu
  const handlePlusButtonContextMenu = useCallback((e: React.MouseEvent, context: { fromKey?: string; toKey?: string }) => {
    setPlusButtonContextMenu({
      isOpen: true,
      position: { x: e.clientX, y: e.clientY },
      context,
    });
  }, []);

  const closePlusButtonContextMenu = useCallback(() => {
    setPlusButtonContextMenu(null);
  }, []);

  // Empty box context menu handlers
  const handleEmptyBoxContextMenu = useCallback((e: React.MouseEvent, parentNodeKey?: string) => {
    e.preventDefault();
    e.stopPropagation();
    setEmptyBoxContextMenu({
      isOpen: true,
      position: { x: e.clientX, y: e.clientY },
      parentNodeKey,
    });
  }, []);

  const closeEmptyBoxContextMenu = useCallback(() => {
    setEmptyBoxContextMenu(null);
  }, []);

  // Wrapper for paste to empty that uses the hook and closes menu
  const handlePasteToEmpty = useCallback(() => {
    if (!emptyBoxContextMenu) return;
    pasteToEmpty({ parentNodeKey: emptyBoxContextMenu.parentNodeKey });
    closeEmptyBoxContextMenu();
  }, [emptyBoxContextMenu, pasteToEmpty, closeEmptyBoxContextMenu]);

  // Handler for opening add mode from plus button context menu
  const handlePlusButtonOpenAddMode = useCallback(() => {
    if (plusButtonContextMenu) {
      // Use the position from when the context menu was opened
      setLastClickPosition(plusButtonContextMenu.position);
      setIsNodeEditorOpen(true);
      setAddContext(plusButtonContextMenu.context);
      setInternalSelectedNode(null);
      setSelectedNodeKey(null);
      setSelectedNodeKeys([]);
      onNodeSelect?.(null);
      closePlusButtonContextMenu();
    }
  }, [plusButtonContextMenu, setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, onNodeSelect, closePlusButtonContextMenu, setLastClickPosition]);

  // Helper to find a node by key in AST
  const findNodeByKey = useCallback((key: string, nodes: ASTNode[]): ASTNode | null => {
    const findInNodes = (nodeList: ASTNode[], parentKey: string): ASTNode | null => {
      for (let i = 0; i < nodeList.length; i++) {
        const node = nodeList[i];
        const nodeKey = `${parentKey}-${i}`;

        if (nodeKey === key) {
          return node;
        }

        // Check children
        if (node.body) {
          const found = findInNodes(node.body, nodeKey);
          if (found) return found;
        }
        if (node.thenBranch) {
          const found = findInNodes(node.thenBranch, `${nodeKey}-then`);
          if (found) return found;
        }
        if (node.elseBranch) {
          const found = findInNodes(node.elseBranch, `${nodeKey}-else`);
          if (found) return found;
        }
        if (node.elseifBranches) {
          for (let j = 0; j < node.elseifBranches.length; j++) {
            const branch = node.elseifBranches[j];
            if (branch.body) {
              const found = findInNodes(branch.body, `${nodeKey}-elseif-${j}`);
              if (found) return found;
            }
          }
        }
        if (node.blocks) {
          for (let j = 0; j < node.blocks.length; j++) {
            const block = node.blocks[j];
            if (block.body) {
              const found = findInNodes(block.body, `${nodeKey}-do-${j}`);
              if (found) return found;
            }
          }
        }
      }
      return null;
    };
    return findInNodes(nodes, "root");
  }, []);

  // Wrapper for onNodeSelectWithTab that also clears addContext when a node is selected
  const handleNodeEditorSelect = useCallback((nodeInfo: any) => {
    // Clear add context when a node is selected (e.g., after adding a new node)
    if (nodeInfo && addContext) {
      setAddContext(null);
    }

    // Update internal state if node info is provided
    if (nodeInfo && nodeInfo.key) {
      // Find the actual node from the current AST using the key
      // This ensures we get the node with proper metadata (codePos, etc.)
      const actualNode = ast ? findNodeByKey(nodeInfo.key, ast) : nodeInfo.node;

      setInternalSelectedNode(actualNode || nodeInfo.node);
      setSelectedNodeKey(nodeInfo.key);
      setSelectedNodeKeys([nodeInfo.key]);
      setIsNodeEditorOpen(true);

      // Also update the sidebar navigator selection
      setDevToolSelectedNodeKey(nodeInfo.key);

      // Update mini popup position when in mini mode
      if (placement === "mini" && lastClickPosition.x !== 0 && lastClickPosition.y !== 0) {
        setMiniPopupPosition({ ...lastClickPosition });
      }

      // Call the parent's onNodeSelectWithTab with the actual node
      onNodeSelectWithTab?.({ node: actualNode || nodeInfo.node, key: nodeInfo.key });
    } else {
      onNodeSelectWithTab?.(nodeInfo);
    }
  }, [addContext, setAddContext, setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, setIsNodeEditorOpen, setDevToolSelectedNodeKey, onNodeSelectWithTab, ast, findNodeByKey, placement, lastClickPosition]);

  // Handler for adding node from recently used in plus button context menu
  const handlePlusButtonAddNode = useCallback((moduleName: string, methodName: string) => {
    if (!plusButtonContextMenu) return;

    const { fromKey, toKey } = plusButtonContextMenu.context;

    // Open add mode with pre-selected module/method
    setIsNodeEditorOpen(true);
    setAddContext({
      fromKey,
      toKey,
      preSelectedModule: moduleName,
      preSelectedMethod: methodName,
    });
    setInternalSelectedNode(null);
    setSelectedNodeKey(null);
    setSelectedNodeKeys([]);
    onNodeSelect?.(null);
    closePlusButtonContextMenu();
  }, [plusButtonContextMenu, setIsNodeEditorOpen, setAddContext, setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, onNodeSelect, closePlusButtonContextMenu]);

  // Wrapper for plus button paste that uses the hook and closes menu
  const handlePlusButtonPaste = useCallback(() => {
    if (!plusButtonContextMenu) return;
    plusButtonPaste(plusButtonContextMenu.context);
    closePlusButtonContextMenu();
  }, [plusButtonContextMenu, plusButtonPaste, closePlusButtonContextMenu]);

  useEffect(() => {
    if (selectedNode) {
      setAddContext(null);
    }
  }, [selectedNode]);

  const astForConnections = useAtomValue(astForConnectionsAtom);
  const nodeViewStyle = useAtomValue(nodeViewStyleAtom);

  const nodesContainerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef<any>(null);
  const graphAreaRef = useRef<HTMLDivElement>(null);

  // Undo/redo stacks for Ctrl+Z / Ctrl+Shift+Z
  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const prevScriptRef = useRef(script);
  const isUndoRedoRef = useRef(false);
  const MAX_UNDO = 50;

  // Track script changes for undo stack
  useEffect(() => {
    if (isUndoRedoRef.current) {
      isUndoRedoRef.current = false;
      prevScriptRef.current = script;
      return;
    }
    if (script !== prevScriptRef.current && prevScriptRef.current) {
      undoStackRef.current.push(prevScriptRef.current);
      if (undoStackRef.current.length > MAX_UNDO) undoStackRef.current.shift();
      redoStackRef.current = []; // clear redo on new change
    }
    prevScriptRef.current = script;
  }, [script]);

  // Re-rendered version counter so menus can show enabled/disabled
  // state for Undo/Redo. Stacks are refs (mutated outside React),
  // so we bump a counter whenever undo/redo runs.
  const [_undoVersion, setUndoVersion] = useState(0);

  // Shared undo/redo callbacks — wired into both the keyboard
  // shortcut layer and the context menus. Keep the logic in one place
  // so Ctrl+Z and right-click → Undo always agree.
  const doUndo = useCallback(() => {
    if (undoStackRef.current.length === 0 || !onRestoreScript) return;
    isUndoRedoRef.current = true;
    const prev = undoStackRef.current.pop()!;
    redoStackRef.current.push(script);
    onRestoreScript(prev);
    setUndoVersion((v) => v + 1);
  }, [script, onRestoreScript]);
  const doRedo = useCallback(() => {
    if (redoStackRef.current.length === 0 || !onRestoreScript) return;
    isUndoRedoRef.current = true;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push(script);
    onRestoreScript(next);
    setUndoVersion((v) => v + 1);
  }, [script, onRestoreScript]);
  const canUndo = undoStackRef.current.length > 0;
  const canRedo = redoStackRef.current.length > 0;
  const [graphAreaHeight, setGraphAreaHeight] = useState(0);
  const hasFittedOnLoadRef = useRef(false);

  // Wheel zoom + pan — extracted to useGraphCanvasWheel.
  useGraphCanvasWheel({ containerRef, transformRef, onTransformChange });

  // Keyboard shortcuts + middle-mouse pan are wired further below
  // (after `astForNodeEditor` is computed, since they need the
  // view-filtered AST to make Delete work in sub-tabs).

  // Click-away closes the node editor (any placement). Skip when
  // clicking inside the editor itself, on a node (which selects), on
  // any portal-mounted UI (context menus, ThemeEditor, plus-button menu),
  // or on the floating-modal overlay (handled separately by the modal's
  // own backdrop). Triggers on mousedown to feel snappy and to fire
  // before the click-target's own handlers.
  useEffect(() => {
    if (!isNodeEditorOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Drag-select that started inside the editor and released over
      // any safe surface (navigator, dev panel, etc.) was firing click
      // on the common ancestor and tearing the editor down. Treat any
      // click that ends with a non-empty selection as a text-drag
      // gesture and skip the close — the user was selecting text, not
      // dismissing the editor.
      const selection = window.getSelection?.();
      if (selection && selection.toString().length > 0) {
        return;
      }
      if (
        target.closest('[data-rp-node-editor-mount="true"]') ||
        target.closest(".panel-rp-node-editor") ||
        target.closest(".pane-rp-floating-editor-modal") ||
        target.closest(".comp-rp-mini-node-editor-popup") ||
        target.closest(".comp-rp-context-menu") ||
        target.closest(".react-flow__node") ||
        target.closest(".comp-rp-ast-node") ||
        target.closest(".comp-rp-graph-tab-bar") ||
        target.closest(".comp-rp-execution-toolbar") ||
        target.closest(".pane-rp-ast-navigator") ||
        // Dev tool panel column — clicking inside the result/log/
        // variables tabs should not yank the node editor closed,
        // especially in Result mode where the panel is the entire
        // right side of the canvas.
        target.closest(".comp-rp-dev-tool__column") ||
        target.closest(".comp-rp-dev-panel-host") ||
        target.closest(".comp-rp-add-row") ||
        target.closest(".comp-rp-confirm__overlay") ||
        target.closest(".comp-rp-confirmation__overlay") ||
        // Portalled dropdowns from inside the editor — clicking an
        // option renders outside the editor's DOM tree (it's a body
        // portal) so without these selectors the next mousedown was
        // treated as click-away and closed the whole editor.
        target.closest(".comp-rp-type-selector__dropdown") ||
        target.closest(".comp-rp-custom-select__menu") ||
        target.closest(".comp-rp-select__container") ||
        target.closest("[data-floating-ui-portal]") ||
        // Anything inside React Flow's chrome (pane, renderer, viewport,
        // selection rect, edges, …) — pan, drag-select and stray clicks
        // on the canvas should never tear the editor down. Node clicks
        // are still selected by their dedicated `.react-flow__node`
        // selector above.
        target.closest(".react-flow") ||
        target.closest(".comp-rp-ast-transform-container")
      ) {
        return;
      }
      // Outside everything we care about → close the editor and clear selection.
      setIsNodeEditorOpen(false);
      setSelectedNodeKey(null);
      setSelectedNodeKeys([]);
      setInternalSelectedNode(null);
      setAddContext(null);
      onNodeSelect?.(null);
    };
    // Use `click` (not `mousedown`) so a drag-select gesture — which
    // releases mouse on the pane after a movement threshold — does NOT
    // synthesise a click on the pane and never reaches this handler.
    document.addEventListener("click", handler, true);
    return () => document.removeEventListener("click", handler, true);
  }, [
    isNodeEditorOpen,
    setIsNodeEditorOpen,
    setSelectedNodeKey,
    setSelectedNodeKeys,
    setInternalSelectedNode,
    setAddContext,
    onNodeSelect,
  ]);

  // Track graph area height for floating navigator
  useEffect(() => {
    if (!graphAreaRef.current || !floatingNavigator) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setGraphAreaHeight(entry.contentRect.height);
      }
    });

    resizeObserver.observe(graphAreaRef.current);
    // Set initial height
    setGraphAreaHeight(graphAreaRef.current.clientHeight);

    return () => resizeObserver.disconnect();
  }, [floatingNavigator]);

  // Hook for panning to a node
  const { panToNode } = usePanToNode({
    nodesContainerRef,
    transformRef,
    onNodeSelect,
    onTransformChange,
  });

  // Hook for selection box (drag-to-select multiple nodes)
  const {
    selectionBox,
    handleContainerMouseDown,
    handleContainerMouseMove,
    handleContainerMouseUp,
  } = useSelectionBox({
    containerRef,
    nodesContainerRef,
    activeTab,
    isSpacePressed,
    callbacks: {
      onSingleSelect: (nodeKey: string) => {
        setSelectedNodeKeys([nodeKey]);
        setSelectedNodeKey(nodeKey);
      },
      onMultiSelect: (nodeKeys: string[]) => {
        setSelectedNodeKeys(nodeKeys);
        setSelectedNodeKey(null);
        setInternalSelectedNode(null);
        setAddContext(null);
      },
      onClearSelection: () => {
        setSelectedNodeKey(null);
        setSelectedNodeKeys([]);
        setInternalSelectedNode(null);
        setAddContext(null);
        onNodeSelect?.(null);
      },
    },
  });

  // Hook for node context menu
  const {
    contextMenu,
    openContextMenu,
    closeContextMenu,
    copyNode,
    cutNode,
    deleteNode,
    duplicateNode,
    wrapAsGroup,
    canWrapAsGroup,
    unwrapGroup,
    canUnwrapGroup,
    pasteBefore,
    pasteAfter,
    replaceNode,
    hasClipboard,
    // Keyboard-friendly direct versions
    copyNodeDirect,
    cutNodeDirect,
    deleteNodeDirect,
    duplicateNodeDirect,
    pasteNodeDirect,
  } = useNodeContextMenu({ script, onScriptChange, onNodeSelect: handleNodeEditorSelect });

  // Append clipboard contents at the end of the currently-visible scope.
  // Main tab → end of root AST. def/for/do/event/func tab → end of the
  // anchor's body. Implementation re-uses `pasteNodeDirect` against the
  // last codePos-bearing node in scope, so the script-side splice
  // logic is identical to manual right-click "Paste After".
  const pasteAtEnd = useCallback(() => {
    if (!clipboard) return;
    let scope: ASTNode[] = [];
    if (activeTab === 'main') {
      scope = ast || [];
    } else {
      const tab = tabs.find(t => t.id === activeTab);
      if (tab?.nodeKey?.startsWith('func-')) {
        const funcName = tab.nodeKey.replace('func-', '');
        const func = extractedFunctions.find(f => f.name === funcName);
        scope = func?.body || [];
      } else if (tab?.nodeKey?.startsWith('event-')) {
        const idx = parseInt(tab.nodeKey.replace('event-', ''), 10);
        if (!isNaN(idx) && eventAST?.[idx]) scope = eventAST[idx].body || [];
      } else if (tab?.nodeKey) {
        const parent = findNodeInAST(tab.nodeKey, ast);
        scope = parent?.body || [];
      }
    }
    // Walk scope in reverse to find the last node with codePos. Comment
    // / set-bundle synthetics and tab anchors don't carry codePos so
    // they're naturally skipped.
    const lastWithPos = [...scope].reverse().find(n => !!n?.codePos);
    if (lastWithPos) {
      pasteNodeDirect(lastWithPos, 'after');
    }
  }, [clipboard, activeTab, ast, tabs, extractedFunctions, eventAST, pasteNodeDirect]);

  // Keyboard shortcuts for node operations
  useKeyboardShortcuts({
    ast,
    openBlock: activeTab,
    clipboard,
    selection: {
      selectedNodeKey,
      selectedNodeKeys,
      internalSelectedNode,
    },
    selectionSetters: {
      setSelectedNodeKey,
      setSelectedNodeKeys,
      setInternalSelectedNode,
    },
    pasteAtEnd,
    nodeOperations: {
      copyNodeDirect,
      cutNodeDirect,
      deleteNodeDirect,
      duplicateNodeDirect,
      pasteNodeDirect,
    },
  });

  // Recently used nodes for context menu
  const [recentlyUsedNodes] = useAtom(recentlyUsedNodesAtom);

  // Transform recently used nodes into the format needed for context menu
  const recentNodesForContextMenu: RecentNodeItem[] = useMemo(() => {
    return recentlyUsedNodes.slice(0, 5).map((usage) => {
      const parts = usage.nodeType.includes('.')
        ? usage.nodeType.split('.')
        : ['core', usage.nodeType];
      return {
        nodeType: usage.nodeType,
        moduleName: parts[0],
        methodName: parts.slice(1).join('.'),
      };
    });
  }, [recentlyUsedNodes]);

  // Handlers for adding nodes from context menu - opens add mode with pre-selected method
  const handleAddNodeBefore = useCallback((moduleName: string, methodName: string) => {
    if (!contextMenu.node || !contextMenu.nodeKey) return;

    // For multi-selection, use the first node (by code position)
    let targetKey = contextMenu.nodeKey;
    if (contextMenu.nodes.length > 1) {
      const sortedNodes = [...contextMenu.nodes].sort((a, b) => (a.codePos?.startRow || 0) - (b.codePos?.startRow || 0));
      const firstNode = sortedNodes[0];
      const firstNodeIndex = contextMenu.nodes.indexOf(firstNode);
      if (firstNodeIndex >= 0 && contextMenu.nodeKeys[firstNodeIndex]) {
        targetKey = contextMenu.nodeKeys[firstNodeIndex];
      }
    }

    // Open add mode with pre-selected module/method
    setIsNodeEditorOpen(true);
    setAddContext({
      fromKey: targetKey,
      toKey: targetKey,
      preSelectedModule: moduleName,
      preSelectedMethod: methodName,
    });
    setInternalSelectedNode(null);
    setSelectedNodeKey(null);
    setSelectedNodeKeys([]);
    closeContextMenu();
  }, [contextMenu.node, contextMenu.nodeKey, contextMenu.nodes, contextMenu.nodeKeys, setIsNodeEditorOpen, setAddContext, setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, closeContextMenu]);

  const handleAddNodeAfter = useCallback((moduleName: string, methodName: string) => {
    if (!contextMenu.node || !contextMenu.nodeKey) return;

    // For multi-selection, use the last node (by code position)
    let targetKey = contextMenu.nodeKey;
    if (contextMenu.nodes.length > 1) {
      const sortedNodes = [...contextMenu.nodes].sort((a, b) => (a.codePos?.startRow || 0) - (b.codePos?.startRow || 0));
      const lastNode = sortedNodes[sortedNodes.length - 1];
      const lastNodeIndex = contextMenu.nodes.indexOf(lastNode);
      if (lastNodeIndex >= 0 && contextMenu.nodeKeys[lastNodeIndex]) {
        targetKey = contextMenu.nodeKeys[lastNodeIndex];
      }
    }

    // Open add mode with pre-selected module/method
    setIsNodeEditorOpen(true);
    setAddContext({
      fromKey: targetKey,
      preSelectedModule: moduleName,
      preSelectedMethod: methodName,
    });
    setInternalSelectedNode(null);
    setSelectedNodeKey(null);
    setSelectedNodeKeys([]);
    closeContextMenu();
  }, [contextMenu.node, contextMenu.nodeKey, contextMenu.nodes, contextMenu.nodeKeys, setIsNodeEditorOpen, setAddContext, setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, closeContextMenu]);

  // Handler for opening add mode from context menu
  const handleOpenAddMode = useCallback((position: 'before' | 'after') => {
    if (!contextMenu.node || !contextMenu.nodeKey) return;

    // For multi-selection, use first node for "before" and last node for "after"
    let targetKey = contextMenu.nodeKey;
    if (contextMenu.nodes.length > 1) {
      const sortedNodes = [...contextMenu.nodes].sort((a, b) => (a.codePos?.startRow || 0) - (b.codePos?.startRow || 0));
      const targetNode = position === 'before' ? sortedNodes[0] : sortedNodes[sortedNodes.length - 1];
      const targetNodeIndex = contextMenu.nodes.indexOf(targetNode);
      if (targetNodeIndex >= 0 && contextMenu.nodeKeys[targetNodeIndex]) {
        targetKey = contextMenu.nodeKeys[targetNodeIndex];
      }
    }

    // Open add mode with the context of the target node
    // For "before", we use the previous node's key as fromKey
    // For "after", we use the current node's key as fromKey
    setIsNodeEditorOpen(true);
    setAddContext({
      fromKey: targetKey,
      toKey: position === 'before' ? targetKey : undefined,
    });
    setInternalSelectedNode(null);
    setSelectedNodeKey(null);
    setSelectedNodeKeys([]);
    closeContextMenu();
  }, [contextMenu.node, contextMenu.nodeKey, contextMenu.nodes, contextMenu.nodeKeys, setIsNodeEditorOpen, setAddContext, setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, closeContextMenu]);

  // Delete confirmation handler - uses the deletion hook
  const handleDeleteClick = useCallback(() => {
    const nodesToDelete = contextMenu.nodes.length > 0 ? contextMenu.nodes : (contextMenu.node ? [contextMenu.node] : []);
    closeContextMenu();
    initiateDelete(nodesToDelete);
  }, [closeContextMenu, contextMenu.node, contextMenu.nodes, initiateDelete]);

  // Cut wrapper — drops the editor + selection like delete does. The
  // raw `cutNode` from useNodeContextMenu only writes to the clipboard
  // and splices the script; without this wrapper the editor would
  // remain mounted on a node that no longer exists.
  const handleCut = useCallback(async () => {
    await cutNode();
    setIsNodeEditorOpen(false);
    setAddContext(null);
    setInternalSelectedNode(null);
    setSelectedNodeKey(null);
    setSelectedNodeKeys([]);
    onNodeSelect?.(null);
  }, [cutNode, setIsNodeEditorOpen, setAddContext, setInternalSelectedNode, setSelectedNodeKey, setSelectedNodeKeys, onNodeSelect]);

  // Set the context menu callback for nodes with multi-selection support
  const setOnNodeContextMenu = useSetAtom(onNodeContextMenuAtom);
  useEffect(() => {
    const handleContextMenuWithMultiSelect = (e: React.MouseEvent, node: ASTNode, nodeKey: string) => {
      // Check if the right-clicked node is part of multi-selection
      if (selectedNodeKeys.length > 1 && selectedNodeKeys.includes(nodeKey)) {
        // Get all selected nodes from AST
        const selectedNodes: ASTNode[] = [];
        for (const key of selectedNodeKeys) {
          const foundNode = ast ? findNodeByKey(key, ast) : null;
          if (foundNode) {
            selectedNodes.push(foundNode);
          }
        }
        // Sort nodes by their position in code (startRow)
        selectedNodes.sort((a, b) => (a.codePos?.startRow || 0) - (b.codePos?.startRow || 0));
        const sortedKeys = selectedNodes.map(n => {
          const idx = selectedNodeKeys.findIndex(k => {
            const foundNode = ast ? findNodeByKey(k, ast) : null;
            return foundNode === n;
          });
          return selectedNodeKeys[idx];
        }).filter(Boolean);

        openContextMenu(e, node, nodeKey, selectedNodes, sortedKeys.length > 0 ? sortedKeys : selectedNodeKeys);
      } else {
        openContextMenu(e, node, nodeKey);
      }
    };
    setOnNodeContextMenu(() => handleContextMenuWithMultiSelect);
    return () => setOnNodeContextMenu(null);
  }, [setOnNodeContextMenu, openContextMenu, selectedNodeKeys, ast, findNodeByKey]);

  // Compute the AST to pass to NodeEditor based on active tab
  const astForNodeEditor = useMemo(() => {
    if (activeTab === "main") {
      return ast;
    }

    const tab = tabs.find((t) => t.id === activeTab);
    if (!tab) return ast;

    if (tab.nodeKey.startsWith("func-")) {
      const funcName = tab.nodeKey.replace("func-", "");
      const func = extractedFunctions.find((f) => f.name === funcName);
      if (func) {
        // Return body array (or empty array if undefined) for func tabs
        return func.body || [];
      }
    }

    if (tab.nodeKey.startsWith("event-")) {
      const index = parseInt(tab.nodeKey.replace("event-", ""), 10);
      if (!isNaN(index) && eventAST && eventAST[index]) {
        const eventNode = eventAST[index];
        // Return body array (or empty array if undefined) for event tabs
        return eventNode.body || [];
      }
    }

    // Handle def/for/while/do/together/on block tabs (nodeKey like
    // "root-0", "root-2", etc.). The pinned `@robinpath/core 0.39.0`
    // parser used by the WP plugin emits `doBlock`/`forBlock`/etc.,
    // while the workspace parser emits the shorter `do`/`forLoop` —
    // include both spellings so sub-tab body retrieval works on every
    // host. Without `doBlock` here, the WP plugin fell through to
    // `return ast` (the full top-level AST), and the keyboard-delete
    // walker iterated `[comment, comment, doBlock]` at the top level
    // instead of the doBlock's body, so Delete on a bundle inside the
    // sub-tab silently no-op'd (walker found 0 nodes).
    const BLOCK_TAB_TYPES = new Set([
      "define", "defineFunction",
      "forLoop", "forBlock",
      "whileLoop", "whileBlock",
      "do", "doBlock",
      "togetherBlock", // `together` and `ifBlock` have branches: looked up in the whole tree
      "onBlock",
      "node",
    ]);

    const freshNode = findNodeInAST(tab.nodeKey, ast);
    if (freshNode && BLOCK_TAB_TYPES.has(freshNode.type)) {
      return freshNode.body || [];
    }

    // Fallback to tab.node if not found in AST (shouldn't happen normally)
    if (tab.node && BLOCK_TAB_TYPES.has(tab.node.type)) {
      return tab.node.body || [];
    }

    return ast;
  }, [activeTab, ast, extractedFunctions, tabs, eventAST]);
  /** What the keys of the steps in `astForNodeEditor` begin with. */
  const keysFrom = astForNodeEditor === ast ? "root" : activeTab;

  // Keyboard shortcuts + middle-mouse pan — must live AFTER
  // `astForNodeEditor` is computed because the keyboard-delete walker
  // needs the AST the canvas is actually rendering.
  //
  // Sub-tab keyboard delete walks the SUB-TAB BODY (not the full
  // top-level AST). Why: deleting the parent anchor from inside its
  // own sub-tab would be destructive (the user is INSIDE the do block
  // — Delete should remove inner statements, not blow the whole block
  // away). With the body-scoped walk, Delete only resolves keys like
  // `root-2-1` / `root-2-1-set-bundle` (body items and bundles), which
  // covers single- and multi-select inside the sub-tab cleanly while
  // refusing to act on the anchor card key (`root-2` itself).
  useGraphCanvasShortcuts({
    containerRef,
    transformRef,
    undoStackRef,
    redoStackRef,
    isUndoRedoRef,
    ast: astForNodeEditor,
    astPrefix: keysFrom,
    openBlock: activeTab,
    script,
    selectedNodeKey,
    selectedNodeKeys,
    onScriptChange,
    onRun,
    onRunPartial,
    isRunning,
    onTransformChange,
    zoomCenter,
    resetZoom,
    fitToView,
    zoomToSelection,
    initiateDelete,
    onUndo: doUndo,
    onRedo: doRedo,
  });

  // AST for the current sub-tab (used by React Flow canvas)
  // Includes the parent node as the first element so it shows in the flow.
  const tabBodyAst = useMemo((): ASTNode[] => {
    if (activeTab === 'main') return [];
    const tab = tabs.find(t => t.id === activeTab);
    if (!tab) return [];

    let parentNode: ASTNode | null = null;
    if (tab.nodeKey.startsWith('func-')) {
      const funcName = tab.nodeKey.replace('func-', '');
      const func = extractedFunctions.find(f => f.name === funcName);
      if (func) {
        parentNode = {
          type: 'define', name: func.name,
          paramNames: func.paramNames || [],
          body: func.body || [], lastValue: null,
        };
      }
    } else if (tab.nodeKey.startsWith('event-')) {
      const index = parseInt(tab.nodeKey.replace('event-', ''), 10);
      if (!isNaN(index) && eventAST?.[index]) parentNode = eventAST[index];
    } else {
      parentNode = findNodeInAST(tab.nodeKey, ast) || tab.node || null;
    }

    if (!parentNode) return [];

    // These keep their steps in branches, which the canvas draws with the block.
    if (parentNode.type === 'ifBlock' || parentNode.type === 'together') return [{ ...parentNode, _tabKey: tab.nodeKey } as ASTNode];

    // Return the parent node followed by its body children as a flat list.
    // useASTToFlow only expands ifBlock/together/forLoop bodies — for
    // do/define/node blocks we need to flatten here so children show in the flow.
    const body = parentNode.body || [];
    // Create a shallow copy of the parent without body so it renders as a
    // single header node, then append body children as siblings in the flow.
    // Tag it as `_isTabAnchor` so downstream nodes (CustomNodes,
    // context menu, layout) can give it special treatment — no top
    // handle, distinct border, restricted action menu.
    const parentWithoutBody = { ...parentNode, body: undefined, _isTabAnchor: true };
    return [parentWithoutBody, ...body];
  }, [activeTab, ast, extractedFunctions, tabs, eventAST]);

  const renderNode = useCallback(
    (
      node: ASTNode,
      index: number,
      depth: number = 0,
      parentKey: string = "",
      statements?: ASTNode[]
    ) => {
      if (!node || !node.type) {
        return null;
      }

      // Use simplified renderer if in simplified mode
      if (nodeViewStyle === "simplified") {
        const nodeKey = `${parentKey}-${index}`;

        // Compute connected node keys if statements are provided
        let connectedTo: string[] = [];
        if (statements) {
          connectedTo = computeConnectedNodeKeys(
            node,
            nodeKey,
            statements,
            index,
            astForConnections
          );
        }

        return (
          <SimpleNodeRenderer
            key={nodeKey}
            node={node}
            nodeKey={nodeKey}
            depth={depth}
            parentKey={parentKey}
            connectedTo={connectedTo}
            selectedNode={selectedNode}
            onNodeSelect={onNodeSelect}
          />
        );
      }

      const nodeKey = `${parentKey}-${index}`;

      const isExpandable =
        node.type === "define" ||
        node.type === "forLoop" ||
        node.type === "do" ||
        node.type === "node" ||
        node.type === "ifBlock" ||
        node.type === "together";

      // Compute connected node keys if statements are provided
      let connectedTo: string[] = [];
      if (statements) {
        connectedTo = computeConnectedNodeKeys(
          node,
          nodeKey,
          statements,
          index,
          astForConnections
        );
      }

      return (
        <NodeRenderer
          key={nodeKey}
          node={node}
          nodeKey={nodeKey}
          depth={depth}
          parentKey={parentKey}
          isExpandable={isExpandable}
          connectedTo={connectedTo}
          renderNode={renderNodeRef.current}
        />
      );
    },
    [astForConnections, nodeViewStyle, selectedNode, onNodeSelect]
  );

  const renderNodeRef = useRef(renderNode);
  renderNodeRef.current = renderNode;

  const getNodesToRender = useCallback(() => {
    if (activeTab === "main") {
      // Events (onBlock) and defines render only inside their own tabs —
      // navigator's Functions/Events sections open them. Main canvas shows
      // top-level execution flow only.
      const mainNodes = ast
        .map((node, index) => {
          if (node == null || node.type === "onBlock" || node.type === "define")
            return null;
          return renderNodeRef.current(node, index, 0, "root", ast);
        })
        .filter(Boolean);

      const wrappedMainNodes =
        mainNodes.length > 0 ? (
          <div
            className="comp-rp-ast-main-nodes-wrapper"
            key="main-nodes-wrapper"
          >
            {mainNodes}
          </div>
        ) : null;

      return [wrappedMainNodes].filter(Boolean);
    }

    const tab = tabs.find((t) => t.id === activeTab);
    if (!tab) return [];

    let node: ASTNode | null = null;
    if (tab.nodeKey.startsWith("func-")) {
      const funcName = tab.nodeKey.replace("func-", "");
      const func = extractedFunctions.find((f) => f.name === funcName);
      if (func) {
        node = {
          type: "define",
          name: func.name,
          paramNames: func.paramNames || [],
          body: func.body || [],
          lastValue: null,
        };
      }
    } else if (tab.nodeKey.startsWith("event-")) {
      const index = parseInt(tab.nodeKey.replace("event-", ""), 10);
      if (!isNaN(index) && eventAST && eventAST[index]) {
        node = eventAST[index];
      }
    } else {
      node = findNodeInAST(tab.nodeKey, ast);
    }

    if (!node) return [];

    const result: React.ReactNode[] = [];
    const parentKey = "tab-parent";
    const nodeKey = `${parentKey}-0`;

    const isSimpleVarAssignment =
      node.type === "assignment" &&
      node.command &&
      node.command.type === "command" &&
      node.command.name === "_var" &&
      node.command.args &&
      node.command.args.length === 1 &&
      node.command.args[0].type === "var";

    const hasChildren =
      (node.type === "ifBlock" &&
        (node.thenBranch || node.elseBranch || node.elseifBranches)) ||
      (node.type === "together" && node.blocks && node.blocks.length > 0) ||
      (node.type === "define" && node.body) ||
      (node.type === "forLoop" && node.body) ||
      (node.type === "do" && node.body) ||
      (node.type === "node" && node.body) ||
      (node.type === "onBlock" && node.body) ||
      (node.type === "assignment" && node.command && !isSimpleVarAssignment) ||
      (node.type === "inlineIf" && node.command);

    const isExpandable =
      node.type === "define" || node.type === "forLoop" || node.type === "do" || node.type === "node";
    const isIfBlock = node.type === "ifBlock";
    const isTogether = node.type === "together";
    const isOnBlock = node.type === "onBlock";

    if (node.type === "comment") {
      result.push(
        <div
          key={nodeKey}
          data-node-key={nodeKey}
          data-connected-to=""
          className="comp-rp-ast-node comp-rp-ast-comment"
        >
          <div className="comp-rp-ast-node__wrapper">
            <div className="comp-rp-ast-node__box">
              <div className="comp-rp-ast-comment__text">
                {getNodeLabel(node)}
              </div>
            </div>
          </div>
        </div>
      );
      return result;
    } else if (isOnBlock) {
      const onBlockBody = node.body;
      const currentAst =
        activeTab === "main"
          ? [...ast, ...(eventAST || [])]
          : astForConnections;
      const connectedTo =
        onBlockBody && onBlockBody.length > 0
          ? computeConnectedNodeKeys(node, nodeKey, [], -1, currentAst)
          : [];

      result.push(
        <OnBlockNode
          key={nodeKey}
          node={node}
          nodeKey={nodeKey}
          connectedTo={connectedTo}
          renderNode={renderNodeRef.current}
          depth={0}
        />
      );
      return result;
    } else if (isTogether) {
      const currentAst =
        activeTab === "main"
          ? [...ast, ...(eventAST || [])]
          : astForConnections;
      const togetherConnectedTo = computeConnectedNodeKeys(
        node,
        nodeKey,
        [],
        -1,
        currentAst
      );
      const togetherConnectedToAttr =
        togetherConnectedTo.length > 0 ? togetherConnectedTo.join(",") : "";

      result.push(
        <div
          key={nodeKey}
          data-node-key={nodeKey}
          data-connected-to={togetherConnectedToAttr}
          className="comp-rp-ast-node comp-rp-ast-together-cluster"
        >
          <div className="comp-rp-ast-together-blocks">
            {node.blocks &&
              node.blocks.length > 0 &&
              node.blocks.map((doBlock: any, i: number) => (
                <div key={`do-${i}`} className="comp-rp-ast-together-block">
                  <div className="comp-rp-ast-together-block__label-wrapper">
                    <div className="comp-rp-ast-together-block__label">
                      do {i + 1}
                    </div>
                  </div>
                  <div className="comp-rp-ast-together-block__content">
                    {doBlock.body &&
                      doBlock.body.map((child: ASTNode, j: number) =>
                        renderNodeRef.current(
                          child,
                          j,
                          0,
                          `${nodeKey}-do-${i}`,
                          doBlock.body
                        )
                      )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      );
    } else if (isIfBlock) {
      let branchCount = 0;
      if (node.thenBranch && node.thenBranch.length > 0) branchCount++;
      if (node.elseifBranches) branchCount += node.elseifBranches.length;
      if (node.elseBranch && node.elseBranch.length > 0) branchCount++;

      const isSingleBranch = branchCount === 1;

      const currentAst =
        activeTab === "main"
          ? [...ast, ...(eventAST || [])]
          : astForConnections;
      const ifBlockConnectedTo = computeConnectedNodeKeys(
        node,
        nodeKey,
        [],
        -1,
        currentAst
      );
      const ifBlockConnectedToAttr =
        ifBlockConnectedTo.length > 0 ? ifBlockConnectedTo.join(",") : "";

      result.push(
        <div
          key={nodeKey}
          data-node-key={nodeKey}
          data-connected-to={ifBlockConnectedToAttr}
          className="comp-rp-ast-node comp-rp-ast-if-cluster"
        >
          <div
            className={`comp-rp-ast-if-branches${isSingleBranch ? " single-if-node" : ""
              }`}
          >
            {node.thenBranch && node.thenBranch.length > 0 && (
              <div className="comp-rp-ast-branch">
                <div className="comp-rp-ast-branch__label comp-rp-ast-branch--then">
                  if {formatExpr(node.conditionExpr)}
                </div>
                <div className="comp-rp-ast-branch__content">
                  {node.thenBranch.map((child: ASTNode, i: number) =>
                    renderNodeRef.current(
                      child,
                      i,
                      0,
                      `${nodeKey}-then`,
                      node.thenBranch
                    )
                  )}
                </div>
              </div>
            )}
            {node.elseifBranches &&
              node.elseifBranches.map((branch: any, i: number) => (
                <div key={`elseif-${i}`} className="comp-rp-ast-branch">
                  <div className="comp-rp-ast-branch__label comp-rp-ast-branch--elseif">
                    elseif {formatExpr(branch.condition)}
                  </div>
                  <div className="comp-rp-ast-branch__content">
                    {branch.body.map((child: ASTNode, j: number) =>
                      renderNodeRef.current(
                        child,
                        j,
                        0,
                        `${nodeKey}-elseif-${i}`,
                        branch.body
                      )
                    )}
                  </div>
                </div>
              ))}
            {node.elseBranch && node.elseBranch.length > 0 && (
              <div className="comp-rp-ast-branch">
                <div className="comp-rp-ast-branch__label comp-rp-ast-branch--else">
                  else
                </div>
                <div className="comp-rp-ast-branch__content">
                  {node.elseBranch.map((child: ASTNode, i: number) =>
                    renderNodeRef.current(
                      child,
                      i,
                      0,
                      `${nodeKey}-else`,
                      node.elseBranch
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      );
    } else {
      let regularConnectedTo: string[] = [];

      if (
        nodeKey === "tab-parent-0" &&
        (node.type === "define" ||
          node.type === "forLoop" ||
          node.type === "do" ||
          node.type === "node")
      ) {
        const body =
          node.type === "define"
            ? node.body
            : node.type === "forLoop"
              ? node.body
              : node.type === "do"
                ? node.body
                : node.type === "node"
                  ? node.body
                  : null;

        if (body && body.length > 0) {
          let firstChildIndex = -1;
          for (let i = 0; i < body.length; i++) {
            if (body[i] && body[i].type !== "comment") {
              firstChildIndex = i;
              break;
            }
          }

          if (firstChildIndex >= 0) {
            regularConnectedTo = [`${tab.nodeKey}-${firstChildIndex}`];
          }
        }
      }

      const regularConnectedToAttr =
        regularConnectedTo.length > 0 ? regularConnectedTo.join(",") : "";

      // Use simplified renderer if in simplified mode
      if (nodeViewStyle === "simplified") {
        // Compute connectedTo for simplified mode, similar to normal mode
        let simplifiedConnectedTo: string[] = [];

        // For expandable nodes (define, forLoop, do, ifBlock, together), connect to first child
        if (
          nodeKey === "tab-parent-0" &&
          (node.type === "define" ||
            node.type === "forLoop" ||
            node.type === "do" ||
            node.type === "node" ||
            node.type === "ifBlock" ||
            node.type === "together")
        ) {
          let body: ASTNode[] | null = null;
          if (node.type === "define") {
            body = node.body;
          } else if (node.type === "forLoop") {
            body = node.body;
          } else if (node.type === "do") {
            body = node.body;
          } else if (node.type === "node") {
            body = node.body;
          } else if (node.type === "ifBlock") {
            // For ifBlock, connect to first child in thenBranch
            body = node.thenBranch || null;
          } else if (node.type === "together") {
            // For together, connect to first child in first block's body
            if (
              node.blocks &&
              node.blocks.length > 0 &&
              node.blocks[0].body
            ) {
              body = node.blocks[0].body;
            }
          }

          if (body && body.length > 0) {
            let firstChildIndex = -1;
            for (let i = 0; i < body.length; i++) {
              if (body[i] && body[i].type !== "comment") {
                firstChildIndex = i;
                break;
              }
            }

            if (firstChildIndex >= 0) {
              if (node.type === "ifBlock") {
                simplifiedConnectedTo = [
                  `${tab.nodeKey}-then-${firstChildIndex}`,
                ];
              } else if (node.type === "together") {
                simplifiedConnectedTo = [
                  `${tab.nodeKey}-do-0-${firstChildIndex}`,
                ];
              } else {
                simplifiedConnectedTo = [`${tab.nodeKey}-${firstChildIndex}`];
              }
            }
          }
        }

        result.push(
          <SimpleNodeRenderer
            key={nodeKey}
            node={node}
            nodeKey={nodeKey}
            depth={0}
            parentKey={nodeKey}
            connectedTo={simplifiedConnectedTo}
            selectedNode={selectedNode}
            onNodeSelect={onNodeSelect}
            disableExpand={true}
          />
        );
      } else {
        result.push(
          <div
            key={nodeKey}
            data-node-key={nodeKey}
            data-connected-to={regularConnectedToAttr}
            className={`comp-rp-ast-node ${selectedNodeKey === tab.nodeKey ? "comp-rp-ast-node--selected" : ""
              }`}
          >
            <div className="comp-rp-ast-node__wrapper">
              <div
                className={`comp-rp-ast-node__box node-type-${node.type} ${selectedNodeKey === tab.nodeKey ? "comp-rp-ast-node__box--selected" : ""
                  }`}
                onClick={() => {
                  // Allow clicking on parent node in tab view to edit it
                  // Use tab.nodeKey (the actual key) instead of nodeKey (synthetic tab-parent-0)
                  handleNodeEditorSelect({ node, key: tab.nodeKey });
                }}
                style={{ cursor: 'pointer' }}
              >
                <div
                  className={`comp-rp-ast-node__title-bar node-type-${node.type}`}
                >
                  <div className="u-flex-center u-flex-1">
                    {/* Hide icon for function nodes in tab view */}
                    {!(nodeKey === "tab-parent-0" && node.type === "define") && (
                      <span className="comp-rp-ast-node__type-icon">
                        {getNodeIcon(node.type, node)}
                      </span>
                    )}
                    <span className="comp-rp-ast-node__label comp-rp-ast-node__label--small">
                      {getNodeLabel(node)}
                    </span>
                  </div>
                  {/* Hide type label and icon for function nodes in tab view */}
                  {!(nodeKey === "tab-parent-0" && node.type === "define") && (
                    <div className="u-flex-center">
                      <span className="comp-rp-ast-node__type-icon">
                        {getNodeIcon(node.type, node)}
                      </span>
                      <span className="comp-rp-ast-node__type-label">
                        {getNodeTypeLabel(node.type)}
                      </span>
                    </div>
                  )}
                </div>
                {(getNodeDetails(node) ||
                  (node.lastValue !== null &&
                    node.lastValue !== undefined)) && (
                    <div className="comp-rp-ast-node__details comp-rp-ast-node__content-padding">
                      {getNodeDetails(node) && <div>{getNodeDetails(node)}</div>}
                      {node.lastValue !== null &&
                        node.lastValue !== undefined && (
                          <div>
                            Last value:{" "}
                            {formatValue(node.lastValue).substring(0, 40)}
                            {formatValue(node.lastValue).length > 40 ? "..." : ""}
                          </div>
                        )}
                    </div>
                  )}
              </div>
            </div>
            {hasChildren && !isExpandable && (
              <>
                {node.type === "assignment" &&
                  node.command &&
                  !isSimpleVarAssignment && (
                    <div className="comp-rp-ast-node__children">
                      {renderNodeRef.current(node.command, 0, 0, nodeKey, [
                        node.command,
                      ])}
                    </div>
                  )}
                {node.type === "inlineIf" && node.command && (
                  <div className="comp-rp-ast-node__children">
                    {renderNodeRef.current(node.command, 0, 0, nodeKey, [
                      node.command,
                    ])}
                  </div>
                )}
              </>
            )}
          </div>
        );
      }
    }

    const childNodes: React.ReactNode[] = [];
    const onBlockNodes: React.ReactNode[] = [];

    if (node.type === "define" && node.body) {
      node.body.forEach((childNode: ASTNode, index: number) => {
        const rendered = renderNodeRef.current(
          childNode,
          index,
          0,
          tab.nodeKey,
          node.body
        );
        if (childNode && childNode.type === "onBlock") {
          onBlockNodes.push(rendered);
        } else {
          childNodes.push(rendered);
        }
      });
    } else if (node.type === "forLoop" && node.body) {
      node.body.forEach((childNode: ASTNode, index: number) => {
        const rendered = renderNodeRef.current(
          childNode,
          index,
          0,
          tab.nodeKey,
          node.body
        );
        if (childNode && childNode.type === "onBlock") {
          onBlockNodes.push(rendered);
        } else {
          childNodes.push(rendered);
        }
      });
    } else if (node.type === "do" && node.body) {
      node.body.forEach((childNode: ASTNode, index: number) => {
        const rendered = renderNodeRef.current(
          childNode,
          index,
          0,
          tab.nodeKey,
          node.body
        );
        if (childNode && childNode.type === "onBlock") {
          onBlockNodes.push(rendered);
        } else {
          childNodes.push(rendered);
        }
      });
    } else if (node.type === "node" && node.body) {
      node.body.forEach((childNode: ASTNode, index: number) => {
        const rendered = renderNodeRef.current(
          childNode,
          index,
          0,
          tab.nodeKey,
          node.body
        );
        if (childNode && childNode.type === "onBlock") {
          onBlockNodes.push(rendered);
        } else {
          childNodes.push(rendered);
        }
      });
    }

    if (
      isExpandable &&
      (node.type === "define" || node.type === "forLoop" || node.type === "do" || node.type === "node")
    ) {
      const mainNodes = [...result, ...childNodes];
      const hasChildren = childNodes.length > 0;
      const emptyBodyLabel = node.type === "define" ? "def body" : node.type === "forLoop" ? "for body" : node.type === "node" ? "node body" : "do body";
      const emptyBodyKey = `${tab.nodeKey}-label-${emptyBodyLabel}`;
      // Always render a wrapper, even if empty (so plus button can attach)
      const wrappedMainNodes = (
        <div
          className="comp-rp-ast-main-nodes-wrapper"
          key={`wrapper-${nodeKey}`}
          data-node-key={tab.nodeKey}
          data-empty-body={!hasChildren ? "true" : undefined}
          data-block-type={node.type}
        >
          {mainNodes}
          {!hasChildren && (
            <div
              className="comp-rp-ast-empty-box comp-rp-ast-empty-box--body"
              data-leaf-key={emptyBodyKey}
              onClick={(e) => handleAddNode({ fromKey: emptyBodyKey }, e)}
              onContextMenu={(e) => handleEmptyBoxContextMenu(e, tab.nodeKey)}
            >
              <div className="comp-rp-ast-empty-box__icon">
                <PiTreeStructure />
              </div>
              <div className="comp-rp-ast-empty-box__text">
                Add your first node
              </div>
            </div>
          )}
        </div>
      );
      return [wrappedMainNodes, ...onBlockNodes].filter(Boolean);
    } else {
      const wrappedChildNodes =
        childNodes.length > 0 ? (
          <div
            className="comp-rp-ast-main-nodes-wrapper"
            key={`wrapper-${nodeKey}`}
          >
            {childNodes}
          </div>
        ) : null;
      return [...result, wrappedChildNodes, ...onBlockNodes].filter(Boolean);
    }
  }, [
    activeTab,
    tabs,
    ast,
    eventAST,
    nodeViewStyle,
    selectedNode,
    astForConnections,
    extractedFunctions,
    onNodeSelect,
    handleAddNode,
  ]);

  const nodesToRender = useMemo(() => {
    return getNodesToRender();
  }, [getNodesToRender]);

  // Filter logs and variables based on selection
  const filteredLogs = useMemo(() => {
    if (devToolSelectedNodeKey === "all") return runLogs;
    return runLogs.filter(log => log.nodeKey === devToolSelectedNodeKey);
  }, [runLogs, devToolSelectedNodeKey]);

  // Track variable usages in AST
  const variableUsages = useMemo(() => {
    if (!ast || ast.length === 0) return new Map<string, VariableUsage>();
    return findVariableUsages(ast);
  }, [ast]);

  // Combine parsed variables with runtime values and usage tracking
  const displayedVariables = useMemo(() => {
    // Get parsed variables from script structure
    const parsedVars = (scriptStructure as { variables?: Array<{ name: string; description?: string; initialValue?: unknown }> })?.variables || [];

    // When "all" is selected, show all variables with final values
    if (devToolSelectedNodeKey === "all") {
      return parsedVars.map((v: { name: string; description?: string; initialValue?: any }) => ({
        name: v.name,
        description: v.description,
        initialValue: v.initialValue,
        lastValue: variables[v.name],
        usages: variableUsages.get(v.name) || { set: [], referred: [] },
      }));
    }

    // When a specific node is selected, only show variables that were in scope at that node
    const nodeStep = executionSteps.find(s => s.nodeKey === devToolSelectedNodeKey);
    if (!nodeStep || !nodeStep.variables) {
      // Node hasn't been executed yet - show no variables
      return [];
    }

    // Only show variables that exist in the node's scope
    const scopedVarNames = Object.keys(nodeStep.variables);
    return parsedVars
      .filter((v: { name: string }) => scopedVarNames.includes(v.name))
      .map((v: { name: string; description?: string; initialValue?: any }) => ({
        name: v.name,
        description: v.description,
        initialValue: v.initialValue,
        lastValue: nodeStep.variables[v.name],
        usages: variableUsages.get(v.name) || { set: [], referred: [] },
      }));
  }, [scriptStructure, variables, executionSteps, devToolSelectedNodeKey, variableUsages]);

  const nodeResult = useMemo(() => {
    if (devToolSelectedNodeKey === "all") return null;
    const step = executionSteps.find(s => s.nodeKey === devToolSelectedNodeKey);
    return step ? step.result : null;
  }, [executionSteps, devToolSelectedNodeKey]);

  // Track if user is currently interacting (to skip restoration during panning)
  const isUserInteractingRef = useRef(false);

  // Restore position after tab changes (NOT on initial mount — fitToView handles that)
  useEffect(() => {
    // Skip restore on initial mount — let fitToView center on nodes first
    if (!hasFittedOnLoadRef.current) return;

    const timer = setTimeout(() => {
      if (isUserInteractingRef.current) return;
      const { scale, positionX, positionY } = currentZoomPan;
      if (scale !== 1 || positionX !== 0 || positionY !== 0) {
        transformRef.current?.setTransform(positionX, positionY, scale, 0);
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [activeTab, currentZoomPan.scale, currentZoomPan.positionX, currentZoomPan.positionY]);

  const editorContent = showEditor && editorPlacement !== "off" && onNodeSelectWithTab && (
    <div
      className={`comp-rp-dev-tool__column placement-${editorPlacement}`}
      style={
        hideCanvas
          ? {
              // "Result" mode: dev panel takes the full host. Resize
              // handle is hidden because there's nothing on the other
              // side to resize against.
              flex: 1,
              minWidth: 0,
              width: "100%",
              position: "relative",
            }
          : getPanelStyle(editorPlacement, codeEditorWidth, codeEditorHeight)
      }
    >
      {!hideCanvas && renderResizeHandle(editorPlacement, startCodeEditorResize)}
      <DevToolPanel
        devToolTab={devToolTab}
        setDevToolTab={setDevToolTab}
        devToolSelectedNodeKey={devToolSelectedNodeKey}
        setDevToolSelectedNodeKey={setDevToolSelectedNodeKey}
        selectedNodeKey={selectedNodeKey}
        resultViewMode={resultViewMode}
        setResultViewMode={setResultViewMode}
        filteredLogs={filteredLogs}
        setRunLogs={setRunLogs}
        displayedVariables={displayedVariables}
        executionSteps={executionSteps}
        panToNode={panToNode}
        editorPlacement={editorPlacement}
        onSettingChange={onSettingChange}
        onSwitchToCodeMode={onSwitchToCodeMode}
        formTabContent={devToolFormTab}
      />
    </div>
  );

  // Update mini popup position when any node is selected (internal or external) in mini mode
  useEffect(() => {
    const nodeSelected = internalSelectedNode || selectedNode;
    if (nodeSelected) {
      setIsNodeEditorOpen(true);
      setAddContext(null);
      // Update mini popup position when node is selected in mini mode
      if (placement === "mini" && lastClickPosition.x !== 0 && lastClickPosition.y !== 0) {
        setMiniPopupPosition({ ...lastClickPosition });
      }
    }
  }, [internalSelectedNode, selectedNode, setIsNodeEditorOpen, placement, lastClickPosition]);

  // Update mini popup position when entering add mode in mini placement
  useEffect(() => {
    if (addContext && placement === "mini" && lastClickPosition.x !== 0 && lastClickPosition.y !== 0) {
      setMiniPopupPosition({ ...lastClickPosition });
    }
  }, [addContext, placement, lastClickPosition]);

  // Force restore open state from settings on mount
  useEffect(() => {
    console.log("[RobinPathGraphSection] Mount - settings.isNodeEditorOpen:", settings.isNodeEditorOpen);
    if (settings.isNodeEditorOpen) {
      const timer = setTimeout(() => {
        console.log("[RobinPathGraphSection] Forcing open from settings");
        setIsNodeEditorOpen(true);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [setIsNodeEditorOpen, settings.isNodeEditorOpen]); // Only on mount

  // Common NodeEditor props
  const nodeEditorProps = {
    selectedNode: internalSelectedNode || selectedNode,
    nodeKey: selectedNodeKey,
    selectedNodeKeys: selectedNodeKeys,
    addContext: addContext,
    script: script,
    ast: astForNodeEditor,
    fullAst: ast,
    eventAst: eventAST,
    astPrefix: keysFrom,
    onScriptChange: onScriptChange,
    onNodeSelect: handleNodeEditorSelect,
    onChange: (newScript: string, newAst: ASTNode[]) => {
      if (onChange?.(newScript, newAst) === false) return;
      setTree(newScript, newAst);
    },
    onClose: () => {
      // Don't close the panel, just deselect node and cancel add mode
      setAddContext(null);
      setInternalSelectedNode(null);
      setSelectedNodeKey(null);
      setSelectedNodeKeys([]);
      onNodeSelect?.(null);
    },
    availableNodeEditorPosition,
    formManifest,
    formValues,
    onFormChange,
    listCredentials,
    onCreateCredential,
    // Route the panel's "Delete Node" button through the shared
    // source-splice deletion path. This is the same `initiateDelete`
    // the canvas Delete button and keyboard Delete already use —
    // handles decorator extension, flat block opener pairing
    // (`node`…`endnode`), and `together.blocks` together. The old
    // in-component AST-splice + onAstToCode path left orphan lines
    // when the host's serializer didn't understand decorators.
    onDeleteSelected: (node: ASTNode) => initiateDelete([node]),
  };

  // Docked node editor (left, bottom, right). Only mounts when there's
  // something to show — no panel-wrapper + no empty-state filler. The
  // resize handle is rendered alongside the editor inside the panel.
  const editMode = useAtomValue(editModeAtom);
  // The node-editor popup is allowed only in "node" + "result" modes.
  // "code" replaces the canvas with the editor, and "node-code" (Both)
  // shows a side code editor — in both of those, clicks should drive
  // selection + scroll-to-line in the editor instead of mounting a
  // floating popup that would compete with the editor for attention.
  // `editMode === "result"` removed post-drawer migration. The
  // floating node-editor popup is allowed only when the canvas is
  // the active view (i.e. not code-mode).
  const popupAllowed = editMode === "node" && !locked;
  const hasEditableContent =
    popupAllowed && !!(internalSelectedNode || selectedNode || addContext);
  const isNodeEditorMountedHere =
    isNodeEditorOpen
    && placement !== "floating"
    && placement !== "mini"
    && hasEditableContent;
  const setIsNodeEditorMounted = useSetAtom(isNodeEditorMountedAtom);
  useEffect(() => {
    setIsNodeEditorMounted(isNodeEditorMountedHere);
    return () => setIsNodeEditorMounted(false);
  }, [isNodeEditorMountedHere, setIsNodeEditorMounted]);

  const nodeEditor = isNodeEditorMountedHere
    && (
      <div
        className="panel-rp-node-editor__panel-mount panel-rp-node-editor__panel-mount--left-overlay"
        style={{
          position: "absolute",
          top: 0,
          left: (!floatingNavigator && navigatorMode === "show" ? navigatorWidth : 0) + 1,
          bottom: 0,
          width: nodeEditorWidth,
          flex: "none",
          zIndex: 50,
        }}
        data-rp-node-editor-mount="true"
      >
        {renderResizeHandle(placement, startNodeEditorResize)}
        <NodeEditor {...nodeEditorProps} />
      </div>
    );

  const isAddMode = !!addContext;
  const floatingNodeEditor = isNodeEditorOpen && placement === "floating" && (internalSelectedNode || selectedNode || addContext) && (
    <GraphFloatingEditor
      overlayRef={floatingOverlayRef}
      resolvedRect={resolvedFloatingRect}
      isAddMode={isAddMode}
      onDragStart={handleFloatingDragStart}
      onResizeStart={handleFloatingResizeStart}
      nodeEditorProps={nodeEditorProps}
    />
  );

  // Mini popup node editor - appears at click position
  // Calculate popup dimensions with scale (450px * 0.82 = 369px, 500px * 0.82 = 410px)
  const miniPopupWidth = 450 * 0.82;
  const miniPopupHeight = 500 * 0.82;
  const miniPopupPadding = 10; // Padding from viewport edges

  // Calculate clamped position to keep popup within viewport
  const getMiniPopupPosition = () => {
    if (!miniPopupPosition) return { left: 0, top: 0 };

    const rawLeft = miniPopupPosition.x - portalOffset.x;
    const rawTop = miniPopupPosition.y - portalOffset.y;

    // Clamp to viewport bounds
    const maxLeft = window.innerWidth - portalOffset.x - miniPopupWidth - miniPopupPadding;
    const maxTop = window.innerHeight - portalOffset.y - miniPopupHeight - miniPopupPadding;

    const left = Math.max(miniPopupPadding - portalOffset.x, Math.min(rawLeft, maxLeft));
    const top = Math.max(miniPopupPadding - portalOffset.y, Math.min(rawTop, maxTop));

    return { left, top };
  };

  const miniNodeEditor = isNodeEditorOpen && placement === "mini" && (internalSelectedNode || selectedNode || addContext) && miniPopupPosition && (
    <>
      {/* Backdrop to close popup when clicking outside */}
      <div
        style={{
          position: 'absolute',
          top: -portalOffset.y,
          left: -portalOffset.x,
          width: '100vw',
          height: '100vh',
          zIndex: 4499,
        }}
        onClick={() => {
          setAddContext(null);
          setInternalSelectedNode(null);
          setSelectedNodeKey(null);
          setSelectedNodeKeys([]);
          setMiniPopupPosition(null);
          onNodeSelect?.(null);
        }}
      />
      <div
        className="comp-rp-mini-node-editor-popup"
        style={{
          position: 'absolute',
          ...getMiniPopupPosition(),
          zIndex: 10000,
          pointerEvents: 'auto',
        }}
      >
        <NodeEditor {...nodeEditorProps} />
      </div>
    </>
  );

  return (
    <div className={`comp-rp-nodes-view__column placement-${editorPlacement}${contextMenu.isOpen ? ' comp-rp-context-menu__open' : ''}`}>
      <div className="comp-rp-nodes-view__main-area">
        <div
          className={`comp-rp-ast-content-wrapper comp-rp-nodes__sidebar-layout${!floatingNavigator && !navigatorCollapsed ? ' has-sidebar' : ''}`}
          style={{
            // Width of whichever floating overlay sits over the canvas
            // (node editor popup OR the "Both"-mode side code panel).
            // Breadcrumb reads this so the path shifts right and stays
            // visible instead of getting hidden under the overlay.
            // When both are open we take the max so the breadcrumb
            // clears the wider one.
            ['--rp-editor-overlay-pad' as any]: (() => {
              const editorPad =
                isNodeEditorOpen && isNodeEditorVisible && hasEditableContent
                  ? nodeEditorWidth
                  : 0;
              const codePad = sideCodePanelWidth ?? 0;
              const pad = Math.max(editorPad, codePad);
              return pad > 0 ? `${pad}px` : '0px';
            })(),
          }}
        >
          {/* AST Navigator - Floating / Docked / Collapsed / Hidden */}
          <GraphNavigatorPanel
            floatingNavigator={floatingNavigator}
            navigatorMode={navigatorMode}
            setNavigatorMode={setNavigatorMode}
            setNavigatorCollapsed={setNavigatorCollapsed}
            isNavigatorExpanded={isNavigatorExpanded}
            setIsNavigatorExpanded={setIsNavigatorExpanded}
            navigatorWidth={navigatorWidth}
            startNavigatorResize={startNavigatorResize}
            graphAreaHeight={graphAreaHeight}
            panToNode={panToNode}
            renderResizeHandle={renderResizeHandle}
            getPanelStyle={getPanelStyle}
          />

          {/* Dev Panel (LEFT) — outermost so node editor sits between
              it and the canvas. Skipped when host portals the dev
              panel out of the row. */}
          {!devPanelPortalTarget && editorPlacement === "left" && editorContent}

          {/* Side code editor — rendered between the navigator and
              the canvas (the "node-code" / Both edit-mode layout). */}
          {sideCodePanel}

          {/* Node Editor (LEFT) */}
          {placement === "left" && isNodeEditorVisible && nodeEditor}

          {/* Main Graph Area with TOP/BOTTOM Editors. Hidden in
              "result" edit-mode so the navigator + node editor stay
              mounted but the canvas/zoom/toolbar collapse to 0 width
              and the host's portalled dev panel can take the row. */}
          <div
            className="comp-rp-nodes-view__graph-area-inner"
            style={hideCanvas ? { display: "none" } : undefined}
          >
            {!devPanelPortalTarget && editorPlacement === "top" && editorContent}

            <div className={`comp-rp-ast-transform-container__inner${canvasReplacement ? ' comp-rp-ast-transform-container__inner--code-mode' : ''}`} ref={graphAreaRef}>
              <div
                ref={containerRef}
                tabIndex={0}
                style={{ outline: 'none' }}
                className={`comp-rp-ast-transform-container ${isSpacePressed ? 'space-panning' : ''}`}
                onMouseDown={canvasReplacement || (activeTab === 'main' && ast.length > 0) ? undefined : handleContainerMouseDown}
                onMouseMove={canvasReplacement || (activeTab === 'main' && ast.length > 0) ? undefined : handleContainerMouseMove}
                onMouseUp={canvasReplacement || (activeTab === 'main' && ast.length > 0) ? undefined : handleContainerMouseUp}
                onMouseLeave={canvasReplacement || (activeTab === 'main' && ast.length > 0) ? undefined : () => {
                  handleContainerMouseUp();
                  mouseIsOverRef.current = false;
                }}
                onMouseEnter={canvasReplacement || (activeTab === 'main' && ast.length > 0) ? undefined : () => {
                  mouseIsOverRef.current = true;
                }}
              >
                {error && (ast.length > 0 || canvasReplacement) && (
                  <div className="comp-rp-ast-incomplete-message" role="alert">
                    <span>{error}</span>
                    {locked && ast.length > 0 && !canvasReplacement && <span>The nodes show the script as it was before, and cannot be changed until this is fixed.</span>}
                    {!canvasReplacement && editMode === "node" && onFixInCode && <button type="button" onClick={onFixInCode}>Fix in Code</button>}
                  </div>
                )}
                <Breadcrumb />

                {/* Legacy selection box — only when NOT using React Flow */}
                <GraphSelectionLayer selectionBox={selectionBox} activeTab={activeTab} />

                {/* React Flow Canvas — always mounted; renders its own
                    empty-state with dot bg + Add overlay when AST is empty */}
                {canvasReplacement ?? (
                  <div className={`comp-rp-ast-canvas-lock${locked ? " comp-rp-ast-canvas-lock--on" : ""}`}>
                  <ReactFlowCanvas
                    key={activeTab}
                    ast={activeTab === 'main' ? ast : tabBodyAst}
                    eventAST={activeTab === 'main' ? (eventAST || undefined) : undefined}
                    rootKey={activeTab === 'main' ? 'root' : activeTab}
                    layoutMode={layoutMode}
                    script={script}
                    onScriptChange={onScriptChange}
                    onScriptSave={onChange ? (s) => onChange(s, []) : undefined}
                    onNodeClick={(node, nodeKey, e) => {
                      setSelectedNodeKey(nodeKey);
                      // Hydrate the internal selection + last-click
                      // coords so the mini-popup mode can position
                      // itself; without these the mini popup never
                      // becomes visible because both gates fail.
                      setInternalSelectedNode(node);
                      if (e) {
                        setLastClickPosition({ x: e.clientX, y: e.clientY });
                      }
                      onNodeSelect?.(node, nodeKey);
                    }}
                    onNodeDoubleClick={(node, nodeKey) => {
                      onNodeSelectWithTab?.(node, nodeKey);
                    }}
                    onNodeContextMenu={(e, node, nodeKey) => {
                      if (selectedNodeKeys.length > 1 && selectedNodeKeys.includes(nodeKey)) {
                        const selectedNodes: ASTNode[] = [];
                        for (const key of selectedNodeKeys) {
                          const found = findNodeByKey(key, ast); // a key is a place in the whole script, in every tab
                          if (found) selectedNodes.push(found);
                        }
                        openContextMenu(e, node, nodeKey, selectedNodes, selectedNodeKeys);
                      } else {
                        openContextMenu(e, node, nodeKey);
                      }
                    }}
                    onSelectionChange={(nodeKeys) => {
                      setSelectedNodeKeys(nodeKeys);
                      // Drag-select opens the node editor when more
                      // than one node is selected. We don't auto-close
                      // on selection clear — React Flow fires a
                      // selection-change with [] on stray clicks, which
                      // would otherwise yank the editor away the
                      // instant the user releases the marquee.
                      if (nodeKeys.length > 1) {
                        setIsNodeEditorOpen(true);
                      }
                    }}
                    onRunNode={onRunPartial ? (nodeKey) => onRunPartial([nodeKey]) : undefined}
                    onDeleteNode={(node) => {
                      if (node && node.codePos) {
                        initiateDelete([node]);
                      }
                    }}
                    onAddNode={(context) => {
                      handleAddNode(context ?? {});
                    }}
                    onPaneContextMenu={(_e, position) => {
                      setPaneContextMenu({ position });
                    }}
                    onShowCodeEditor={editMode === "node" ? onFixInCode : undefined}
                  />
                  </div>
                )}

              </div>
              {/* Zoom Controls */}
              <ZoomControls
                transformRef={transformRef}
                onTransformChange={onTransformChange}
                layoutMode={layoutMode}
                onSettingChange={onSettingChange}
                containerRef={containerRef}
                nodesContainerRef={nodesContainerRef}
                useReactFlow={(activeTab === 'main' && ast.length > 0) || (activeTab !== 'main' && tabBodyAst.length > 0)}
              />

              {/* Run All / Stop / partial-run all live on the canvas
                  top-right because they're contextual to the current
                  selection. In code-only edit mode the canvas slot is
                  replaced by the code editor, which renders its own
                  copy of this toolbar (anchored to the editor box,
                  not the canvas) — so we skip rendering it here to
                  avoid two stacked instances. */}
              {!canvasReplacement && (
                <GraphToolbar
                  selectedNodeKeys={selectedNodeKeys}
                  isRunning={isRunning}
                  onRun={onRun}
                  onStop={onStop}
                  onRunPartial={onRunPartial}
                  onClear={onClearFlow}
                />
              )}

            </div>
            {!devPanelPortalTarget && editorPlacement === "bottom" && editorContent}

            {/* Node Editor (BOTTOM) */}
            {placement === "bottom" && isNodeEditorVisible && nodeEditor}


          </div>

          {/* Node Editor (RIGHT - Default) — sits between canvas and
              the rightmost Dev Panel. */}
          {placement === "right" && isNodeEditorVisible && nodeEditor}

          {/* Dev Panel (RIGHT) — outermost on the right side. When the
              host provides a portal target (so the panel can pin to
              the absolute right of the row, even past a code side
              panel), we render via createPortal instead of inline. */}
          {editorPlacement === "right" && !devPanelPortalTarget && editorContent}

          {/* Result Drawer — fullscreen-result migration.
              Feature-flagged via resultDrawerEnabledAtom; renders the
              shell + collapse rail, hosting the same Result / Log /
              Errors tabs `DevToolPanel` already renders so users get
              identical content without losing the canvas. The actual
              tab strip + content live in `DevToolPanel`; the drawer
              just provides the chrome + auto-open behavior.
              See plan/RESULT_DRAWER_PLAN.md. */}
          {onRun && resultDrawerEnabled && (
            <ResultDrawer>
              <DevToolPanel
                devToolTab={devToolTab}
                setDevToolTab={setDevToolTab}
                devToolSelectedNodeKey={devToolSelectedNodeKey}
                setDevToolSelectedNodeKey={setDevToolSelectedNodeKey}
                selectedNodeKey={selectedNodeKey}
                resultViewMode={resultViewMode}
                setResultViewMode={setResultViewMode}
                filteredLogs={filteredLogs}
                setRunLogs={setRunLogs}
                displayedVariables={displayedVariables}
                executionSteps={executionSteps}
                panToNode={panToNode}
                editorPlacement={editorPlacement}
                onSettingChange={onSettingChange}
                onSwitchToCodeMode={onSwitchToCodeMode}
                formTabContent={devToolFormTab}
              />
            </ResultDrawer>
          )}
        </div>
      </div>

      {/* Dev Panel Portal — outside the graph-area-inner so its
          parent's flex layout doesn't constrain placement. */}
      {devPanelPortalTarget && editorContent && createPortal(editorContent, devPanelPortalTarget)}

      {/* Context Menu Portal */}
      {contextMenu.isOpen && createPortal(
        <NodeContextMenu
          position={contextMenu.position}
          hasClipboard={hasClipboard}
          canWrapAsGroup={canWrapAsGroup}
          canUnwrapGroup={canUnwrapGroup}
          isRunnable={!!onRunPartial && !!contextMenu.nodeKey}
          isTabAnchor={(contextMenu.node as any)?._isTabAnchor === true || contextMenu.nodeKey === activeTab}
          isDisabled={contextMenu.node?.decorators?.some((d: any) => d.name === 'when' && d.args?.[0]?.value === false) || false}
          onUndo={doUndo}
          onRedo={doRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          onToggleDisabled={contextMenu.node && onScriptChange ? () => {
            // Source-level toggle. The AST printer doesn't emit `@`-
            // decorators back into the script, so mutating
            // `node.decorators` alone is a silent no-op. Instead we
            // splice an `@when false` line directly into the node's
            // adjacent decorator block (or remove it if already there).
            //
            // Resilient to parser variance: `codePos.startRow` may
            // point at either the decorator line or the statement
            // line. Scan both directions to find the decorator block.
            const node = contextMenu.node! as any;
            const cp = node?.codePos as { startRow?: number; endRow?: number } | undefined;
            if (!cp || typeof cp.startRow !== "number") {
              closeContextMenu();
              return;
            }
            closeContextMenu();
            const lines = script.split("\n");

            // Scan upward over @-decorator and blank lines to find the
            // top of the decorator block.
            let top = cp.startRow;
            for (let i = cp.startRow - 1; i >= 0; i--) {
              const t = (lines[i] ?? "").trim();
              if (/^@\w/.test(t)) { top = i; continue; }
              if (t === "") continue;
              break;
            }
            // Scan downward from cp.startRow over @-decorator lines so
            // we cover the case where startRow points at a decorator
            // and the statement is one or two lines below.
            let bottom = cp.startRow;
            for (let i = cp.startRow; i < lines.length; i++) {
              const t = (lines[i] ?? "").trim();
              if (/^@\w/.test(t)) { bottom = i + 1; continue; }
              break;
            }

            // Look for `@when false` in the full decorator window.
            let whenFalseRow = -1;
            for (let i = top; i < bottom; i++) {
              if (/^\s*@when\s+false\s*$/.test(lines[i] ?? "")) {
                whenFalseRow = i;
                break;
              }
            }
            if (whenFalseRow >= 0) {
              const next = [...lines.slice(0, whenFalseRow), ...lines.slice(whenFalseRow + 1)].join("\n");
              onScriptChange(next);
            } else {
              // Insert above the decorator block. Indent matches the
              // statement line (use the line at `bottom`, the first
              // non-decorator line, as the indent template).
              const indentTemplate = lines[bottom] ?? lines[cp.startRow] ?? "";
              const indent = (indentTemplate.match(/^(\s*)/) || [, ""])[1] ?? "";
              const next = [...lines.slice(0, top), indent + "@when false", ...lines.slice(top)].join("\n");
              onScriptChange(next);
            }
          } : undefined}
          onDuplicate={duplicateNode}
          onCopy={copyNode}
          onCut={handleCut}
          onPasteBefore={pasteBefore}
          onPasteAfter={pasteAfter}
          onReplace={replaceNode}
          onDelete={handleDeleteClick}
          hasPosOverride={
            !!(contextMenu.node as any)?.decorators?.some(
              (d: any) => d?.name === "pos" || d?.name === "position"
            )
          }
          onResetPosition={
            contextMenu.node && onScriptChange
              ? () => {
                  // Source-level: drop any `@pos` decorator line in the
                  // node's adjacent decorator block. Same dual-direction
                  // scan as `onToggleDisabled` since codePos.startRow can
                  // point at either the decorator or the statement.
                  const node = contextMenu.node! as any;
                  const cp = node?.codePos as { startRow?: number; endRow?: number } | undefined;
                  if (!cp || typeof cp.startRow !== "number") {
                    closeContextMenu();
                    return;
                  }
                  closeContextMenu();
                  const lines = script.split("\n");
                  let top = cp.startRow;
                  for (let i = cp.startRow - 1; i >= 0; i--) {
                    const t = (lines[i] ?? "").trim();
                    if (/^@\w/.test(t)) { top = i; continue; }
                    if (t === "") continue;
                    break;
                  }
                  let bottom = cp.startRow;
                  for (let i = cp.startRow; i < lines.length; i++) {
                    const t = (lines[i] ?? "").trim();
                    if (/^@\w/.test(t)) { bottom = i + 1; continue; }
                    break;
                  }
                  const keep: string[] = [];
                  let touched = false;
                  for (let i = 0; i < lines.length; i++) {
                    if (i >= top && i < bottom && /^\s*@(pos|position)\b/.test(lines[i] ?? "")) {
                      touched = true;
                      continue;
                    }
                    keep.push(lines[i]);
                  }
                  if (touched) onScriptChange(keep.join("\n"));
                }
              : undefined
          }
          onWrapAsGroup={wrapAsGroup}
          onUnwrapGroup={unwrapGroup}
          onRunBlock={onRunPartial && contextMenu.nodeKey ? () => {
            closeContextMenu();
            onRunPartial([contextMenu.nodeKey!]);
          } : undefined}
          onRunFromHere={onRunPartial && contextMenu.nodeKey ? () => {
            closeContextMenu();
            // Collect this node and all after it
            if (!ast) return;
            const keys: string[] = [];
            let found = false;
            for (const n of ast) {
              if ((n as any).nodeKey === contextMenu.nodeKey) found = true;
              if (found && (n as any).nodeKey) keys.push((n as any).nodeKey);
            }
            if (keys.length > 0) onRunPartial(keys);
          } : undefined}
          onRunUpToHere={onRunPartial && contextMenu.nodeKey ? () => {
            closeContextMenu();
            if (!ast) return;
            const keys: string[] = [];
            for (const n of ast) {
              if ((n as any).nodeKey) keys.push((n as any).nodeKey);
              if ((n as any).nodeKey === contextMenu.nodeKey) break;
            }
            if (keys.length > 0) onRunPartial(keys);
          } : undefined}
          onClose={closeContextMenu}
          recentNodes={recentNodesForContextMenu}
          onAddBefore={handleAddNodeBefore}
          onAddAfter={handleAddNodeAfter}
          onOpenAddMode={handleOpenAddMode}
          layoutMode={layoutMode}
          onEditChildren={
            contextMenu.node &&
            contextMenu.nodeKey &&
            ["define", "forLoop", "forBlock", "onBlock", "do", "doBlock", "node"].includes(
              (contextMenu.node as any).type
            )
              ? () => {
                  closeContextMenu();
                  onNodeSelectWithTab?.(contextMenu.node!, contextMenu.nodeKey!);
                }
              : undefined
          }
        />,
        portalContainer
      )}

      {/* Plus Button Context Menu Portal */}
      {plusButtonContextMenu?.isOpen && createPortal(
        <PlusButtonContextMenu
          position={plusButtonContextMenu.position}
          recentNodes={recentNodesForContextMenu}
          clipboard={clipboard}
          onOpenAddMode={handlePlusButtonOpenAddMode}
          onAddNode={handlePlusButtonAddNode}
          onPaste={handlePlusButtonPaste}
          onClose={closePlusButtonContextMenu}
        />,
        portalContainer
      )}

      {/* Pane (canvas) Context Menu — auto-arrange / recenter / orientation */}
      {paneContextMenu && createPortal(
        <PaneContextMenu
          position={paneContextMenu.position}
          layoutMode={layoutMode}
          onAutoArrange={() => {
            // Defer the actual work to the confirm dialog. The menu
            // closes itself; the dialog is what runs the strip.
            setAutoArrangeConfirmOpen(true);
          }}
          onRecenter={() => {
            // Bump the force-layout counter so `useLayoutNodes` reruns
            // elk + fitView. Calling rfInstance.fitView directly was a
            // no-op when the outer transformRef wrapper held the visible
            // viewport, since RF's own fitView only adjusts its inner
            // viewport. Routing through useLayoutNodes guarantees both
            // an elk pass and the matching fitView fire together.
            setForceLayoutCounter((n) => n + 1);
          }}
          onSetLayoutMode={(mode) => {
            onSettingChange({ layoutMode: mode });
          }}
          canPasteAtEnd={!!clipboard}
          onPasteAtEnd={pasteAtEnd}
          onUndo={doUndo}
          onRedo={doRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          onClose={() => setPaneContextMenu(null)}
        />,
        portalContainer
      )}

      {/* Auto-arrange confirmation. Strips every `@pos` from the AST,
          which is destructive enough to warrant an opt-in. */}
      {autoArrangeConfirmOpen && (
        <ConfirmationModal
          isOpen={autoArrangeConfirmOpen}
          title="Auto Arrange"
          message="This will reset every custom node position in the script. Continue?"
          confirmLabel="Reset Positions"
          onCancel={() => setAutoArrangeConfirmOpen(false)}
          onConfirm={() => {
            setAutoArrangeConfirmOpen(false);
            void mutateAstAndSerialize((rootAst) => {
              const stripPos = (nodes: any[]): boolean => {
                let mutated = false;
                for (const n of nodes) {
                  if (Array.isArray(n?.decorators)) {
                    const filtered = n.decorators.filter(
                      (d: any) => d?.name !== "pos" && d?.name !== "position"
                    );
                    if (filtered.length !== n.decorators.length) {
                      n.decorators = filtered;
                      mutated = true;
                    }
                  }
                  if (Array.isArray(n?.body) && stripPos(n.body)) mutated = true;
                  if (Array.isArray(n?.thenBranch) && stripPos(n.thenBranch)) mutated = true;
                  if (Array.isArray(n?.elseBranch) && stripPos(n.elseBranch)) mutated = true;
                  if (Array.isArray(n?.elseifBranches)) {
                    for (const b of n.elseifBranches) {
                      if (Array.isArray(b?.body) && stripPos(b.body)) mutated = true;
                    }
                  }
                  if (Array.isArray(n?.blocks)) {
                    for (const b of n.blocks) {
                      if (Array.isArray(b?.body) && stripPos(b.body)) mutated = true;
                    }
                  }
                }
                return mutated;
              };
              return stripPos(rootAst);
            }).then(() => {
              // Stripping `@pos` only updates the AST/script; positions
              // already on the canvas are owned by RF state and stay
              // wherever the user dragged them. Force a fresh elk pass
              // + fitView so the canvas reflects the cleaned-up AST.
              setForceLayoutCounter((n) => n + 1);
            });
          }}
        />
      )}

      {/* Empty Box Context Menu (Paste only) */}
      {emptyBoxContextMenu?.isOpen && createPortal(
        <EmptyBoxContextMenu
          position={emptyBoxContextMenu.position}
          portalOffset={portalOffset}
          hasClipboard={!!clipboard}
          onPaste={handlePasteToEmpty}
          onUndo={() => { doUndo(); closeEmptyBoxContextMenu(); }}
          onRedo={() => { doRedo(); closeEmptyBoxContextMenu(); }}
          canUndo={canUndo}
          canRedo={canRedo}
          onClose={closeEmptyBoxContextMenu}
        />,
        portalContainer
      )}

      {/* Floating Node Editor Portal */}
      {floatingNodeEditor && createPortal(floatingNodeEditor, portalContainer)}

      {/* Mini Node Editor Portal */}
      {miniNodeEditor && createPortal(miniNodeEditor, portalContainer)}
    </div>
  );
}
