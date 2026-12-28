import React from 'react';
import { createPortal } from 'react-dom';
import { Provider, createStore } from 'jotai';
import type { RobinPathNodesProps } from './types';
import { TabBar } from './components/TabBar';
import { RobinPathEditorSection } from './components/RobinPathEditorSection';
import { RobinPathGraphSection } from './components/RobinPathGraphSection';
import { GraphToolbar } from './components/GraphToolbar';
import { FormBuilder } from './components/FormBuilder';
import { RunProgressBar } from './components/RunProgressBar';
import { ToastViewport } from './components/ToastViewport';
import { useToast } from './services/toast';
import { DevToolPanel } from './components/DevToolPanel';
import { useASTGeneration } from './hooks/useASTGeneration';
import { useRobinPathRun } from './hooks/useRobinPathRun';
import { useTabManager } from './hooks/useTabManager';
import { useNodeSelection } from './hooks/useNodeSelection';
import { useNodeDrag } from './hooks/useNodeDrag';
import { CommandPalette } from './components/CommandPalette';
import { KeyboardShortcutsOverlay } from './components/KeyboardShortcutsOverlay';
import { PortalProvider } from './contexts/PortalContext';
import { RobinPathOpsProvider } from './contexts/RobinPathOpsContext';
import { buildModuleLookup } from './utils/codeExtraction';
import {
  isEditorFocusedAtom,
  isSpacePanningAtom,
  monacoThemeAtom,
  layoutModeAtom,
  hoveredConnectionAtom,
  editorPlacementAtom,
  showEditorPanelAtom,
  settingsAtom,
  tabsAtom,
  activeTabAtom,
  editModeAtom,
  onNodeDragStartAtom,
  onNodeDragOverAtom,
  onNodeDropAtom,
  onNodeDragEndAtom,
  dropTargetAtom,
  appErrorsAtom,
  astAtom,
  astScriptAtom,
  nodesLockedAtom,
  isNodeEditorMountedAtom,
  parserAtom,
  printerAtom,
  scriptAtom,
  selectedNodeKeyAtom,
  internalSelectedNodeAtom,
  codeLayoutPreferenceAtom,
} from './atoms';
import {
  devToolTabAtom,
  devToolFormTabAvailableAtom,
  runLogsAtom,
  runViewActiveAtom,
  variablesAtom,
  devToolSelectedNodeKeyAtom,
  executionStepsAtom,
  scriptStructureAtom,
  resultViewModeAtom,
  formVariablesAtom,
  type FormVariableEntry,
} from './atoms/execution';
import { usePanelResize } from './hooks/usePanelResize';
import { RUN_AVAILABLE } from '../../shims/run-available';
import { themePresets, currentThemeIdAtom } from './atoms/theme';
import { injectTheme } from './utils/themeUtils';
import { useAtomValue, useAtom, useSetAtom, useStore } from 'jotai';
import { findNodeInAST } from './utils/astUtils';
import './RobinPathNodes.css';
import { getNodeLabel, tabLabel, formatValue, getNodeDetails, formatExpr, getNodeIcon, getNodeTypeLabel } from './utils/nodeUtils';


function RobinPathNodesInner({
  script: externalScript = '',
  project,
  onChange,
  onNodeSelect,
  selectedNode: externalSelectedNode,
  onScriptChange,
  showEditor: externalShowEditor, // renaming to avoid confusion with atom
  isLoading,
  showViewWhenRun = false,
  floatingNavigator = false,
  showDevToolByDefault = false,
  availableNodeEditorPosition = [],
  theme,
  monacoTheme,
  customComponents,
  hideHeaderRight,
  viewModeExtraOption,
  formBuilder,
  formManifest,
  formValues,
  onFormChange,
  onCreateCredential,
  onFooterInfo,
  navigatorCollapsed: navigatorCollapsedProp,
  onNavigatorCollapsedChange,
  navigatorMode: navigatorModeProp,
  onNavigatorModeChange,
  floatingEditorRect: floatingEditorRectProp,
  onFloatingEditorRectChange,
  showCodeToggle,
  codeMode,
  onCodeModeChange,
  aiPanel,
  onTabsChange,
  activeTab: activeTabProp,
  controls,
  canvasViews,
  onFixInCode,
  triggerRun: triggerRunProp,
  hideFooter,
  footerPortalTarget,
  onRemoteExecution,
  resolveErrorAction,
  onStopExecution,
  onSubscribeBlockEvents,
  installedModules,
  categoryRegistry,
  labels,
  canUseMethod,
  searchableFunctionFields,
  renderModuleIcon,
  showDebugTab,
  onParseAST,
  onFormatScript,
  onAstToCode,
  listCredentials,
  credentialHints: hostCredentialHints,
  credentialHintsLoading: hostCredentialHintsLoading,
  templatesProvider,
  onInsertCode,
}: RobinPathNodesProps) {
  const toast = useToast();

  // Sync monacoTheme prop to atom
  const setMonacoTheme = useSetAtom(monacoThemeAtom);
  React.useEffect(() => {
    setMonacoTheme(monacoTheme ?? null);
  }, [monacoTheme, setMonacoTheme]);

  // Build module lookup from installedModules
  const moduleLookup = React.useMemo(
    () => buildModuleLookup(installedModules ?? []),
    [installedModules]
  );

  // Noop fallback for onParseAST
  const parseAST = React.useCallback(
    async (code: string) => {
      if (onParseAST) return onParseAST(code);
      console.warn('[RobinPathNodes] onParseAST not provided');
      return [];
    },
    [onParseAST]
  );

  // Inject the host-provided parser + printer into the script-as-source
  // atoms so the new derived `astAtom` (from `./atoms/script.ts`) can use
  // them during derivation. The atoms hold mutable ref wrappers — we
  // update `.current` rather than swapping the wrapper object, so
  // derivations that subscribe to the wrapper reference don't churn on
  // every host render. See plan/STATE_DESIGN.md "parser injection".
  //
  // Day 3 only installs the bindings; no consumer reads from the new
  // derived `astAtom` yet (the existing writable astAtom in ./atoms/ast.ts
  // still drives every UI surface). Day 4 migrates the consumers.
  const setParserAtom = useSetAtom(parserAtom);
  const setPrinterAtom = useSetAtom(printerAtom);
  React.useEffect(() => {
    setParserAtom({ current: parseAST });
  }, [parseAST, setParserAtom]);
  React.useEffect(() => {
    setPrinterAtom({ current: onAstToCode ?? null });
  }, [onAstToCode, setPrinterAtom]);

  // Credential hints — two sourcing modes, in priority order:
  //
  //  1. HOST-MANAGED (preferred): the host passes a preloaded array via
  //     `credentialHints` + `credentialHintsLoading`. Typically backed
  //     by SWR/TanStack Query so mutations anywhere else in the host
  //     propagate automatically to the node-editor dropdown.
  //  2. SELF-FETCH (legacy fallback): the host only passes the
  //     `listCredentials` transport. We fetch once, then silently
  //     revalidate on tab focus. Works standalone but doesn't share a
  //     cache with other host components.
  //
  // Hosts should migrate to mode (1) — it's how enterprise UIs avoid
  // the whole class of "dropdown got out of sync" bugs.
  const [selfCredentialHints, setSelfCredentialHints] = React.useState<Array<{ slug: string; type: string; label: string }>>([]);
  const [selfCredentialHintsLoading, setSelfCredentialHintsLoading] = React.useState<boolean>(!!listCredentials && !hostCredentialHints);
  React.useEffect(() => {
    // Host manages the cache — skip self-fetch entirely.
    if (hostCredentialHints !== undefined) {
      setSelfCredentialHintsLoading(false);
      return;
    }
    if (!listCredentials) {
      setSelfCredentialHintsLoading(false);
      return;
    }
    let cancelled = false;
    setSelfCredentialHintsLoading(true);
    listCredentials()
      .then((list) => { if (!cancelled) setSelfCredentialHints(list || []); })
      .catch(() => { /* transport failed — hints stay empty */ })
      .finally(() => { if (!cancelled) setSelfCredentialHintsLoading(false); });

    const revalidate = () => {
      if (document.visibilityState !== 'visible') return;
      listCredentials()
        .then((list) => { if (!cancelled) setSelfCredentialHints(list || []); })
        .catch(() => { /* soft-fail */ });
    };
    window.addEventListener('focus', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', revalidate);
      document.removeEventListener('visibilitychange', revalidate);
    };
  }, [listCredentials, hostCredentialHints]);

  const credentialHints = hostCredentialHints ?? selfCredentialHints;
  const credentialHintsLoading = hostCredentialHints !== undefined
    ? (hostCredentialHintsLoading ?? false)
    : selfCredentialHintsLoading;

  // The orientation is not kept, so views are kept only of the one the editor opens with.
  const layoutMode = useAtomValue(layoutModeAtom);
  const [firstLayoutMode] = React.useState(layoutMode);
  const keptViews = layoutMode === firstLayoutMode ? canvasViews : undefined;

  // RobinPathOps context value. Includes the Add Node picker
  // customization props so nested components / hooks can consume them
  // without prop drilling.
  const opsValue = React.useMemo(
    () => ({
      onParseAST: parseAST,
      onFormatScript,
      onAstToCode,
      moduleLookup,
      categoryRegistry,
      labels,
      canUseMethod,
      searchableFunctionFields,
      renderModuleIcon,
      showDebugTab,
      listCredentials,
      credentialHints,
      credentialHintsLoading,
      templatesProvider,
      onInsertCode,
      canvasViews: keptViews,
    }),
    [parseAST, onFormatScript, onAstToCode, moduleLookup, categoryRegistry, labels, canUseMethod, searchableFunctionFields, renderModuleIcon, showDebugTab, listCredentials, credentialHints, credentialHintsLoading, templatesProvider, onInsertCode, keptViews]
  );

  // Script state — Day-4 migration. Previously a `useState` mirror
  // (`internalScript`) that synced from the `externalScript` prop via a
  // useEffect. The audit (plan/AUDIT.md §1.2 holder #14, defect D
  // "mirror state") flagged this as a drift surface: prop-reference
  // changes triggered the sync effect, which could clobber in-progress
  // commits. Replaced by `scriptAtom` — the canonical source declared
  // in atoms/script.ts. Mount and prop changes flow IN; mutations flow
  // OUT via setScript + onChange / onScriptChange.
  const [script, setScript] = useAtom(scriptAtom);
  React.useEffect(() => {
    if (externalScript !== script) setScript(externalScript);
    // We intentionally exclude `script` from deps: the effect must fire
    // when the host passes a new externalScript (e.g. user switched
    // automation), but NOT on every internal setScript write. Without
    // this, every setScript would re-fire the effect and reset to the
    // (now-stale) externalScript prop — restoring the very drift this
    // change exists to eliminate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalScript, setScript]);

  const handleChange = React.useCallback((newScript: string, newAst: import('./types').ASTNode[]) => {
    setScript(newScript);
    onChange?.(newScript, newAst);
  }, [setScript, onChange]);

  const handleScriptChange = React.useCallback((newScript: string) => {
    setScript(newScript);
    onScriptChange?.(newScript);
  }, [setScript, onScriptChange]);

  // What the nodes write goes through here. They find a step in the script by
  // line, so their tree must be of the script as it is now, and so must the
  // text they changed (`script`, which the callers have from this same render).
  const nodesStore = useStore();
  const toastRef = React.useRef(toast);
  toastRef.current = toast;
  const nodesMayWrite = React.useCallback((newScript: string): boolean => {
    const now = nodesStore.get(scriptAtom);
    if (newScript === now || (script === now && nodesStore.get(astScriptAtom) === now)) return true;
    toastRef.current.warning("Nothing was changed", {
      id: "nodes-may-not-write",
      detail: nodesStore.get(nodesLockedAtom) ? "Fix the script in Code first." : "The script had just changed. Try again.",
    });
    return false;
  }, [nodesStore, script]);
  const handleNodesChange = React.useCallback((newScript: string, newAst: import('./types').ASTNode[]): boolean => {
    if (!nodesMayWrite(newScript)) return false;
    handleChange(newScript, newAst);
    return true;
  }, [nodesMayWrite, handleChange]);
  const handleNodesScriptChange = React.useCallback((newScript: string) => {
    if (nodesMayWrite(newScript)) handleScriptChange(newScript);
  }, [nodesMayWrite, handleScriptChange]);

  // Drag-to-reorder hook
  const { dragState: _dragState, dropTarget: _dropTarget, onDragStart: handleDragStart, onDragOver: handleDragOver, onDrop: handleDrop, onDragEnd: handleDragEnd } = useNodeDrag({ script, onScriptChange: handleNodesScriptChange });
  const setDragStartAtom = useSetAtom(onNodeDragStartAtom);
  const setDragOverAtom = useSetAtom(onNodeDragOverAtom);
  const setDropAtom = useSetAtom(onNodeDropAtom);
  const setDragEndAtom = useSetAtom(onNodeDragEndAtom);
  const setDropTargetAtom = useSetAtom(dropTargetAtom);
  React.useEffect(() => {
    setDragStartAtom(() => handleDragStart);
    setDragOverAtom(() => handleDragOver);
    setDropAtom(() => handleDrop);
    setDragEndAtom(() => handleDragEnd);
    return () => {
      setDragStartAtom(null);
      setDragOverAtom(null);
      setDropAtom(null);
      setDragEndAtom(null);
    };
  }, [handleDragStart, handleDragOver, handleDrop, handleDragEnd, setDragStartAtom, setDragOverAtom, setDropAtom, setDragEndAtom]);
  React.useEffect(() => { setDropTargetAtom(_dropTarget); }, [_dropTarget, setDropTargetAtom]);

  const { handleRun, handleStop, isRunning, hasRunOnce, runError, processBlockEvent, resetFlow } = useRobinPathRun(script, {
    installedModules,
    onRemoteExecution,
    onStopExecution,
    onSubscribeBlockEvents,
  });

  // Partial execution — run specific blocks by nodeKey. Routes through
  // the same `handleRun({ decorateNodeKeys })` path Run All uses, so
  // `isRunning` flips to true while the request is in flight (the
  // toolbar then swaps Run-All / Run-Selected for Stop) and the run
  // hook owns the start / complete / error decoration emission.
  const runPartial = React.useCallback(async (nodeKeys: string[]) => {
    if (!onRemoteExecution || !script) return;
    resetFlow();
    await handleRun({ decorateNodeKeys: nodeKeys });
  }, [script, onRemoteExecution, resetFlow, handleRun]);
  const handleRunPartial = RUN_AVAILABLE ? runPartial : undefined;

  // Clear post-run canvas decorations (per-node status pills + edge
  // route colours). Wipes the flow-state map; the actual run logs /
  // result / variables stay in the dev panel until the next run.
  const handleClearFlow = React.useCallback(() => {
    resetFlow();
  }, [resetFlow]);

  // External trigger run
  const triggerRunRef = React.useRef(0);
  React.useEffect(() => {
    if (triggerRunProp && triggerRunProp > 0 && triggerRunProp !== triggerRunRef.current) {
      triggerRunRef.current = triggerRunProp;
      handleRun();
    }
  }, [triggerRunProp, handleRun]);

  // Mirror form-tab availability into a Jotai atom so DevToolPanel
  // (own tabs in edit mode) and TabBar (result-mode strip) can both
  // decide whether to surface the Form tab without each component
  // accepting the slot directly.
  const setDevToolFormTabAvailable = useSetAtom(devToolFormTabAvailableAtom);
  const hasDevToolFormTab = !!customComponents?.devToolFormTab;
  React.useEffect(() => {
    setDevToolFormTabAvailable(hasDevToolFormTab);
    return () => setDevToolFormTabAvailable(false);
  }, [hasDevToolFormTab, setDevToolFormTabAvailable]);

  // Project the host's `formManifest` + `formValues` into a Jotai atom
  // so the navigator's Values tab can surface form-builder variables as
  // draggable pills. Reset to empty when no manifest is provided so the
  // tab falls back to the runtime-only state. Reactive: re-runs as the
  // user edits the form preview, so the dragged value stays live.
  const setFormVariables = useSetAtom(formVariablesAtom);
  React.useEffect(() => {
    if (!formManifest || formManifest.inputs.length === 0) {
      setFormVariables([]);
      return;
    }
    const next: FormVariableEntry[] = formManifest.inputs.map((input) => ({
      name: input.name,
      label: input.label,
      kind: input.kind,
      value: formValues?.[input.name],
    }));
    setFormVariables(next);
  }, [formManifest, formValues, setFormVariables]);

  // Push run-end notifications through the centralized toast service,
  // and mirror runtime failures into `appErrorsAtom` so the dev
  // panel's Errors tab carries a persistent record after the toast
  // auto-dismisses.
  const setAppErrors = useSetAtom(appErrorsAtom);
  const lastRunErrorRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (isRunning) return;
    if (!hasRunOnce) return;
    if (runError) {
      if (runError !== lastRunErrorRef.current) {
        toast.error("Run failed", { detail: runError, id: "rp-run-error" });
        // Ask the host to map this message to a one-click remediation,
        // e.g. "No AI provider configured" → link to the WP settings
        // page. Undefined ⇒ no link, plain error row.
        const action = resolveErrorAction?.(runError);
        setAppErrors((prev) => {
          const filtered = prev.filter((e) => e.id !== "rp-run-error");
          return [
            ...filtered,
            { id: "rp-run-error", type: "runtime", message: runError, action },
          ];
        });
        lastRunErrorRef.current = runError;
      }
    } else {
      lastRunErrorRef.current = null;
      toast.success("Run completed", { id: "rp-run-success" });
      setAppErrors((prev) => prev.filter((e) => e.id !== "rp-run-error"));
    }
  }, [hasRunOnce, isRunning, runError, toast, setAppErrors, resolveErrorAction]);

  // Flip the tab bar's Run view-toggle on, so the user sees that
  // "Run" is the active view while output streams in. The toggle is a
  // pure visual flag — the actual run is `handleRun()` below. The
  // run-progress bar (rendered below the tab bar) reads `isRunning`
  // directly from the run hook, so no animation key is needed here.
  //
  // Run All ALSO drives per-card decoration: every top-level node
  // gets a synthesized start → complete (or error) block-event so the
  // canvas paints `rf-node-exec rf-node-exec--running` / `--done` /
  // `--error` markers exactly the way per-block partial runs already
  // do. Top-level nodeKeys follow the React Flow scheme (`root-0`,
  // `root-1`, …); host-side block events from the engine layer on top
  // and override the synthetic ones via `processBlockEvent`.
  const setRunViewActive = useSetAtom(runViewActiveAtom);
  const astSnapshot = useAtomValue(astAtom);
  const runAll = React.useCallback(() => {
    setRunViewActive(true);
    const decorateNodeKeys = (astSnapshot || []).map((_, i) => `root-${i}`);
    handleRun({ decorateNodeKeys });
  }, [handleRun, setRunViewActive, astSnapshot]);
  const wrappedHandleRun = RUN_AVAILABLE ? runAll : undefined;

  // Use custom hooks
  useASTGeneration(script, handleChange, parseAST);
  
  const { tabs, activeTab, setActiveTab, closeTab } = useTabManager();

  // Emit tab-list changes so hosts can persist + restore the strip.
  // Mirrors the `onSettingsChange` hook pattern. Ref-based to avoid
  // stale closure issues when host re-creates the callback.
  const onTabsChangeRef = React.useRef(onTabsChange);
  React.useEffect(() => { onTabsChangeRef.current = onTabsChange; }, [onTabsChange]);
  React.useEffect(() => { onTabsChangeRef.current?.(tabs); }, [tabs]);

  // The host shows the tabs and says which one is open (`activeTab`).
  const tabAst = useAtomValue(astAtom);
  const store = nodesStore;
  // The part the host asked for last, once it was open. After that the editor may
  // move its tab with the step; the host's old place is not a new request then.
  const openedFor = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (activeTabProp === undefined || activeTabProp === openedFor.current) return;
    if (activeTabProp === store.get(activeTabAtom)) {
      openedFor.current = activeTabProp;
      return;
    }
    if (activeTabProp !== "main" && !store.get(tabsAtom).some((tab) => tab.id === activeTabProp)) {
      if (tabAst.length === 0) return; // not read yet
      const node = findNodeInAST(activeTabProp, tabAst);
      if (!node) return;
      store.set(tabsAtom, (all) => [...all, { id: activeTabProp, nodeKey: activeTabProp, label: tabLabel(node), node }]);
    }
    openedFor.current = activeTabProp;
    setActiveTab(activeTabProp);
    // A step chosen in the tab that is left is not in this one.
    store.set(selectedNodeKeyAtom, null);
    store.set(internalSelectedNodeAtom, null);
  }, [activeTabProp, tabAst, store, setActiveTab]);
  const showCode = React.useCallback(() => {
    if (store.get(editModeAtom) === "node") store.set(editModeAtom, store.get(codeLayoutPreferenceAtom));
  }, [store]);
  React.useImperativeHandle(controls, () => ({ closeTab: (id: string) => closeTab(id, id), showCode }), [closeTab, showCode]);
  
  const {
    effectiveSelectedNode,
    handleNodeSelectWithTab,
    setInternalSelectedNode
  } = useNodeSelection(externalSelectedNode, onNodeSelect);
  
  // UI state from atoms
  const isEditorFocused = useAtomValue(isEditorFocusedAtom);
  const hoveredConnection = useAtomValue(hoveredConnectionAtom);
  const editorPlacement = useAtomValue(editorPlacementAtom);
  const showEditorPanel = useAtomValue(showEditorPanelAtom);
  const editMode = useAtomValue(editModeAtom);
  const settings = useAtomValue(settingsAtom);
  // Layout derived from edit mode:
  //   - "node":       graph only,                  no code panel
  //   - "node-code":  graph + code as side panel,  both visible
  //   - "code":       code editor INSIDE the graph slot (so navigator
  //                    stays in place); no separate side panel.
  //   - "result":     dev tool panel only (graph + code hidden).
  // The dev tool panel is portalled into a slot at the absolute end
  // of the canvas row so it's always the right-most column, sitting
  // past the code side panel in "node-code" mode. In "result" mode it
  // expands to fill the row.
  const showSideCodePanel = editMode === "node-code";
  const showCanvas = editMode !== "result";

  // In "result" mode the graph wrapper collapses to just the
  // navigator (+ node editor overlay if a node is open). Compute the
  // exact width so the dev panel host starts to the right of those —
  // otherwise the absolutely-positioned node editor overlay extends
  // past the wrapper and visually overlaps the dev panel.
  const isNodeEditorMounted = useAtomValue(isNodeEditorMountedAtom);
  const navigatorVisibleWidth =
    (navigatorModeProp ?? settings.navigatorMode) === "show"
      ? settings.navigatorWidth
      : 0;
  const resultWrapperWidth =
    navigatorVisibleWidth +
    (isNodeEditorMounted ? settings.nodeEditorWidth + 1 : 0);
  const [devPanelHost, setDevPanelHost] = React.useState<HTMLDivElement | null>(null);

  // Edit-mode is now the single source of truth for whether the dev
  // tool panel is visible — the standalone toggle was removed and
  // "result" mode is the only state that surfaces the panel. We mirror
  // the choice into `editorPlacement` so existing GraphSection logic
  // (which still keys off that atom) keeps working without a parallel
  // branch.
  const setEditorPlacement = useSetAtom(editorPlacementAtom);
  React.useEffect(() => {
    // `editMode === "result"` is gone post-drawer migration. The dev
    // panel never docks via this effect any more — the Result Drawer
    // is mounted independently. Keep the effect so host integrations
    // that still expect `editorPlacement` to be "off" outside of code
    // mode get the same value.
    setEditorPlacement("off");
  }, [editMode, setEditorPlacement]);

  // Dev tool panel width, read directly from settings so the host's
  // outer box has an explicit pixel width. Letting the host sit on
  // `flex: 0 0 auto` and trying to size from its child via the portal
  // produced a stale layout box on reopen — the canvas would still
  // believe the host was 0px wide and the code editor inside the graph
  // slot pushed past the canvas-row's right edge instead of shrinking.
  // Explicit width = no intrinsic-sizing dance.
  const devPanelWidth = useAtomValue(settingsAtom).codeEditorWidth ?? 400;
  const devPanelOpen = editorPlacement !== "off";

  // Code side-panel width. Initialized from persisted settings; user
  // can drag the left edge to resize and the new width is written
  // back so it sticks across mounts.
  //
  // Min 280 keeps the editor's gutter from looking cramped. Max is
  // dynamic — it's whatever leaves the canvas at least
  // CANVAS_MIN_WIDTH px wide, so dragging the editor toward the canvas
  // can never push the canvas below its own min width.
  const CANVAS_MIN_WIDTH = 360;
  const canvasRowRef = React.useRef<HTMLDivElement | null>(null);
  const setSettings = useSetAtom(settingsAtom);
  const persistedCodeWidth = useAtomValue(settingsAtom).sideCodePanelWidth ?? 480;
  const codePanelMaxWidth = React.useCallback(() => {
    const row = canvasRowRef.current;
    const rowW = row?.getBoundingClientRect().width ?? window.innerWidth;
    return Math.max(280, rowW - CANVAS_MIN_WIDTH);
  }, []);
  const {
    width: codeSidePanelWidthRaw,
    startResize: startCodePanelResize,
  } = usePanelResize('left', persistedCodeWidth, 300, 280, codePanelMaxWidth);
  // Clamp the rendered width to the dynamic max as well, so a stored
  // value persisted from a wider window doesn't render past the limit
  // when the user reopens with a smaller window.
  const codeSidePanelWidth = Math.min(codeSidePanelWidthRaw, codePanelMaxWidth());
  React.useEffect(() => {
    setSettings((s) => (s.sideCodePanelWidth === codeSidePanelWidth ? s : { ...s, sideCodePanelWidth: codeSidePanelWidth }));
  }, [codeSidePanelWidth, setSettings]);

  // Push footer info to external consumer
  const onFooterInfoRef = React.useRef(onFooterInfo);
  onFooterInfoRef.current = onFooterInfo;
  const hoveredFrom = hoveredConnection?.from ?? null;
  const hoveredTo = hoveredConnection?.to ?? null;
  const projectVersion = project?.version || '0.1.2';
  const projectTitle = project?.title;
  const layoutModeLabel = layoutMode === 'horizontal' ? 'Horizontal' : 'Vertical';
  React.useEffect(() => {
    if (!onFooterInfoRef.current) return;
    onFooterInfoRef.current({
      version: projectVersion,
      layoutMode: layoutModeLabel,
      panX: 0,
      panY: 0,
      scale: 1,
      isEditorFocused,
      isRunning,
      hoveredConnection: hoveredFrom && hoveredTo
        ? { from: hoveredFrom, to: hoveredTo }
        : null,
      projectTitle,
    });
  }, [projectVersion, layoutModeLabel, isEditorFocused, isRunning, hoveredFrom, hoveredTo, projectTitle]);

  // Determine if editor should be shown based on both prop and settings
  const shouldShowEditor = (externalShowEditor !== false) && showEditorPanel;

  // Space-to-pan state (Figma-style: hold Space to switch to pan mode)
  // Write directly to atom — no local state, no useEffect delay
  const setIsSpacePanning = useSetAtom(isSpacePanningAtom);

  // Command palette (Cmd+K / Ctrl+K) & shortcuts overlay (?)
  const [commandPaletteOpen, setCommandPaletteOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Don't capture when typing in inputs or code editors
      const target = e.target as HTMLElement;
      const tag = target.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
        || target.closest('.monaco-editor') !== null
        || target.closest('.robinpath-chat') !== null;

      // Cmd+K — command palette
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(prev => !prev);
        return;
      }

      // ? — keyboard shortcuts (only when not in input)
      if (e.key === '?' && !isInput && !e.metaKey && !e.ctrlKey) {
        setShortcutsOpen(prev => !prev);
        return;
      }

      // Cmd+Enter — run script
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isInput) {
        e.preventDefault();
        if (!isRunning) wrappedHandleRun?.();
        return;
      }

      // Space — hold to pan (Figma-style), prevent selection/typing
      if (e.key === ' ' && !isInput && !e.repeat) {
        e.preventDefault();
        setIsSpacePanning(true);
        return;
      }

      // Escape — close overlays
      if (e.key === 'Escape') {
        if (commandPaletteOpen) setCommandPaletteOpen(false);
        else if (shortcutsOpen) setShortcutsOpen(false);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        setIsSpacePanning(false);
      }
    };

    window.addEventListener('keydown', handler);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [commandPaletteOpen, shortcutsOpen, isRunning, wrappedHandleRun]);

  // ─── Configure-tab synthesis ─────────────────────────────────────
  //
  // When the host passes `formBuilder` but doesn't bother wiring its
  // own `viewModeExtraOption`, the library auto-creates the Configure
  // segment in the toggle. This is the path Tauri / future hosts take —
  // they enable the form-builder by passing one prop and the library
  // handles button + active state + body slot.
  //
  // WP still passes its own `viewModeExtraOption` (so the Configure
  // pill labelled "Configure" + onSelect/onDeselect callbacks land
  // exactly where they did before). When the host supplies one, it
  // wins — no auto-injection happens, no surprises.
  //
  // Active state has two modes:
  //   - controlled: host passes `formBuilder.active`/`onActiveChange`
  //     (typically because the host mirrors to URL state).
  //   - uncontrolled: library tracks via local `useState` and just
  //     fires `onActiveChange` if provided.
  const [internalConfigureActive, setInternalConfigureActive] = React.useState(false);
  const formBuilderActive =
    formBuilder?.active !== undefined ? formBuilder.active : internalConfigureActive;
  const setFormBuilderActive = React.useCallback(
    (next: boolean) => {
      if (formBuilder?.active === undefined) {
        // Uncontrolled — library owns state.
        setInternalConfigureActive(next);
      }
      formBuilder?.onActiveChange?.(next);
    },
    [formBuilder?.active, formBuilder?.onActiveChange],
  );

  const effectiveViewModeExtraOption = React.useMemo(() => {
    if (viewModeExtraOption) return viewModeExtraOption;
    if (!formBuilder) return undefined;
    return {
      value: 'configure',
      label: 'Configure',
      active: formBuilderActive,
      onSelect: () => setFormBuilderActive(!formBuilderActive),
      onDeselect: () => setFormBuilderActive(false),
      title: formBuilderActive ? 'Hide configure' : 'Show configure',
    };
  }, [viewModeExtraOption, formBuilder, formBuilderActive, setFormBuilderActive]);

  return (
    <RobinPathOpsProvider value={opsValue}>
    <PortalProvider>
      <div className="comp-rp-nodes__wrapper">
        {/* Command Palette */}
        <CommandPalette
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          onRun={wrappedHandleRun}
          onStop={handleStop}
          isRunning={isRunning}
          onFormat={handleScriptChange ? async () => {
            if (onFormatScript) {
              const formatted = await onFormatScript(script);
              if (formatted !== script) handleScriptChange(formatted);
            }
          } : undefined}
        />
        {/* Keyboard Shortcuts Overlay */}
        <KeyboardShortcutsOverlay
          open={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
        />
        <TabBar
        tabs={tabs}
        hideTabs={activeTabProp !== undefined}
        activeTab={activeTab}
        onSetActiveTab={setActiveTab}
        onCloseTab={closeTab}
        availableNodeEditorPosition={availableNodeEditorPosition}
        hideThemeEditor={!!theme}
        headerLeft={customComponents?.headerLeft}
        headerRight={hideHeaderRight ? undefined : customComponents?.headerRight}
        viewModeExtras={customComponents?.viewModeExtras}
        viewModeExtraOption={effectiveViewModeExtraOption}
        formManifest={formManifest}
        formValues={formValues}
        onFormChange={onFormChange}
        listCredentials={listCredentials}
        onCreateCredential={onCreateCredential}
        showCodeToggle={showCodeToggle}
        codeMode={codeMode}
        onCodeModeChange={onCodeModeChange}
        aiPanel={aiPanel}
        navigatorCollapsed={navigatorCollapsedProp}
        onNavigatorCollapsedChange={onNavigatorCollapsedChange}
        navigatorMode={navigatorModeProp}
        onNavigatorModeChange={onNavigatorModeChange}
        runControl={{
          isRunning,
          onRun: wrappedHandleRun,
          onStop: handleStop,
        }}
      />
      <RunProgressBar
        isRunning={isRunning}
        runError={runError ?? null}
        hasRunOnce={hasRunOnce}
      />

      <div className={`comp-rp-ast-container comp-rp-nodes__content relative ${layoutMode}-mode editor-at-${editorPlacement}`}>
        {isLoading && (
          <div className="comp-rp-loading-overlay">
            <div className="comp-rp-ast-loading__spinner"></div>
            <div className="comp-rp-ast-loading__text">Loading...</div>
          </div>
        )}

        {/* Host-supplied alternate view (e.g. an "Inputs" form). When
            the host marks its `viewModeExtraOption.active` AND ships
            `content`, the library hides its own canvas / dev panel
            (which the user explicitly switched away from via the
            toggle) and renders the host content in the same content
            well that Edit and Result occupy. Mounting in place of
            `comp-rp-canvas-row` rather than as an absolute overlay
            means the result-mode tabs strip + canvas don't bleed
            through underneath, and the host doesn't have to know
            chrome heights to position correctly. */}
        {effectiveViewModeExtraOption?.active && (formBuilder || effectiveViewModeExtraOption.content) ? (
          <div
            className="comp-rp-canvas-row comp-rp-canvas-row--alt-view"
            style={{
              display: 'flex',
              flex: 1,
              minHeight: 0,
              minWidth: 0,
              flexDirection: 'column',
              overflow: 'hidden',
              // Positioned so the absolutely-positioned
              // `.comp-rp-execution-toolbar` below resolves to the
              // top-right of THIS box (same way it pins to the canvas
              // wrapper in Edit/Result mode).
              position: 'relative',
            }}
          >
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
              {/* Library-owned form-builder takes precedence over the
                  legacy `viewModeExtraOption.content` slot. The slot
                  stays around for hosts that inject something other
                  than a form-builder (debug overlays, custom panels). */}
              {formBuilder ? (
                <FormBuilder
                  source={script}
                  values={formValues ?? {}}
                  onValuesChange={onFormChange ?? (() => {})}
                  onSaveSource={formBuilder.onSaveSource}
                  onSourceUpdated={(next) => {
                    setScript(next);
                    onScriptChange?.(next);
                  }}
                  automationId={formBuilder.automationId ?? null}
                  isReadOnly={formBuilder.isReadOnly}
                  listCredentials={listCredentials}
                  onCreateCredential={onCreateCredential}
                />
              ) : (
                effectiveViewModeExtraOption.content
              )}
            </div>
            {/* Same `<GraphToolbar>` the canvas pins to its top-right —
                identical DOM (`<div class="comp-rp-execution-toolbar">`),
                identical button classes, identical click handlers. The
                toolbar's own CSS (`position: absolute; top: 0.75rem;
                right: 0.75rem`) anchors it to this box's top-right
                because we set `position: relative` above. */}
            <GraphToolbar
              selectedNodeKeys={[]}
              isRunning={isRunning}
              onRun={wrappedHandleRun}
              onStop={handleStop}
              onRunPartial={handleRunPartial}
              onClear={handleClearFlow}
            />
          </div>
        ) : (
        <>
        {/* Side-by-side: graph view always renders. When `codeMode` is
            on, the code editor docks as a right column next to it
            (replacing the old "code mode replaces graph" behavior).
            Width comes from settings.codeEditorWidth so the user's
            previous resize is honored across mounts. */}
        <div ref={canvasRowRef} className="comp-rp-canvas-row" style={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: showCanvas ? 'flex' : 'none',
              flexDirection: 'column',
              position: 'relative',
            }}
          >
            <RobinPathGraphSection
              script={script}
              onChange={handleNodesChange}
              onScriptChange={handleNodesScriptChange}
              onRestoreScript={handleScriptChange}
              onFixInCode={onFixInCode ?? showCode}
              selectedNode={effectiveSelectedNode}
              onNodeSelect={(node) => {
                if (externalSelectedNode === undefined) {
                  setInternalSelectedNode(node);
                }
                onNodeSelect?.(node);
              }}
              showEditor={shouldShowEditor}
              editorPlacement={editorPlacement}
              onNodeSelectWithTab={handleNodeSelectWithTab}
              onRun={wrappedHandleRun}
              onStop={handleStop}
              onRunPartial={handleRunPartial}
              onClearFlow={handleClearFlow}
              isRunning={isRunning}
              floatingNavigator={floatingNavigator}
              availableNodeEditorPosition={availableNodeEditorPosition}
              navigatorCollapsed={navigatorCollapsedProp}
              onNavigatorCollapsedChange={onNavigatorCollapsedChange}
              navigatorMode={navigatorModeProp}
              onNavigatorModeChange={onNavigatorModeChange}
              floatingEditorRect={floatingEditorRectProp}
              onFloatingEditorRectChange={onFloatingEditorRectChange}
              onSwitchToCodeMode={undefined}
              devPanelPortalTarget={devPanelHost}
              // Post-drawer migration: `editMode === "result"` is gone.
              // The Result Drawer is a right-side inset panel, so the
              // canvas never hides. Left as `false` rather than dropping
              // the prop to avoid touching every other call site in
              // the host playgrounds.
              hideCanvas={false}
              sideCodePanelWidth={showSideCodePanel ? codeSidePanelWidth : 0}
              devToolFormTab={customComponents?.devToolFormTab}
              sideCodePanel={
                showSideCodePanel
                  ? (
                    // Floating overlay — sits absolutely positioned to
                    // the right of the navigator, layered above the
                    // canvas. Mirrors the existing node-editor overlay
                    // (`panel-rp-node-editor__panel-mount--left-overlay`)
                    // so the canvas keeps its full width and the code
                    // editor floats on top.
                    <div
                      className="comp-rp-code-side-panel comp-rp-code-side-panel--overlay"
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        left: navigatorVisibleWidth + 1,
                        width: codeSidePanelWidth,
                        minWidth: 280,
                        background: "var(--robinpath-bg-card, #18181b)",
                        borderRight: "1px solid var(--robinpath-border-main, #27272a)",
                        display: "flex",
                        flexDirection: "column",
                        zIndex: 40,
                      }}
                    >
                      {customComponents?.fullCodeEditor ?? (
                        <RobinPathEditorSection
                          script={script}
                          onScriptChange={handleScriptChange}
                          selectedNode={effectiveSelectedNode}
                          onNodeSelect={(node) => {
                            if (externalSelectedNode === undefined) {
                              setInternalSelectedNode(node);
                            }
                            onNodeSelect?.(node);
                          }}
                        />
                      )}
                      {/* Right-edge resize handle: dragging right
                          widens the overlay. */}
                      <div
                        className="panel-rp-node-editor__resize-handle"
                        onMouseDown={startCodePanelResize}
                        style={{
                          position: "absolute",
                          right: -5,
                          top: 0,
                          bottom: 0,
                          width: 10,
                          cursor: "col-resize",
                        }}
                      />
                    </div>
                  )
                  : undefined
              }
              canvasReplacement={
                editMode === "code"
                  ? (customComponents?.fullCodeEditor ?? (
                      <RobinPathEditorSection
                        script={script}
                        onScriptChange={handleScriptChange}
                        selectedNode={effectiveSelectedNode}
                        onNodeSelect={(node) => {
                          if (externalSelectedNode === undefined) {
                            setInternalSelectedNode(node);
                          }
                          onNodeSelect?.(node);
                        }}
                        floatingActions={
                          <GraphToolbar
                            selectedNodeKeys={[]}
                            isRunning={isRunning}
                            onRun={wrappedHandleRun}
                            onStop={handleStop}
                            onClear={handleClearFlow}
                          />
                        }
                      />
                    ))
                  : undefined
              }
              formManifest={formManifest}
              formValues={formValues}
              onFormChange={onFormChange}
            />
          </div>
          {/* Side code panel for "Both" mode is now rendered INSIDE
              GraphSection between navigator and canvas — see
              `sideCodePanel` prop above. */}
          {/* Dev tool panel host — portal target so the panel always
              renders as the absolute right-most column of the canvas
              row regardless of whether a code side panel is shown.
              Width is set explicitly from settings so the canvas-row's
              flex math is unambiguous: graph slot = canvas-row width
              minus side-panel width minus this host. Auto-sizing from
              the portalled child produced a stale layout box on
              reopen — the host believed it was 0px wide and the code
              editor pushed past the right edge instead of shrinking.
              `overflow: hidden` clamps the dev panel column to the
              host's box even if its inner `flex: 0 0 Wpx` disagrees
              for a frame. */}
          <div
            ref={setDevPanelHost}
            className="comp-rp-dev-panel-host"
            style={{
              // Post-drawer migration: the dev-panel host is no
              // longer used as a fullscreen result mount — the
              // Result Drawer owns that surface now. Always render
              // the host as a fixed-width column with the persisted
              // dev-panel width (0 when collapsed).
              display: "flex",
              flexShrink: 0,
              flexGrow: 0,
              width: devPanelOpen ? devPanelWidth : 0,
              overflow: "hidden",
            }}
          />
        </div>
        </>
        )}
      </div>

      {!onFooterInfo && !hideFooter && (() => {
        // Footer is now a passive status strip — project title +
        // hovered-connection only. The run-progress signal moved to
        // the thin progress bar mounted directly under the tab bar
        // (`<RunProgressBar>` above), so the footer no longer pops
        // in/out on every Run.
        const hasContent =
          !!project?.title ||
          (hoveredConnection && hoveredConnection.from && hoveredConnection.to);
        if (!hasContent) return null;
        const footerContent = (
          <div className='comp-rp-nodes__footer'>
            {project?.title && <span className="comp-rp-footer__project-title">{project.title}</span>}
            {hoveredConnection && hoveredConnection.from && hoveredConnection.to && (
              <span>
                {hoveredConnection.from} → {hoveredConnection.to}
              </span>
            )}
          </div>
        );
        return footerPortalTarget ? createPortal(footerContent, footerPortalTarget) : footerContent;
      })()}

        {/* Centralized toast viewport — all run / app-level toasts
            flow through `useToast()` and stack here. */}
        <ToastViewport />
      </div>
    </PortalProvider>
    </RobinPathOpsProvider>
  );
}

// Wrap with Jotai Provider for isolated state
export default function RobinPathNodes(props: RobinPathNodesProps) {
  const {
    defaultTheme = 'default',
    theme,
    showDevToolByDefault = false,
    initialSettings,
    onSettingsChange,
    initialUiState,
    onUiStateChange,
    initialEditMode,
    onEditModeChange,
  } = props;

  // Create a Jotai store once, seeding settings synchronously.
  // This replaces useEffect-based seeding which React Compiler could
  // override deps for, causing infinite update loops.
  const storeRef = React.useRef<ReturnType<typeof createStore> | null>(null);
  if (!storeRef.current) {
    const store = createStore();

    // Centralized seed: host-provided `initialUiState` is the
    // authoritative restore source. We pour each slice into its atom
    // up-front so the first render already shows the persisted layout.
    // Falls back to legacy `initialSettings` (settings-only) for
    // backward compat with hosts that haven't migrated yet.
    const seedSettings = initialUiState?.settings ?? initialSettings;
    if (seedSettings) {
      const defaults = store.get(settingsAtom);
      store.set(settingsAtom, { ...defaults, ...seedSettings });
      if (!seedSettings.editorPlacement) {
        store.set(editorPlacementAtom, showDevToolByDefault ? 'right' : 'off');
      }
    }
    if (initialUiState?.tabs) {
      store.set(tabsAtom, initialUiState.tabs);
    }
    if (initialUiState?.activeTab) {
      store.set(activeTabAtom, initialUiState.activeTab);
    }
    if (initialUiState?.themeId) {
      store.set(currentThemeIdAtom, initialUiState.themeId as any);
    }
    if (initialEditMode) {
      store.set(editModeAtom, initialEditMode);
    }

    storeRef.current = store;
  }

  // Subscribe to internal settings changes and report to host
  // (legacy single-channel callback, kept for backward compat).
  const onSettingsChangeRef = React.useRef(onSettingsChange);
  onSettingsChangeRef.current = onSettingsChange;
  React.useEffect(() => {
    const store = storeRef.current;
    if (!store) return;
    return store.sub(settingsAtom, () => {
      onSettingsChangeRef.current?.(store.get(settingsAtom));
    });
  }, []);

  // Observe `editModeAtom` flips and notify the host. Hosts use this
  // to mirror the active tab into URL state (`?tab=edit|result|…`)
  // so reloads + shared links restore the same view.
  const onEditModeChangeRef = React.useRef(onEditModeChange);
  onEditModeChangeRef.current = onEditModeChange;
  React.useEffect(() => {
    const store = storeRef.current;
    if (!store) return;
    return store.sub(editModeAtom, () => {
      onEditModeChangeRef.current?.(store.get(editModeAtom));
    });
  }, []);

  // Centralized UI-state emission. One callback fires whenever any of
  // the host-restorable atoms (settings, tabs, activeTab, theme id)
  // change, with the full snapshot so the host stores a single blob.
  // Replaces the previous scattered onSettingsChange / onTabsChange
  // pair plus the atom-level localStorage writes.
  const onUiStateChangeRef = React.useRef(onUiStateChange);
  onUiStateChangeRef.current = onUiStateChange;
  React.useEffect(() => {
    const store = storeRef.current;
    if (!store) return;
    const emit = () => {
      onUiStateChangeRef.current?.({
        settings: store.get(settingsAtom),
        tabs: store.get(tabsAtom),
        activeTab: store.get(activeTabAtom),
        themeId: store.get(currentThemeIdAtom) as string,
      });
    };
    const unsubs = [
      store.sub(settingsAtom, emit),
      store.sub(tabsAtom, emit),
      store.sub(activeTabAtom, emit),
      store.sub(currentThemeIdAtom, emit),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const seededRef = React.useRef(false);

  // When `theme` prop is provided, inject those variables directly.
  // When not, fall back to defaultTheme preset + localStorage seeding.
  if (theme) {
    // Always re-inject when theme prop changes (new object = new colors)
    const root = document.documentElement;
    Object.entries(theme).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });
  } else if (!seededRef.current) {
    seededRef.current = true;
    // Inject the resolved theme. Persistence is host-owned via
    // `initialUiState.themeId` + `onUiStateChange` — no direct
    // localStorage write here so we don't fork the source of truth.
    const restoredThemeId = initialUiState?.themeId ?? defaultTheme;
    const presetTheme = themePresets[restoredThemeId] ?? themePresets.default;
    injectTheme(presetTheme);
  }

  return (
    <Provider store={storeRef.current!}>
      <RobinPathNodesInner {...props} />
    </Provider>
  );
}