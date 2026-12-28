/**
 * Hook to convert RobinPath AST into React Flow nodes and edges.
 * Returns raw nodes with position (0,0) — layout is handled by useLayoutNodes.
 *
 * This follows the official @xyflow/react pattern:
 * nodes start unmeasured → React Flow renders DOM → measures sizes →
 * useLayoutNodes runs elkjs with real dimensions → setNodes with positions.
 */

import { useMemo } from 'react';
import type { Node, Edge } from '@xyflow/react';
import type { ASTNode } from '../../types';

interface FlowData {
  nodes: Node[];
  edges: Edge[];
}

interface FlowDataInternal extends FlowData {
  /**
   * The set of keys that should serve as edge sources for whatever
   * statement comes after this body. Singular for a normal chain
   * (`[lastNodeKey]`), but plural when the body ended with an ifBlock
   * — in that case it holds one key per branch tail (so the next
   * statement renders as the merge point of all paths).
   */
  lastKeys: string[];
}

/**
 * Flatten AST into React Flow nodes and edges.
 * All nodes get position (0,0) — elkjs will compute actual positions.
 */
function astToFlowElements(
  ast: ASTNode[],
  parentKey: string = 'root',
): FlowDataInternal {
  const nodes: Node[] = [];
  const edges: Edge[] = [];

  // `define` (function declarations) and `onBlock` (event handlers) are
  // filtered out of the main canvas — both open in their own dedicated
  // tabs (func-* / event-*) via the navigator. Tab anchors
  // (`_isTabAnchor`) are exempt: they're the header node inside a func
  // or event tab and need to render even though their type is define /
  // onBlock.
  const filteredNodes = ast.filter(
    n =>
      n &&
      n.type &&
      ((n as any)._isTabAnchor === true ||
        (n.type !== 'define' && n.type !== 'onBlock'))
  );

  // Tab anchor — when the host prepends a tab parent (`_isTabAnchor`),
  // it owns the `parentKey` itself (no `${parentKey}-0` suffix), and
  // body iteration starts at 0. This keeps the React Flow node ids
  // aligned with the real AST nodeKeys (eg `root-0-0`, not `root-1`)
  // so insertions routed through `fromKey` land in the right body.
  const hasAnchor =
    filteredNodes.length > 0 &&
    (filteredNodes[0] as any)?._isTabAnchor === true;
  const anchorNode = hasAnchor ? filteredNodes[0] : null;
  const mainNodes = hasAnchor ? filteredNodes.slice(1) : filteredNodes;
  // The place of each node in the script's own list. The functions and events
  // left out above still count, else a step added after the last node lands
  // that many steps too early.
  const places = mainNodes.map((n) => ast.indexOf(n) - (hasAnchor ? 1 : 0));
  // `prevKeys` is the merge frontier: every key listed here will be a
  // source of an edge into the next node we render. Normally it holds
  // a single key (linear chain). After an ifBlock with branches, it
  // holds one key per branch tail so the next sibling renders as the
  // post-if merge point.
  let prevKeys: string[] = [];

  if (hasAnchor && anchorNode) {
    nodes.push({
      id: parentKey,
      type: 'astNode',
      position: { x: 0, y: 0 },
      data: { node: anchorNode, nodeKey: parentKey },
    });
    prevKeys = [parentKey];
  }

  // `end` commands are syntactic terminators (endif, endfor, etc.).
  // They're rendered for completeness but must not propagate forward
  // — the edge from the next statement should skip them.
  const isEndCommand = (n: ASTNode | undefined): boolean =>
    !!n && n.type === 'command' && (n as any).name === 'end';

  // Helper: push edges from every key in prevKeys → target.
  // Edges sourced from a phantom branch tail inherit `phantom: true`
  // so the host can hide them at render — they exist purely to keep
  // elk's empty-branch column connected to the post-ifBlock merge.
  const connectFromPrev = (target: string) => {
    for (const src of prevKeys) {
      const isPhantom = src.endsWith('-phantom');
      edges.push({
        id: `e-${src}-${target}`,
        source: src,
        target,
        type: 'smoothstep',
        ...(isPhantom ? { data: { phantom: true } } : {}),
      });
    }
  };

  // Bundle anything that visually reads as "set $x = value":
  //  - `command` nodes named `set` / `assign` (e.g. `set $x as 5`)
  //  - bare `assignment` nodes ($x = 5)
  //  - `shorthand` (some grammars emit a separate type for `$x = 5`)
  const isSetLike = (n: ASTNode | undefined): boolean => {
    if (!n) return false;
    if (n.type === 'command' && (n.name === 'set' || n.name === 'assign')) return true;
    if (n.type === 'assignment' || n.type === 'shorthand') return true;
    return false;
  };

  for (let index = 0; index < mainNodes.length; index++) {
    const node = mainNodes[index];
    // A block drawn whole in its own tab has the tab's place.
    const nodeKey: string = (node as any)._tabKey ?? `${parentKey}-${places[index]}`;

    if (node.type === 'comment') {
      // Skip comments
      continue;
    }

    // Bundle consecutive set/assign commands into a single
    // `setMultipleNode` for visual compaction. Comments between
    // bundled sets are tolerated (skipped). Decorators on the set
    // commands belong to those nodes and stay attached.
    if (isSetLike(node)) {
      const bundleIndices: number[] = [index];
      let j = index + 1;
      while (j < mainNodes.length) {
        const cur = mainNodes[j];
        if (cur?.type === 'comment') { j++; continue; }
        if (isSetLike(cur)) { bundleIndices.push(j); j++; continue; }
        break;
      }

      if (bundleIndices.length >= 2) {
        const bundleKey = `${parentKey}-${places[bundleIndices[0]]}-set-bundle`;
        const bundleChildren = bundleIndices.map((i) => mainNodes[i]);
        const bundleChildKeys = bundleIndices.map((i) => `${parentKey}-${places[i]}`);
        nodes.push({
          id: bundleKey,
          type: 'setMultipleNode',
          position: { x: 0, y: 0 },
          data: {
            // Synthetic ASTNode shape so the canvas's onNodeClick handler
            // (which guards on `data.node`) treats the bundle as
            // selectable. The custom NodeEditor branch keys off
            // `type === 'setMultipleBundle'` and reads `children` /
            // `childKeys` to render one accordion per assignment.
            node: {
              type: 'setMultipleBundle',
              children: bundleChildren,
              childKeys: bundleChildKeys,
            } as any,
            nodes: bundleChildren,
            nodeKeys: bundleChildKeys,
            nodeKey: bundleKey,
            count: bundleIndices.length,
          },
        });
        connectFromPrev(bundleKey);
        prevKeys = [bundleKey];
        index = bundleIndices[bundleIndices.length - 1];
        continue;
      }
    }

    if (node.type === 'ifBlock') {
      // Cluster background — sits behind every node in this if-block so
      // the whole region reads as one grouped container. Pushed FIRST
      // (before the if chip and branches) so it lands at the bottom of
      // React Flow's render z-order. Its position + width/height are
      // recomputed in useLayoutNodes from the bounding box of the
      // cluster members; here we just declare it.
      const clusterBgKey = `${nodeKey}-bg`;
      nodes.push({
        id: clusterBgKey,
        type: 'ifClusterBg',
        position: { x: 0, y: 0 },
        data: { clusterPrefix: nodeKey },
        draggable: false,
        selectable: false,
        zIndex: -1,
      });

      // Resolve the branches FIRST (before the pill) so a single-branch
      // `if` can put its condition on the pill itself instead of an
      // extra label node.
      //
      // Field-name reality: the parser emits the canonical
      // `condition / thenBranch (or body) / elseifBranches / elseBranch`
      // shape, but older serializations used `conditionExpr / body /
      // elseIfBranches / elseBody`. Resolve with the SAME fallback chain
      // the IfBlock editor uses (editors/ifBlock.tsx:200-211, verified
      // via rp.getAST round-trip). Reading only the legacy single names
      // here is what made a bare `if … then … endif` (canonical shape)
      // render as an empty pill with no condition and no body.
      const ifAny = node as unknown as Record<string, unknown>;
      const thenBody = (node.thenBranch ?? (ifAny.body as ASTNode[] | undefined)) as ASTNode[] | undefined;
      const elseifList = (node.elseifBranches ?? (ifAny.elseIfBranches as unknown[] | undefined)) as Array<{ condition?: unknown; body?: ASTNode[] }> | undefined;
      const elseBody = (node.elseBranch ?? (ifAny.elseBody as ASTNode[] | undefined)) as ASTNode[] | undefined;
      const condText = formatExpr(node.condition ?? node.conditionExpr);

      const branches: Array<{ label: string; body: ASTNode[]; branchKey: string }> = [];
      // An ifBlock always has a then-branch (the parser guarantees it);
      // emit it even when the body is empty so the `+` drop target shows.
      if (thenBody !== undefined) branches.push({ label: `if ${condText}`.trim(), body: thenBody || [], branchKey: `${nodeKey}-then` });
      if (Array.isArray(elseifList)) elseifList.forEach((b, i: number) => branches.push({ label: `elseif ${formatExpr(b.condition)}`.trim(), body: b.body || [], branchKey: `${nodeKey}-elseif-${i}` }));
      // Only emit an `else` branch when one actually exists. The parser
      // emits `elseBody: null` (not undefined) for a bare `if … endif`;
      // gating on Array.isArray (same test the IfBlock editor uses)
      // stops a spurious empty `else` lane from rendering.
      if (Array.isArray(elseBody)) branches.push({ label: 'else', body: elseBody, branchKey: `${nodeKey}-else` });

      // Single-branch `if` (no elseif/else): the pill itself carries the
      // condition and acts as the branch label, so we don't render a
      // second redundant `if <cond>` label box stacked under a bare
      // `if` pill. Multi-branch keeps the plain `if` header + one label
      // per branch (each branch needs its own column).
      // An empty one keeps its label, whose `+` adds the first step.
      const singleBranch = branches.length === 1 && branches[0].body.length > 0;

      // If-block renders as a compact pill (matches the branch-label
      // visual but with an icon) — not a full ast node card.
      nodes.push({
        id: nodeKey,
        type: 'ifBlockNode',
        position: { x: 0, y: 0 },
        data: { node, nodeKey, label: singleBranch ? branches[0].label : 'if' },
      });

      // Connect from previous
      connectFromPrev(nodeKey);

      // Tails feed the post-ifBlock merge: one entry per branch's last
      // statement (skipping `end`). If the script omits `else`, the
      // ifBlock cluster itself is a tail (the "skip the body" path) so
      // the next sibling reflects that control can bypass the if.
      //
      // Branch labels render as pseudo nodes — separate React Flow
      // nodes for layout purposes (so each branch gets its own
      // column) but `draggable: false` so the user can't tear them
      // away from their cluster.
      const branchTails: string[] = [];
      branches.forEach(branch => {
        const isEmpty = branch.body.length === 0;
        // Single-branch `if`: the pill IS the label — reuse its node id
        // as the branch anchor and skip the redundant label box + the
        // pill→label edge. Multi-branch: one label node per branch.
        const labelId = singleBranch ? nodeKey : `${branch.branchKey}-label`;
        if (!singleBranch) {
          nodes.push({
            id: labelId,
            type: 'branchLabelNode',
            position: { x: 0, y: 0 },
            data: {
              label: branch.label,
              branchKey: branch.branchKey,
              isEmpty,
            },
            draggable: false,
          });
          edges.push({ id: `e-${nodeKey}-${labelId}`, source: nodeKey, target: labelId, type: 'smoothstep' });
        }

        const body = astToFlowElements(branch.body, branch.branchKey);
        nodes.push(...body.nodes);
        edges.push(...body.edges);
        if (!isEmpty) {
          const firstBodyKey = `${branch.branchKey}-0`;
          if (body.nodes.some(n => n.id === firstBodyKey)) {
            edges.push({ id: `e-${labelId}-${firstBodyKey}`, source: labelId, target: firstBodyKey, type: 'smoothstep' });
          }
          branchTails.push(...body.lastKeys);
        } else {
          // Empty branch: push an invisible phantom that takes a full
          // astNode-sized footprint so elk reserves the column. The
          // phantom is the branch's tail, so the merge edge to the
          // next sibling stays in elk's topology (kept hidden at
          // render). When the user drops a node into the branch the
          // phantom disappears and a real chain takes over.
          const phantomId = `${branch.branchKey}-phantom`;
          nodes.push({
            id: phantomId,
            type: 'branchPhantomNode',
            position: { x: 0, y: 0 },
            data: { branchKey: branch.branchKey, phantom: true },
            draggable: false,
            selectable: false,
            style: { width: 276, height: 80 },
          });
          edges.push({
            id: `e-${labelId}-${phantomId}`,
            source: labelId,
            target: phantomId,
            type: 'smoothstep',
            data: { phantom: true },
          });
          branchTails.push(phantomId);
        }
      });

      // Explicit `endif` closing marker — gives the block a visible
      // bottom boundary so the user reads the structure as
      // "if … elseif … else … endif" instead of branches that just
      // dissolve into the next statement. All branch tails fan in
      // here, and the next sibling reads from endif alone — one
      // merge point per ifBlock keeps the post-block edge count
      // bounded regardless of how many branches there are.
      if (branches.length > 0) {
        const endKey = `${nodeKey}-end`;
        nodes.push({
          id: endKey,
          type: 'ifEndNode',
          position: { x: 0, y: 0 },
          data: { nodeKey: endKey, parentKey: nodeKey },
          draggable: false,
          selectable: false,
        });
        branchTails.forEach(tail => {
          // Phantom tails feed an empty branch column. Carry the
          // `phantom: true` data flag so the canvas hides this edge —
          // an empty branch shouldn't render a visible "flow" line all
          // the way down to endif; the `+` button under the branch
          // label is the only affordance the user needs.
          const isPhantomTail = tail.endsWith('-phantom');
          edges.push({
            id: `e-${tail}-${endKey}`,
            source: tail,
            target: endKey,
            type: 'smoothstep',
            ...(isPhantomTail ? { data: { phantom: true } } : {}),
          });
        });
        prevKeys = [endKey];
      } else {
        prevKeys = [nodeKey];
      }
      continue;
    }

    if (node.type === 'together') {
      nodes.push({ id: nodeKey, type: 'togetherNode', position: { x: 0, y: 0 }, data: { node, nodeKey, blockCount: node.blocks?.length || 0 } });
      connectFromPrev(nodeKey);

      if (node.blocks) {
        node.blocks.forEach((doBlock: any, i: number) => {
          const doKey = `${nodeKey}-do-${i}`;
          const doLabelId = `${doKey}-label`;
          nodes.push({ id: doLabelId, type: 'doLabelNode', position: { x: 0, y: 0 }, data: { label: `DO ${i + 1}`, doKey } });
          edges.push({ id: `e-${nodeKey}-${doLabelId}`, source: nodeKey, target: doLabelId, type: 'smoothstep' });

          if (doBlock.body) {
            const body = astToFlowElements(doBlock.body, doKey);
            nodes.push(...body.nodes);
            edges.push(...body.edges);
            if (doBlock.body.length > 0) {
              const firstBodyKey = `${doKey}-0`;
              if (body.nodes.some(n => n.id === firstBodyKey)) {
                edges.push({ id: `e-${doLabelId}-${firstBodyKey}`, source: doLabelId, target: firstBodyKey, type: 'smoothstep' });
              }
            }
          }
        });
      }

      prevKeys = [nodeKey];
      continue;
    }

    // Event handler — render the trigger header as an astNode (its label
    // and icon are already wired in nodeUtils.tsx for type "onBlock") and
    // expand the body inline below it. Mirrors the forLoop body pattern
    // so events read as "trigger fires → these steps run".
    if (node.type === 'onBlock') {
      nodes.push({ id: nodeKey, type: 'astNode', position: { x: 0, y: 0 }, data: { node, nodeKey } });
      connectFromPrev(nodeKey);

      if (node.body?.length) {
        const body = astToFlowElements(node.body, nodeKey);
        nodes.push(...body.nodes);
        edges.push(...body.edges);
        const firstBodyKey = `${nodeKey}-0`;
        if (body.nodes.some(n => n.id === firstBodyKey)) {
          edges.push({ id: `e-${nodeKey}-${firstBodyKey}`, source: nodeKey, target: firstBodyKey, type: 'smoothstep' });
        }
      }

      prevKeys = [nodeKey];
      continue;
    }

    // Skip internal assignment commands (_expr, _var, etc.)
    if (node.type === 'assignment' && node.command?.name?.startsWith('_expr')) {
      // Still create the node but without the child
    }

    // Regular node
    nodes.push({
      id: nodeKey,
      type: 'astNode',
      position: { x: 0, y: 0 },
      data: { node, nodeKey },
    });

    // Connect from previous
    connectFromPrev(nodeKey);

    // ForLoop body is intentionally NOT inlined here — the loop reads
    // as a single parent node in the main canvas and the body opens in
    // its own tab via double-click (mirrors def / do / node).

    // Don't propagate `end` commands forward — they're terminators.
    // Keep the prior frontier so the next sibling sees the real last
    // action (eg the last log inside an `if` body).
    if (!isEndCommand(node)) {
      prevKeys = [nodeKey];
    }
  }

  return { nodes, edges, lastKeys: prevKeys };
}

function formatExpr(expr: any): string {
  if (!expr) return '';
  if (typeof expr === 'string') return expr;
  // RobinPath stores conditions/sub-expressions as `{ type:'subexpr',
  // code:'$x >= 500' }` (see nodeShape/ifBlock.ts getCondition). Without
  // this case the if/elseif condition label rendered empty even though
  // the branch body was present.
  if (typeof expr.code === 'string') return expr.code;
  // The RobinPath parser emits binary conditions as
  // `{ type:'expression', operator, left, right }` and identifiers as
  // `{ type:'variable', name }` — handle those alongside the older
  // binaryExpr/var shapes so `if`/`elseif` condition labels aren't blank.
  if (expr.type === 'expression' || expr.type === 'binaryExpr' || expr.type === 'binary') {
    return `${formatExpr(expr.left)} ${expr.operator || ''} ${formatExpr(expr.right)}`.trim();
  }
  if (expr.type === 'variable' || expr.type === 'var') return `$${expr.name || ''}`;
  if (expr.type === 'string') return `"${expr.value ?? ''}"`;
  if (expr.type === 'number') return String(expr.value ?? '');
  if (expr.name) return `$${expr.name}`;
  if (expr.value !== undefined) return String(expr.value);
  return '';
}

/**
 * Hook: converts AST to React Flow nodes/edges (no positions — layout is separate).
 */
export function useASTToFlow(
  ast: ASTNode[],
  eventAST?: ASTNode[],
  rootKey: string = 'root',
): FlowData {
  return useMemo(() => {
    if (!ast || ast.length === 0) return { nodes: [], edges: [] };
    const result = astToFlowElements(ast, rootKey);
    return { nodes: result.nodes, edges: result.edges };
  }, [ast, rootKey]);
}
