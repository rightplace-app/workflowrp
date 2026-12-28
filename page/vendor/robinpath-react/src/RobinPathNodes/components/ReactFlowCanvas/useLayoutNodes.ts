/**
 * Auto-layout hook using elkjs — follows the official @xyflow/react pattern.
 * Uses node.measured dimensions for accurate sizing,
 * useNodesInitialized to trigger layout after React Flow measures DOM nodes.
 *
 * Reference: https://reactflow.dev/examples/layout/elkjs
 *
 * Position model (relative `@pos`):
 *   final[id] = elkBase[id] + posDelta[id]
 * `elkBase` is what elk computed; `posDelta` is the user's nudge from
 * that base, persisted as `@pos dx dy` on the AST node. The base map
 * is kept in a ref so the canvas's drag handler can compute deltas.
 */

import React, { useEffect, useCallback } from 'react';
import { useNodesInitialized, useReactFlow, type Edge, type Node } from '@xyflow/react';
import ELK from 'elkjs/lib/elk.bundled.js';

const elk = new ELK();

const DEFAULT_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  // Spacing tightened progressively — original elk defaults were 80 /
  // 50, then 65% (52 / 33), now another 8px tighter (44 / 25). Tighter
  // layouts read faster without edges overlapping.
  'elk.layered.spacing.nodeNodeBetweenLayers': '44',
  'elk.spacing.nodeNode': '25',
  // BRANDES_KOEPF + BALANCED alignment averages four sub-passes for a
  // symmetric placement — branch bodies stay separated and chains
  // stay centered.
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  // Disable post-compaction so empty branches keep their column
  // width — without this, elk slides shorter branches inwards once
  // their downstream layers are empty, making the empty branch's
  // label touch its sibling.
  'elk.layered.compaction.postCompaction.strategy': 'NONE',
  'elk.layered.compaction.connectedComponents': 'false',
};

export type ElkBaseMap = Record<string, { x: number; y: number }>;

async function getLayoutedNodes(
  nodes: Node[],
  edges: Edge[],
  options: Record<string, string> = {}
): Promise<Node[]> {
  const layoutOptions = { ...DEFAULT_OPTIONS, ...options };

  // If-cluster background nodes are positioned post-layout to wrap
  // their cluster's bounding box; exclude them from elk so they don't
  // occupy a layout slot of their own.
  const clusterBgNodes = nodes.filter((n) => n.type === 'ifClusterBg');
  const layoutNodes = nodes.filter((n) => n.type !== 'ifClusterBg');

  const graph = {
    id: 'root',
    layoutOptions,
    children: layoutNodes.map((node) => ({
      id: node.id,
      width: node.measured?.width ?? 280,
      height: node.measured?.height ?? 80,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      sources: [e.sourceHandle || e.source],
      targets: [e.targetHandle || e.target],
    })),
  };

  const layoutedGraph = await elk.layout(graph);

  const laidOut: Node[] = layoutNodes.map((node) => {
    const elkNode = layoutedGraph.children?.find((n) => n.id === node.id);
    return {
      ...node,
      position: {
        x: elkNode?.x ?? 0,
        y: elkNode?.y ?? 0,
      },
    };
  });

  // Post-layout center alignment: elkjs positions top-left corners, so
  // nodes with different widths end up visually off-axis even when they
  // form a single vertical (or horizontal) chain. For each node with
  // exactly one incoming edge, snap its cross-axis position so its center
  // matches the source's center. Walk in topological order so shifts
  // propagate through chains.
  const direction = layoutOptions['elk.direction'] || 'DOWN';
  const vertical = direction === 'DOWN' || direction === 'UP';

  const widthOf = (n: Node) => n.measured?.width ?? 280;
  const heightOf = (n: Node) => n.measured?.height ?? 80;

  const byId = new Map(laidOut.map(n => [n.id, n]));
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, number>();
  const childrenOf = new Map<string, string[]>();
  for (const e of edges) {
    const arr = incoming.get(e.target) || [];
    arr.push(e.source);
    incoming.set(e.target, arr);
    outgoing.set(e.source, (outgoing.get(e.source) || 0) + 1);
    const kids = childrenOf.get(e.source) || [];
    kids.push(e.target);
    childrenOf.set(e.source, kids);
  }

  // Depth-level alignment: for every branched parent (>1 outgoing
  // edges), walk each child's chain and group nodes by their depth
  // from the parent. Same-depth nodes across branches share the same
  // main-axis row (so col2's only body node aligns with col1's first
  // body node, not with col1's tail).
  //
  // Stops walking at a node with >1 incoming edges (the merge target
  // where branches converge) — that node has its own placement pass.
  // Uses min — closest to the parent — so short branches don't drag
  // long branches further from the parent.
  for (const [parentId, kids] of childrenOf.entries()) {
    if (kids.length < 2) continue;
    if (!byId.has(parentId)) continue;

    const depthOf = new Map<string, number>();
    const queue: Array<[string, number]> = kids.map(k => [k, 1]);
    while (queue.length) {
      const [id, d] = queue.shift()!;
      if (depthOf.has(id)) continue;
      // Don't cross a merge boundary — the merge target has multiple
      // incoming edges and belongs to whatever scope sits after this
      // branched parent, not inside it.
      const parents = incoming.get(id);
      if (parents && parents.length > 1 && d > 1) continue;
      depthOf.set(id, d);
      const next = childrenOf.get(id);
      if (next) for (const c of next) if (!depthOf.has(c)) queue.push([c, d + 1]);
    }

    const byDepth = new Map<number, string[]>();
    for (const [id, d] of depthOf.entries()) {
      const arr = byDepth.get(d) || [];
      arr.push(id);
      byDepth.set(d, arr);
    }

    for (const [, ids] of byDepth.entries()) {
      if (ids.length < 2) continue;
      let target = Infinity;
      for (const id of ids) {
        const node = byId.get(id);
        if (!node) continue;
        const v = vertical ? node.position.y : node.position.x;
        if (v < target) target = v;
      }
      if (!isFinite(target)) continue;
      for (const id of ids) {
        const node = byId.get(id);
        if (!node) continue;
        const cur = vertical ? node.position.y : node.position.x;
        if (cur === target) continue;
        node.position = vertical
          ? { ...node.position, y: target }
          : { ...node.position, x: target };
        byId.set(id, node);
      }
    }
  }

  // Topological walk: process nodes in order of their main-axis coordinate
  // (y for vertical, x for horizontal), which matches elk layer order.
  const ordered = [...laidOut].sort((a, b) =>
    vertical ? a.position.y - b.position.y : a.position.x - b.position.x
  );

  for (const n of ordered) {
    const parents = incoming.get(n.id);
    if (!parents || parents.length !== 1) continue;
    const parent = byId.get(parents[0]);
    if (!parent) continue;
    // Skip the center-snap when the parent has multiple outgoing edges
    // (e.g. ifBlock → then/elseif/else label nodes, together → DO
    // labels). Snapping every child to the parent's center collapses
    // the branches into one column. Elk already laid them out
    // side-by-side; leave its placement alone.
    if ((outgoing.get(parent.id) || 0) > 1) continue;
    if (vertical) {
      const parentCenterX = parent.position.x + widthOf(parent) / 2;
      n.position = { ...n.position, x: parentCenterX - widthOf(n) / 2 };
    } else {
      const parentCenterY = parent.position.y + heightOf(parent) / 2;
      n.position = { ...n.position, y: parentCenterY - heightOf(n) / 2 };
    }
    byId.set(n.id, n);
  }

  // Merge-row pass: for nodes with multiple incoming edges (post-ifBlock
  // merges), elk's layering can place them at the median of their
  // parents' main-axis coordinates to minimize edge length. That puts
  // the merge target above one or more parents — and a smoothstep edge
  // from a parent's bottom handle to a target above it has to bend
  // back on itself ("up-down" detour). Push the merge target so it
  // sits at least `MIN_LAYER_GAP` past every parent's far edge.
  // 2× the regular between-layer spacing so the merge visually reads
  // as "all paths converge here" with breathing room.
  const MIN_LAYER_GAP = 88;
  for (const n of ordered) {
    const parents = incoming.get(n.id);
    if (!parents || parents.length < 2) continue;
    let maxFar = -Infinity;
    for (const pid of parents) {
      const parent = byId.get(pid);
      if (!parent) continue;
      const far = vertical
        ? parent.position.y + heightOf(parent)
        : parent.position.x + widthOf(parent);
      if (far > maxFar) maxFar = far;
    }
    if (!isFinite(maxFar)) continue;
    const desired = maxFar + MIN_LAYER_GAP;
    const cur = vertical ? n.position.y : n.position.x;
    if (cur >= desired) continue;
    const delta = desired - cur;
    // Shift the merge target AND every descendant by the same delta
    // so the rest of the chain keeps its normal between-layer spacing.
    // Without the subtree shift, elk's positions for downstream nodes
    // stay put while the merge moves down, collapsing the gap below
    // it.
    const stack: string[] = [n.id];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const node = byId.get(id);
      if (!node) continue;
      node.position = vertical
        ? { ...node.position, y: node.position.y + delta }
        : { ...node.position, x: node.position.x + delta };
      byId.set(id, node);
      const kids = childrenOf.get(id);
      if (kids) for (const k of kids) if (!seen.has(k)) stack.push(k);
    }
  }

  // Cluster-bg positioning. For each `ifClusterBg` declared by
  // useASTToFlow, find every laid-out node whose id starts with the
  // cluster prefix (the if-block's nodeKey) and compute their bounding
  // box. The bg node is placed at the top-left with width/height
  // covering the whole region, plus a small inset padding so the
  // border doesn't crash into the chips.
  const PAD = 14;
  const positionedBgs: Node[] = clusterBgNodes.map((bg) => {
    const clusterPrefix = (bg.data as { clusterPrefix?: string })?.clusterPrefix;
    if (!clusterPrefix) return bg;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of laidOut) {
      if (n.id !== clusterPrefix && !n.id.startsWith(`${clusterPrefix}-`)) continue;
      const x = n.position.x;
      const y = n.position.y;
      const w = widthOf(n);
      const h = heightOf(n);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x + w > maxX) maxX = x + w;
      if (y + h > maxY) maxY = y + h;
    }
    if (!isFinite(minX)) return bg;
    return {
      ...bg,
      position: { x: minX - PAD, y: minY - PAD },
      style: {
        ...(bg.style || {}),
        width: maxX - minX + PAD * 2,
        height: maxY - minY + PAD * 2,
      },
    };
  });

  return [...positionedBgs, ...laidOut];
}

/**
 * Hook that triggers auto-layout once nodes are measured by React Flow.
 * Call this inside a component that's wrapped with ReactFlowProvider.
 *
 * Layout fires on four events, all gated on `nodesInitialized`:
 *   - first measure (initial mount): runLayout({fit: true}), without the fit
 *     when the host kept a view
 *   - structural change (`nodeIdSignature` differs): runLayout({fit: false})
 *   - layout-mode flip (vertical ↔ horizontal): runLayout({fit: true})
 *   - external `forceLayoutSignal` increment (Auto Arrange / Recenter):
 *     runLayout({fit: true})
 *
 * `posDeltas` are the per-node `@pos dx dy` offsets read from the AST.
 * They are applied on top of elk's computed positions; the layered base
 * is exposed via `elkBaseRef` so the drag handler can compute the delta
 * a user introduced on a given drag.
 *
 * @param layoutMode         vertical or horizontal flow direction
 * @param posDeltas          per-node `@pos` deltas keyed by node id
 * @param nodeIdSignature    stable string built from current node ids;
 *                           change triggers a no-fit relayout
 * @param forceLayoutSignal  monotonically-increasing counter; any change
 *                           triggers a fit-view relayout. Use for menu
 *                           actions like Auto Arrange / Recenter.
 */
export function useLayoutNodes(
  layoutMode: 'horizontal' | 'vertical' = 'vertical',
  posDeltas: ElkBaseMap = {},
  nodeIdSignature: string = '',
  forceLayoutSignal: number = 0,
  /** Called after the first layout has fitted the view; `false` leaves the view as it is. */
  onFirstFit: (() => void) | false = false,
) {
  const nodesInitialized = useNodesInitialized();
  const { getNodes, getEdges, setNodes, setEdges, fitView } = useReactFlow();

  const hasLayouted = React.useRef(false);
  const isLayouting = React.useRef(false);
  const prevLayoutMode = React.useRef(layoutMode);
  const prevIdSignature = React.useRef(nodeIdSignature);
  const prevForceSignal = React.useRef(forceLayoutSignal);
  const prevNodesInitialized = React.useRef(nodesInitialized);
  const pendingStructuralRelayout = React.useRef(false);

  // Latest deltas + elk base, kept in refs so the async runLayout always
  // sees current values without needing to be in deps.
  const posDeltasRef = React.useRef(posDeltas);
  posDeltasRef.current = posDeltas;
  const elkBaseRef = React.useRef<ElkBaseMap>({});

  const onFirstFitRef = React.useRef(onFirstFit);
  onFirstFitRef.current = onFirstFit;

  const elkDirection = layoutMode === 'horizontal' ? 'RIGHT' : 'DOWN';

  const runLayout = useCallback(async (opts: { fit?: boolean; first?: boolean } = {}) => {
    if (isLayouting.current) return;
    isLayouting.current = true;
    const shouldFit = opts.fit !== false;

    try {
      const nodes = getNodes();
      const edges = getEdges();
      if (nodes.length === 0) return;

      const layoutedNodes = await getLayoutedNodes(nodes, edges, {
        'elk.direction': elkDirection,
      });

      // Capture elk's computed base for every node before applying deltas.
      // This map is the reference the drag handler subtracts from to
      // produce relative `@pos` values.
      const newBase: ElkBaseMap = {};
      for (const n of layoutedNodes) newBase[n.id] = { ...n.position };
      elkBaseRef.current = newBase;

      // final = base + delta
      const deltas = posDeltasRef.current;
      const finalNodes = layoutedNodes.map(n => {
        const d = deltas[n.id];
        if (!d) return n;
        return {
          ...n,
          position: { x: n.position.x + d.x, y: n.position.y + d.y },
        };
      });

      setNodes(finalNodes);
      // Re-set edges to force React Flow to recalculate paths
      // after handle positions change (Top/Bottom ↔ Left/Right)
      setEdges([...edges]);

      if (shouldFit) {
        // Wait a frame then fit view. Duration 0 = instant snap; the
        // earlier 200ms tween produced a noticeable pan animation each
        // time the user opened a tab inside code mode.
        requestAnimationFrame(async () => {
          await fitView({ padding: 0.3, maxZoom: 1.2, duration: 0 });
          if (opts.first && onFirstFitRef.current) onFirstFitRef.current();
        });
      }
    } finally {
      isLayouting.current = false;
    }
  }, [getNodes, getEdges, setNodes, setEdges, fitView, elkDirection]);

  // Structural change: queue a pending relayout. The actual run is
  // gated below on a nodesInitialized false→true transition so xyflow
  // has time to measure newly-added nodes — firing relayout in the
  // same render that the merge sync `setNodes`'d the new node would
  // see stale RF state (effect order: useLayoutNodes effects run
  // before InnerCanvas's merge effect) and elk would lay out the old
  // node set, leaving the new node at (0,0).
  useEffect(() => {
    if (prevIdSignature.current === nodeIdSignature) return;
    prevIdSignature.current = nodeIdSignature;
    if (hasLayouted.current) pendingStructuralRelayout.current = true;
  }, [nodeIdSignature]);

  // Layout-mode flip: doesn't add/remove nodes, so no measurement
  // wait is needed. Fire runLayout immediately.
  useEffect(() => {
    if (prevLayoutMode.current === layoutMode) return;
    prevLayoutMode.current = layoutMode;
    if (hasLayouted.current) runLayout({ fit: true });
  }, [layoutMode, runLayout]);

  // External force-layout signal (Auto Arrange / Recenter). No node
  // additions, so fire immediately like the layout-mode flip path.
  useEffect(() => {
    if (prevForceSignal.current === forceLayoutSignal) return;
    prevForceSignal.current = forceLayoutSignal;
    if (hasLayouted.current) runLayout({ fit: true });
  }, [forceLayoutSignal, runLayout]);

  // Initial layout + structural-change consumer. We only fire on a
  // false→true transition of `nodesInitialized`: that's the moment
  // xyflow's ResizeObserver finishes measuring every current node
  // (including any just added), so getNodes() inside runLayout sees
  // real `measured` widths/heights. Watching the transition (not just
  // `nodesInitialized === true`) is what makes structural relayouts
  // reliable — adding a node flips the value to false during measure,
  // and we consume the pending flag exactly when it flips back.
  useEffect(() => {
    const was = prevNodesInitialized.current;
    prevNodesInitialized.current = nodesInitialized;
    if (!nodesInitialized) return;

    if (!hasLayouted.current) {
      hasLayouted.current = true;
      runLayout({ fit: onFirstFitRef.current !== false, first: true });
      return;
    }
    // Only consume the structural flag on the false→true edge.
    if (!was && pendingStructuralRelayout.current) {
      pendingStructuralRelayout.current = false;
      runLayout({ fit: false });
    }
  }, [nodesInitialized, runLayout]);

  return { runLayout, elkBaseRef };
}
