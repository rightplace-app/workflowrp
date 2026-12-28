/**
 * React Flow canvas — enterprise-grade node graph editor.
 *
 * Performance-optimized:
 * - Memoized edge coloring (only recomputes when flowState changes)
 * - Stable object references (fitViewOptions, etc.)
 * - MiniMap nodeColor memoized
 * - No unnecessary re-renders during zoom/pan
 */

import React, { useCallback, useMemo, useEffect, memo } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  MiniMap,
  SelectionMode,
  Position,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Edge,
  type Node,
  type OnSelectionChangeParams,
  type Viewport,
  useStore as useFlowStore,
  ConnectionLineType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { nodeFlowStateAtom, isSpacePanningAtom, reactFlowInstanceAtom, astAtom, showMiniMapAtom, forceLayoutCounterAtom, astErrorAtom, nodesLockedAtom, tabsAtom } from '../../atoms';
import { nodeTypes } from './CustomNodes';
import { edgeTypes } from './InsertableEdge';
import { useLayoutNodes } from './useLayoutNodes';
import { useASTToFlow } from './useASTToFlow';
import type { ASTNode } from '../../types';
import { setDecoratorMultiArg, removeDecoratorByName } from '../../utils/metadataUtils';
import { useRobinPathOps } from '../../contexts/RobinPathOpsContext';
import './ReactFlowCanvas.css';

// ── Stable constants (never recreated) ──

const FIT_VIEW_OPTIONS = { padding: 0.3, maxZoom: 1.2 };
const PRO_OPTIONS = { hideAttribution: true };
const DEFAULT_EDGE_OPTIONS = {
  type: 'smoothstep' as const,
  style: { stroke: '#3a3a44', strokeWidth: 1.5 },
  // Tight corners + zero leg-out so post-ifBlock merge edges don't
  // detour up-and-down between source and target. Default offset=20
  // forces a minimum vertical run that produces a backwards bump
  // when source is already near the target's row.
  pathOptions: { borderRadius: 5, offset: 0 },
};

const MINIMAP_NODE_COLOR = (n: Node) => {
  if (n.type === 'branchLabelNode') return 'var(--rf-accent-purple, #b08de0)';
  if (n.type === 'doLabelNode') return 'var(--rf-accent-cyan, #5cc4d4)';
  return 'var(--rf-text-dim, #8a8a96)';
};

// ── Inner canvas (inside ReactFlowProvider) ──

interface InnerCanvasProps {
  /** The open tab, by the key of its block; `root` is main. */
  rootKey?: string;
  /** Whether this orientation is the one whose view the host keeps. */
  keepsView?: boolean;
  initialNodes: Node[];
  initialEdges: Edge[];
  layoutMode?: 'horizontal' | 'vertical';
  script?: string;
  onScriptChange?: (script: string) => void;
  onScriptSave?: (script: string) => void;
  onNodeClick?: (node: ASTNode, nodeKey: string) => void;
  onNodeDoubleClick?: (node: ASTNode, nodeKey: string) => void;
  onNodeContextMenu?: (e: React.MouseEvent, node: ASTNode, nodeKey: string) => void;
  onPaneContextMenu?: (e: React.MouseEvent | MouseEvent, position: { x: number; y: number }) => void;
  onSelectionChange?: (nodeKeys: string[]) => void;
}

const InnerCanvas = memo(function InnerCanvas({
  rootKey = 'root',
  keepsView = true,
  initialNodes,
  initialEdges,
  layoutMode = 'vertical',
  script,
  onScriptChange,
  onScriptSave,
  onNodeClick,
  onNodeDoubleClick,
  onNodeContextMenu,
  onPaneContextMenu,
  onSelectionChange,
}: InnerCanvasProps) {
  const isSpacePanning = useAtomValue(isSpacePanningAtom);
  const flowState = useAtomValue(nodeFlowStateAtom);
  const showMiniMap = useAtomValue(showMiniMapAtom);
  const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([] as Edge[]);

  // `@pos dx dy` is now a *relative* offset from elk's computed base.
  // Extract one delta per node from the AST decorator. We DO NOT want
  // arbitrary "first match wins" parsing — `setDecoratorMultiArg` already
  // dedups before write, so finding a single `pos` decorator is correct.
  const posDeltas = React.useMemo(() => {
    const deltas: Record<string, { x: number; y: number }> = {};
    for (const n of initialNodes) {
      const astNode = n.data?.node;
      if (!astNode?.decorators) continue;
      const dec = (astNode.decorators as any[]).find(
        (d: any) => d?.name === 'pos' || d?.name === 'position'
      );
      if (!dec || !Array.isArray(dec.args) || dec.args.length < 2) continue;
      const dx = Number(dec.args[0]?.value);
      const dy = Number(dec.args[1]?.value);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
      deltas[n.id] = { x: dx, y: dy };
    }
    return deltas;
  }, [initialNodes]);

  // Stable id signature — drives the structural relayout in
  // `useLayoutNodes`. Recomputed when add/cut/paste/delete shifts the id
  // set; unchanged when only data (titles, positions, deltas) updates.
  const nodeIdSignature = React.useMemo(
    () => initialNodes.map(n => n.id).join(','),
    [initialNodes],
  );

  // External force-layout signal (Auto Arrange / Recenter pane menu).
  const forceLayoutSignal = useAtomValue(forceLayoutCounterAtom);

  // Layout fires on initial measure, on structural change (no-fit), and
  // on layout-mode flip (fit), and whenever `forceLayoutSignal` bumps
  // (fit). `elkBaseRef.current[id]` exposes elk's computed base so the
  // drag handler can derive a relative `@pos`.
  const rfInstance = useReactFlow();
  const { onAstToCode, canvasViews: hostViews } = useRobinPathOps();
  const canvasViews = keepsView ? hostViews : undefined;
  const store = useStore();
  const tab = useCallback(
    () => (rootKey === 'root' ? { id: 'main' } : store.get(tabsAtom).find((open) => open.id === rootKey)),
    [rootKey, store],
  );
  // The view the person left, and the one the first layout gave when there was none.
  const [startView] = React.useState(() => {
    const open = tab();
    return open && canvasViews?.get(open);
  });
  const fitted = React.useRef<Viewport | null>(null);
  const isKept = React.useRef(!!startView);
  const { elkBaseRef } = useLayoutNodes(layoutMode, posDeltas, nodeIdSignature, forceLayoutSignal,
    startView ? false : () => { fitted.current = rfInstance.getViewport(); });
  const handleMoveEnd = useCallback((_event: unknown, view: Viewport) => {
    const open = tab();
    if (!canvasViews || !open) return;
    if (!isKept.current && !fitted.current) return; // the first layout is still on its way
    const at = fitted.current;
    // As the first layout left it, there is nothing to keep.
    const untouched = !!at && Math.abs(at.x - view.x) < 1 && Math.abs(at.y - view.y) < 1 && Math.abs(at.zoom - view.zoom) < 0.001;
    if (untouched && !isKept.current) return;
    isKept.current = !untouched;
    canvasViews.keep(open, untouched ? null : view);
  }, [canvasViews, tab]);

  // While the nodes are of an older script they can be looked at, not used:
  // the pane under them still takes the mouse.
  const locked = !!useAtomValue(nodesLockedAtom);
  const flowElement = useFlowStore((state) => state.domNode);
  useEffect(() => {
    const layer = flowElement?.querySelector<HTMLElement>('.react-flow__viewport');
    if (layer) layer.inert = locked;
  }, [flowElement, locked]);

  // Expose React Flow instance for external controls (ZoomControls)
  const setRfInstance = useSetAtom(reactFlowInstanceAtom);
  React.useEffect(() => {
    setRfInstance(rfInstance);
    return () => setRfInstance(null);
  }, [rfInstance, setRfInstance]);

  // ── @pos decorator writeback (debounced) ──
  //
  // Routed through the host's `ASTToCodeConverter` (`onAstToCode`),
  // mirroring how @title / @description are handled. Two-step flow:
  //   1. Mutate the in-memory ASTNode via setDecoratorMultiArg so the
  //      AST stays the source of truth for decorator data.
  //   2. Hand the mutated AST to the host, which uses PatchPlanner +
  //      PatchApplier to produce the new script. No line-splicing in
  //      the React layer — that approach drifted codePos refs across
  //      successive drags and orphaned `@pos` lines.
  const fullAst = useAtomValue(astAtom);
  const fullAstRef = React.useRef(fullAst);
  fullAstRef.current = fullAst;
  const { getNodes } = rfInstance;
  const pendingPositionsRef = React.useRef<Map<string, { x: number; y: number }>>(new Map());
  const posWriteTimeoutRef = React.useRef<ReturnType<typeof setTimeout>>();
  const scriptRef = React.useRef(script);
  scriptRef.current = script;

  // Threshold below which a drag is treated as "back to elk's base"
  // and the `@pos` decorator is removed entirely (clean script).
  const POS_ZERO_TOL = 1;

  const writePosDecorators = useCallback(async () => {
    const pending = pendingPositionsRef.current;
    if (pending.size === 0 || !onScriptChange || !scriptRef.current) return;
    if (!onAstToCode) {
      console.warn("[ReactFlowCanvas] @pos writeback skipped — host did not provide onAstToCode");
      pendingPositionsRef.current = new Map();
      return;
    }

    // Step 1 — mutate AST nodes in-place. RF's `n.data.node` shares refs
    // with `fullAst` (via the merge sync below), so decorator updates
    // here are visible to the converter call without a deep clone.
    //
    // `@pos` is *relative* to elk's computed base for this node; we
    // subtract the cached base to produce the delta to persist. If the
    // user dragged the node back within `POS_ZERO_TOL` of elk's base we
    // strip the decorator entirely instead of writing `@pos 0 0`.
    let touched = 0;
    const elkBase = elkBaseRef.current;
    getNodes().forEach((n) => {
      const absPos = pending.get(n.id);
      if (!absPos) return;
      const astNode = n.data?.node as any;
      if (!astNode) return;
      const base = elkBase[n.id];
      if (!base) return; // No base yet (layout never ran); skip this drag.

      const dx = Math.round(absPos.x - base.x);
      const dy = Math.round(absPos.y - base.y);

      const updatedNode =
        Math.abs(dx) < POS_ZERO_TOL && Math.abs(dy) < POS_ZERO_TOL
          ? removeDecoratorByName(astNode, "pos")
          : setDecoratorMultiArg(astNode, "pos", [dx, dy]);
      astNode.decorators = updatedNode.decorators;
      touched++;
    });

    pendingPositionsRef.current = new Map();
    if (touched === 0) return;

    // Step 2 — let the host serialize the AST. PatchPlanner handles
    // decorator insertion / replacement and respects existing codePos.
    try {
      const newScript = await onAstToCode(scriptRef.current, fullAstRef.current);
      if (typeof newScript === "string" && newScript !== scriptRef.current) {
        onScriptChange(newScript);
        onScriptSave?.(newScript);
      }
    } catch (err) {
      console.error("[ReactFlowCanvas] onAstToCode failed:", err);
    }
  }, [getNodes, onAstToCode, onScriptChange, onScriptSave, elkBaseRef]);

  const handleNodeDragStop = useCallback((_event: any, node: Node) => {
    // Capture the absolute drop position; the delta against elk's base
    // is computed at write time so even rapid successive drags coalesce
    // through the debounce into a single, correct `@pos` line.
    pendingPositionsRef.current.set(node.id, {
      x: node.position.x,
      y: node.position.y,
    });
    clearTimeout(posWriteTimeoutRef.current);
    posWriteTimeoutRef.current = setTimeout(() => {
      void writePosDecorators();
    }, 300);
  }, [writePosDecorators]);

  // When the user flips between vertical/horizontal layout, stale
  // @pos decorators captured under the old orientation no longer make
  // sense — they're absolute screen coords that were "right" under one
  // direction and look broken under the other. Strip every `pos`
  // decorator at the AST level so elk lays out cleanly in the new
  // direction; the user can drag-position again afterwards.
  const prevLayoutModeRef = React.useRef(layoutMode);
  React.useEffect(() => {
    if (prevLayoutModeRef.current === layoutMode) return;
    prevLayoutModeRef.current = layoutMode;
    if (!onScriptChange || !scriptRef.current || !onAstToCode) return;

    const stripPosDecorators = (nodes: any[]): boolean => {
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
        if (Array.isArray(n?.body) && stripPosDecorators(n.body)) mutated = true;
        if (Array.isArray(n?.thenBranch) && stripPosDecorators(n.thenBranch)) mutated = true;
        if (Array.isArray(n?.elseBranch) && stripPosDecorators(n.elseBranch)) mutated = true;
        if (Array.isArray(n?.elseifBranches)) {
          for (const b of n.elseifBranches) {
            if (Array.isArray(b?.body) && stripPosDecorators(b.body)) mutated = true;
          }
        }
        if (Array.isArray(n?.blocks)) {
          for (const b of n.blocks) {
            if (Array.isArray(b?.body) && stripPosDecorators(b.body)) mutated = true;
          }
        }
      }
      return mutated;
    };

    const ast = fullAstRef.current;
    if (!ast || ast.length === 0) return;
    if (!stripPosDecorators(ast as any[])) return;

    onAstToCode(scriptRef.current, ast)
      .then((newScript) => {
        if (typeof newScript === "string" && newScript !== scriptRef.current) {
          onScriptChange(newScript);
        }
      })
      .catch((err) => {
        console.error("[ReactFlowCanvas] @pos strip via onAstToCode failed:", err);
      });
  }, [layoutMode, onScriptChange, onAstToCode]);

  // Merge sync: every render with a new `initialNodes` reference, fold
  // it into RF's local state preserving each kept node's *current
  // position* while refreshing data (so `data.node` stays a live AST ref
  // and never points at a stale tree). New ids land at the placeholder
  // position from `useASTToFlow` and get repositioned by the structural
  // relayout pass that `useLayoutNodes` schedules. Removed ids are
  // dropped. Edges always replace.
  //
  // This is the keystone of the refactor: the previous "set only when
  // ids change" effect (a) reset every position to (0,0) on add/delete
  // and (b) left `data.node` pointing at AST refs from the FIRST mount
  // forever, which was the root of the lost-write / accumulation /
  // snap-back drag bugs.
  useEffect(() => {
    setNodes(prev => {
      const prevById = new Map(prev.map(n => [n.id, n] as const));
      return initialNodes.map(n => {
        const existing = prevById.get(n.id);
        if (!existing) return n;
        // Spread `existing` first to preserve xyflow-managed fields
        // (`measured`, `width`, `height`, internal computed flags), then
        // overlay the new node so type/data/handle positions refresh,
        // then explicitly hold the rendered position.
        return { ...existing, ...n, position: existing.position };
      });
    });
    // Edge merge: keep the run-coloured `style` / `animated` from the
    // previous render when the same edge id survives. A blind
    // `setEdges(initialEdges)` was wiping the green / cyan route
    // colours every time the parent re-derived `enrichedEdges` (which
    // happens on any onAddNode / nodeKeyMap identity change, even
    // when the AST itself didn't change). The colour-edges effect
    // below repaints when `flowState` changes — we just need to stop
    // clobbering its output here.
    setEdges(prev => {
      const prevById = new Map(prev.map(e => [e.id, e] as const));
      return initialEdges.map(e => {
        const existing = prevById.get(e.id);
        if (!existing) return e;
        return {
          ...e,
          style: existing.style,
          animated: existing.animated,
        };
      });
    });
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  // Color edges based on flow state. Depend on the Map *reference*
  // — using just `.size` missed status transitions (running → done /
  // error) since the size stays the same, so edges that lit up cyan
  // during the run never re-coloured to green when their target node
  // finished. Empty `flowState` (after Clear) resets every edge back
  // to the neutral grey style by walking through the same loop with
  // src/tgt resolving to undefined — no early return.
  useEffect(() => {
    // Edges that are dimmed should stay dimmed after the run finishes,
    // not just while a node is `running`. The contrast is between the
    // path that was traversed and the path that wasn't — that distinction
    // is meaningful both during and after the run.
    const runHasOccurred = flowState.size > 0;

    // Resolve flow state for an edge endpoint. Most ids match
    // engine-emitted nodeKeys directly. Two pseudo-node shapes need
    // fallback:
    //   - Set bundle (`${parentKey}-${idx}-set-bundle`): the engine
    //     emits events for the individual children (`${parentKey}-${idx}`,
    //     `${parentKey}-${idx+1}`, …). The bundle id has no direct
    //     flow state. Strip the suffix and look up the first child —
    //     once the first child runs, the bundle is "active"; once the
    //     last child is done, the bundle is "done" (rough but right
    //     for adjacent-edge coloring).
    //   - Branch label (`${ifKey}-then-label` / -else-label / -elseif-N-label):
    //     processBlockEvent already writes synthetic flow state for
    //     these on branch_taken/branch_skipped, so direct lookup works.
    const resolveState = (id: string) => {
      const direct = flowState.get(id);
      if (direct) return direct;
      if (id.endsWith('-set-bundle')) {
        const firstChild = id.slice(0, -'-set-bundle'.length);
        return flowState.get(firstChild);
      }
      // Ancestor inheritance — mirrors the node resolver
      // (useResolvedFlowState in CustomNodes.tsx) so the "done" path
      // doesn't visually break at a block boundary. Without this, an
      // if-block's body / `endif` / the edge to the next statement
      // stayed grey (no direct flow-state for those synthetic keys)
      // while every node badge inside showed ✓ — the green line died
      // at the conditional.
      //
      // SAFETY: the reason edge inheritance was originally removed is
      // that blindly inheriting a multi-branch if's `done` lit up BOTH
      // the then- and else-paths green even though only one ran. We
      // keep that protection by refusing to inherit across an `else`
      // or `elseif` segment: those branch edges stay neutral unless the
      // runtime tagged them directly. A single-branch `if … endif`
      // (the collapsed common case) has no such segment, so its body
      // and `endif` correctly go green; do/for/while/together bodies
      // (never ambiguous) inherit too.
      const parts = id.split('-');
      for (let i = parts.length - 1; i >= 1; i--) {
        const ancestorState = flowState.get(parts.slice(0, i).join('-'));
        if (!ancestorState || ancestorState.status === 'running') continue;
        const descendantSegments = parts.slice(i);
        if (descendantSegments.includes('else') || descendantSegments.includes('elseif')) {
          return undefined; // ambiguous branch — never auto-green
        }
        return ancestorState;
      }
      return undefined;
    };

    setEdges(prev => prev.map(edge => {
      // EXACT lookup only — no ancestor walk. Inheriting a parent's
      // `done` status into all its descendants meant every if-branch
      // edge lit up green even when execution actually only ran one
      // side. Edges between nodes the runtime didn't tag stay neutral.
      const src = resolveState(edge.source);
      const tgt = resolveState(edge.target);
      let stroke = '#3a3a44';
      let strokeWidth = 1.5;
      let animated = false;
      let opacity = 1;

      if (src?.status === 'done' && tgt?.status === 'done') {
        stroke = '#4ade80'; strokeWidth = 2;
      } else if (src && tgt?.status === 'running') {
        // Animate any edge whose target is currently running, as long
        // as the source has been entered (any state). This catches
        // cases where the source itself is still running (e.g. an
        // ifBlock running while its branch label / first body child
        // begins) — the original `src=done` gate hid those animations
        // because branch_taken used to flip the ifBlock to done
        // immediately, leaving no `running` window for the edge into
        // it. With ifBlock now staying `running` until block/complete,
        // the edge nodeA→ifBlock animates while the body executes.
        stroke = '#22d3ee'; strokeWidth = 2; animated = true;
      } else if (src?.status === 'error' || tgt?.status === 'error') {
        stroke = '#f87171';
      } else if (runHasOccurred) {
        // Edge that wasn't traversed by this run — dim for contrast
        // with the active path. Persists after the run completes.
        opacity = 0.245;
      }

      return { ...edge, animated, style: { stroke, strokeWidth, opacity } };
    }));
  }, [flowState, setEdges]);

  // Stable callbacks
  const handleNodeClick = useCallback((_e: React.MouseEvent, node: Node) => {
    if (node.data?.node && node.data?.nodeKey)
      onNodeClick?.(node.data.node as ASTNode, node.data.nodeKey as string);
  }, [onNodeClick]);

  const handleNodeDoubleClick = useCallback((_e: React.MouseEvent, node: Node) => {
    if (node.data?.node && node.data?.nodeKey)
      onNodeDoubleClick?.(node.data.node as ASTNode, node.data.nodeKey as string);
  }, [onNodeDoubleClick]);

  const handleNodeContextMenu = useCallback((e: React.MouseEvent, node: Node) => {
    e.preventDefault();
    if (node.data?.node && node.data?.nodeKey)
      onNodeContextMenu?.(e, node.data.node as ASTNode, node.data.nodeKey as string);
  }, [onNodeContextMenu]);

  // Track selected nodes for pane context menu
  const selectedNodesRef = React.useRef<Node[]>([]);

  // Use a ref so handleSelectionChange is stable and doesn't re-trigger
  // ReactFlow's onSelectionChange effect on every render (which causes an
  // infinite loop when the caller's inline callback recreates each render).
  const onSelectionChangeRef = React.useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  const handleSelectionChange = useCallback(({ nodes: sel }: OnSelectionChangeParams) => {
    selectedNodesRef.current = sel;
    onSelectionChangeRef.current?.(sel.filter(n => n.data?.nodeKey).map(n => n.data.nodeKey as string));
  }, []);

  // Right-click on canvas background. Two routes:
  //   - selection present  → reuse the per-node context menu so the user
  //     gets the same actions they'd get right-clicking the selected node
  //   - empty pane         → fire `onPaneContextMenu` so the host can
  //     show its pane-level menu (Auto Arrange, Paste at End, …)
  const handlePaneContextMenu = useCallback((e: React.MouseEvent | MouseEvent) => {
    e.preventDefault();
    if (locked) return;
    const selected = selectedNodesRef.current.filter(n => n.data?.node && n.data?.nodeKey);
    if (selected.length > 0) {
      const first = selected[0];
      onNodeContextMenu?.(e as React.MouseEvent, first.data.node as ASTNode, first.data.nodeKey as string);
      return;
    }
    onPaneContextMenu?.(e, { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY });
  }, [locked, onNodeContextMenu, onPaneContextMenu]);

  // Right-click on the multi-selection box → context menu for all selected
  const handleSelectionContextMenu = useCallback((e: React.MouseEvent, selectedNodes: Node[]) => {
    e.preventDefault();
    const valid = selectedNodes.filter(n => n.data?.node && n.data?.nodeKey);
    if (valid.length > 0) {
      const first = valid[0];
      onNodeContextMenu?.(e, first.data.node as ASTNode, first.data.nodeKey as string);
    }
  }, [onNodeContextMenu]);

  // Pan config. Right-button (2) is intentionally OUT of this list so a
  // right-click never starts a drag-pan; it always falls through to
  // `onPaneContextMenu`. Middle-button (1) pans. Space-mode lets the
  // primary button pan as well.
  const panOnDrag = useMemo(() =>
    isSpacePanning || locked ? [0, 1] as number[] : [1] as number[],
    [isSpacePanning, locked]
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodeClick={handleNodeClick}
      onNodeDoubleClick={handleNodeDoubleClick}
      onNodeContextMenu={handleNodeContextMenu}
      onPaneContextMenu={handlePaneContextMenu}
      onSelectionContextMenu={handleSelectionContextMenu}
      onNodeDragStop={handleNodeDragStop}
      onSelectionChange={handleSelectionChange}
      defaultEdgeOptions={DEFAULT_EDGE_OPTIONS}
      connectionLineType={ConnectionLineType.SmoothStep}

      selectionOnDrag={!isSpacePanning && !locked}
      elementsSelectable={!locked}
      {...(locked && { selectionKeyCode: null, deleteKeyCode: null })}
      selectionMode={SelectionMode.Partial}
      panOnDrag={panOnDrag}
      selectNodesOnDrag={!isSpacePanning}
      nodesDraggable={!isSpacePanning && !locked}
      nodesConnectable={false}

      panOnScroll
      zoomOnScroll={false}
      zoomOnPinch
      zoomOnDoubleClick={false}

      fitView={!startView}
      defaultViewport={startView}
      onMoveEnd={handleMoveEnd}
      fitViewOptions={FIT_VIEW_OPTIONS}
      minZoom={0.1}
      maxZoom={3}
      proOptions={PRO_OPTIONS}
      className={`rf-canvas ${isSpacePanning ? 'rf-space-panning' : ''}`}
    >
      <Background variant={BackgroundVariant.Dots} gap={16} size={1.5} bgColor="transparent" />
      {showMiniMap && <MiniMap className="rf-minimap" nodeColor={MINIMAP_NODE_COLOR} />}
    </ReactFlow>
  );
});

// ── Public component ──

interface ReactFlowCanvasProps {
  ast: ASTNode[];
  eventAST?: ASTNode[];
  /** Key prefix for the root layer of nodes — `root` for the main
   *  view, the tab's nodeKey (e.g. `root-0`) for inside-block tabs.
   *  Aligns React Flow node ids with the real AST keys so insertions
   *  routed by `fromKey` land in the right body. */
  rootKey?: string;
  layoutMode?: 'horizontal' | 'vertical';
  script?: string;
  onScriptChange?: (script: string) => void;
  onScriptSave?: (script: string) => void;
  onNodeClick?: (node: ASTNode, nodeKey: string) => void;
  onNodeDoubleClick?: (node: ASTNode, nodeKey: string) => void;
  onNodeContextMenu?: (e: React.MouseEvent, node: ASTNode, nodeKey: string) => void;
  onPaneContextMenu?: (e: React.MouseEvent | MouseEvent, position: { x: number; y: number }) => void;
  onSelectionChange?: (nodeKeys: string[]) => void;
  onRunNode?: (nodeKey: string) => void;
  onDeleteNode?: (node: ASTNode) => void;
  onAddNode?: (context?: { fromKey?: string; toKey?: string }) => void;
  /** Switch the host into code-editor mode. Wired into the parse-error
   *  recovery UI so the user can jump straight to the code that broke
   *  parsing. */
  onShowCodeEditor?: () => void;
}

export function ReactFlowCanvas({ ast, eventAST, rootKey, layoutMode, script, onScriptChange, onScriptSave, onRunNode, onDeleteNode, onAddNode, onShowCodeEditor, onNodeDoubleClick, onPaneContextMenu, ...callbacks }: ReactFlowCanvasProps) {
  const { nodes: rawNodes, edges } = useASTToFlow(ast, eventAST, rootKey);
  const astError = useAtomValue(astErrorAtom);

  // Find the last node in the flow — the one with no outgoing edges (leaf)
  const lastNodeId = useMemo(() => {
    const sources = new Set(edges.map(e => e.source));
    // Find nodes that are NOT a source of any edge = leaf nodes
    const leafs = rawNodes.filter(n => !sources.has(n.id));
    // Pick the last one (deepest in the flow)
    return leafs.length > 0 ? leafs[leafs.length - 1].id : null;
  }, [rawNodes, edges]);

  // Inject callbacks, mark last node, and set handle positions based on layout
  const isHorizontal = layoutMode === 'horizontal';
  const nodes = useMemo(() =>
    rawNodes.map(n => ({
      ...n,
      sourcePosition: isHorizontal ? Position.Right : Position.Bottom,
      targetPosition: isHorizontal ? Position.Left : Position.Top,
      data: {
        ...n.data,
        onRunNode, onDeleteNode, onAddNode,
        // Reused for the parent-node "open in tab" icon (top-right
        // overhang on def / forLoop / onBlock / do / node nodes). The
        // canvas's own dbl-click handler already routes to the same
        // host callback; the icon is a discoverable surface for it.
        onOpenInTab: onNodeDoubleClick,
        isLastTopLevel: n.id === lastNodeId,
      },
    })),
    [rawNodes, onRunNode, onDeleteNode, onAddNode, onNodeDoubleClick, lastNodeId, isHorizontal],
  );

  // Build a map from React Flow node id → AST nodeKey
  const nodeKeyMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const n of rawNodes) {
      if (n.data?.nodeKey) map[n.id] = n.data.nodeKey as string;
    }
    return map;
  }, [rawNodes]);

  // Inject onAddNode and nodeKeys into edges, use custom insertable edge type
  const enrichedEdges = useMemo(() =>
    edges.map(e => {
      const isPhantom = !!(e.data as any)?.phantom;
      return {
        ...e,
        // Phantom edges keep elk's empty-branch columns full-width;
        // they must stay in the React Flow edge set so getEdges()
        // sees them (otherwise useLayoutNodes lays out the phantom
        // node as an orphan). `hidden: true` keeps RF aware of the
        // edge for layout but skips painting it.
        type: 'insertable' as const,
        hidden: isPhantom,
        data: {
          ...(e.data || {}),
          onAddNode,
          sourceNodeKey: nodeKeyMap[e.source] || e.source,
          targetNodeKey: nodeKeyMap[e.target] || e.target,
        },
      };
    }),
    [edges, onAddNode, nodeKeyMap],
  );

  // Key on layoutMode only — node-id changes (CRUD) must NOT remount the
  // RF subtree, otherwise useLayoutNodes' hasLayouted resets and runLayout
  // fires fitView on every add/delete/cut/paste. Orientation flip still
  // warrants a remount so handle positions get rebuilt.
  const stableKey = useMemo(() => layoutMode, [layoutMode]);
  // The orientation is not kept, so a view is kept only of the one it opens with.
  const [firstLayoutMode] = React.useState(layoutMode);

  // Empty-state: render an empty ReactFlow canvas so the dot grid
  // background still paints, and overlay an "Add" affordance / loading
  // spinner / "nothing renderable" hint as appropriate. Three sub-cases:
  //   - script empty  → first-run, prompt to add a node
  //   - script present + ast empty → parser still working → spinner
  //   - script + ast present + 0 nodes → parser produced something we
  //     can't render (e.g. only `define` blocks live in their own tabs)
  //     → hint, not forever spinner
  if (nodes.length === 0) {
    // Parse error wins over the spinner — without this, a syntax-error
    // script ran the "still parsing, waiting for ast" branch forever
    // because the parser threw and never produced an ast. Surface the
    // error inline with a "Open code editor" jump so the user can fix
    // the line that broke parsing.
    const hasParseError = !!astError && !!script && script.trim().length > 0;
    // "Has executable content" — strip blank lines and any comment /
    // marker line (`# …`, `#<config:start>` / `#<form:managed:*>`,
    // standalone `@…` decorators) and check whether anything remains.
    // Without this, a script that holds only the FormBuilder's
    // managed-block markers ("#<config:start> … #<form:managed:end>")
    // parses to an empty AST but the previous logic flagged it as
    // "still parsing", so the spinner spun forever.
    const hasExecutableContent = !!script && script
      .split("\n")
      .some((line) => {
        const t = line.trim();
        if (!t) return false;
        if (t.startsWith("#")) return false; // comment or # marker
        if (t.startsWith("@")) return false; // bare decorator
        return true;
      });
    const stillParsing =
      !hasParseError && hasExecutableContent && (!ast || ast.length === 0);
    const hasUnrenderableContent = !!script && script.trim().length > 0 && !!ast && ast.length > 0;
    return (
      <div
        className="rf-canvas-wrapper"
        onContextMenu={(e) => {
          // Empty canvas: forward right-click to the host's pane menu
          // so users can still reach Undo/Redo/etc. when there are no
          // nodes (e.g. right after deleting the last one).
          if (onPaneContextMenu) {
            e.preventDefault();
            onPaneContextMenu(e, { x: e.clientX, y: e.clientY });
          }
        }}
      >
        <ReactFlow
          nodes={[]}
          edges={[]}
          fitView={false}
          minZoom={0.1}
          maxZoom={3}
          proOptions={PRO_OPTIONS}
          panOnDrag
          zoomOnScroll={false}
          zoomOnPinch
          panOnScroll
          className="rf-canvas rf-canvas--empty"
        >
          <Background variant={BackgroundVariant.Dots} gap={16} size={1.5} bgColor="transparent" />
        </ReactFlow>
        <div className="rf-canvas-empty-overlay">
          {hasParseError ? (
            <div className="rf-canvas-empty-hint rf-canvas-empty-hint--error">
              <div className="rf-canvas-empty-hint-title">Couldn't parse the script</div>
              <div className="rf-canvas-empty-hint-message">{astError}</div>
              {onShowCodeEditor && (
                <button
                  type="button"
                  className="rf-canvas-link-button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowCodeEditor();
                  }}
                >
                  Open code editor
                </button>
              )}
            </div>
          ) : stillParsing ? (
            <div className="rf-canvas-loading-spinner" />
          ) : hasUnrenderableContent ? (
            // Script has top-level content that lives in OTHER tabs
            // (function definitions, event handlers). The current tab
            // renders empty, but the user may still want to add a node
            // here — surface both options so this isn't a dead end.
            <div className="rf-canvas-empty-hint">
              <div className="rf-canvas-empty-hint-title">Nothing to show in this view</div>
              <div>Switch tabs above to open a function or event handler.</div>
              {onAddNode && (
                <button
                  type="button"
                  className="rf-canvas-link-button"
                  style={{ marginTop: 12 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddNode();
                  }}
                >
                  + Add a node here
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="rf-canvas-add-first"
              onClick={(e) => {
                e.stopPropagation();
                onAddNode?.();
              }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M8 3v10M3 8h10" />
              </svg>
              <span>Add your first node</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rf-canvas-wrapper">
      <ReactFlowProvider key={stableKey}>
        <InnerCanvas
          rootKey={rootKey}
          keepsView={layoutMode === firstLayoutMode}
          initialNodes={nodes}
          initialEdges={enrichedEdges}
          layoutMode={layoutMode}
          script={script}
          onScriptChange={onScriptChange}
          onScriptSave={onScriptSave}
          onNodeDoubleClick={onNodeDoubleClick}
          onPaneContextMenu={onPaneContextMenu}
          {...callbacks}
        />
      </ReactFlowProvider>
    </div>
  );
}
