import React, { useMemo } from "react";
import { useAtomValue } from "jotai";
import { selectAtom } from "../../../shims/jotai-utils";
import { VscLayers } from "react-icons/vsc";
import type { ASTNode } from "../types";
import {
  formatValue,
  getNodeLabel,
  getNodeDetails,
  formatExpr,
  getNodeIcon,
  getNodeTypeLabel,
} from "../utils/nodeUtils";
import { OnBlockNode } from "./OnBlockNode";
import { ThinkBlockNode } from "./ThinkBlockNode";
import {
  selectedNodeKeyAtom,
  selectedNodeKeysAtom,
  expandedNodesAtom,
  tabsAtom,
  onToggleNodeAtom,
  onSetActiveTabAtom,
  onNodeClickAtom,
  onNodeDoubleClickAtom,
  onNodeContextMenuAtom,
  nodeFlowStateAtom,
  onNodeDragStartAtom,
  onNodeDragOverAtom,
  onNodeDropAtom,
  onNodeDragEndAtom,
  dropTargetAtom,
} from "../atoms";
import { FiPlus } from "react-icons/fi";

interface NodeRendererProps {
  node: ASTNode;
  nodeKey: string;
  depth: number;
  parentKey: string;
  isExpandable: boolean;
  connectedTo?: string[]; // Array of node keys this node connects to
  renderNode: (
    node: ASTNode,
    index: number,
    depth: number,
    parentKey: string,
    parentCollection?: ASTNode[]
  ) => React.ReactNode;
}

export const NodeRenderer = React.memo(
  function NodeRenderer({
    node,
    nodeKey,
    depth,
    parentKey,
    isExpandable,
    connectedTo = [],
    renderNode,
  }: NodeRendererProps) {
    // Use selectAtom to only subscribe to relevant changes for this specific node
    // This prevents re-rendering ALL nodes when selectedNodeKey or expandedNodes changes
    const isSelectedAtom = useMemo(
      () => selectAtom(selectedNodeKeyAtom, (key) => key === nodeKey),
      [nodeKey]
    );
    const isExpandedAtom = useMemo(
      () => selectAtom(expandedNodesAtom, (set) => set.has(nodeKey)),
      [nodeKey]
    );
    const isMultiSelectedAtom = useMemo(
      () => selectAtom(selectedNodeKeysAtom, (keys) => keys.includes(nodeKey)),
      [nodeKey]
    );

    const isSelected = useAtomValue(isSelectedAtom);
    const isExpanded = useAtomValue(isExpandedAtom);
    const isMultiSelected = useAtomValue(isMultiSelectedAtom);
    const tabs = useAtomValue(tabsAtom);

    // Flow execution state for this node.
    // Resolution order:
    // 1. Direct match in flow state map
    // 2. Walk up ancestor keys (branch children inherit from if-block)
    // 3. For sequential nodes (root-N): if a later sibling is done/running,
    //    this node must have executed too → mark as done
    const flowStateSelector = useMemo(
      () => selectAtom(nodeFlowStateAtom, (map) => {
        if (map.size === 0) return undefined;
        const direct = map.get(nodeKey);
        if (direct) return direct;

        const parts = nodeKey.split('-');

        // Walk up ancestor keys — inherit ONLY terminal states.
        // Inheriting `running` from a parent makes every unstarted
        // child of a still-executing block flash a spinner; only the
        // currently executing child should show running.
        for (let i = parts.length - 1; i >= 1; i--) {
          const parentKey = parts.slice(0, i).join('-');
          const parentState = map.get(parentKey);
          if (parentState && parentState.status !== 'running') return parentState;
        }

        // For sequential nodes like "root-4": if a later sibling has
        // already completed, this earlier node must have executed too.
        // Only `done` infers backwards — `running` does not (a later
        // sibling running could mean an out-of-order partial run).
        if (parts.length === 2) {
          const prefix = parts[0]; // "root"
          const idx = parseInt(parts[1], 10);
          if (!isNaN(idx)) {
            for (const [key, state] of map) {
              if (!key.startsWith(`${prefix}-`)) continue;
              const sibParts = key.split('-');
              if (sibParts.length >= 2) {
                const sibIdx = parseInt(sibParts[1], 10);
                if (!isNaN(sibIdx) && sibIdx > idx && state.status === 'done') {
                  return { status: 'done' as const };
                }
              }
            }
          }
        }

        return undefined;
      }),
      [nodeKey]
    );
    const flowState = useAtomValue(flowStateSelector);

    // Check if block is disabled (@when false)
    const isBlockDisabled = useMemo(() => {
      return node.decorators?.some((d: any) => d.name === 'when' && d.args?.[0]?.value === false) || false;
    }, [node.decorators]);

    // Get callbacks from atoms
    const onToggleNode = useAtomValue(onToggleNodeAtom);
    const onSetActiveTab = useAtomValue(onSetActiveTabAtom);
    const onNodeClick = useAtomValue(onNodeClickAtom);
    const onNodeDoubleClick = useAtomValue(onNodeDoubleClickAtom);
    const onNodeContextMenu = useAtomValue(onNodeContextMenuAtom);
    // Drag-to-reorder
    const onDragStart = useAtomValue(onNodeDragStartAtom);
    const onDragOver = useAtomValue(onNodeDragOverAtom);
    const onDrop = useAtomValue(onNodeDropAtom);
    const onDragEnd = useAtomValue(onNodeDragEndAtom);
    const currentDropTarget = useAtomValue(dropTargetAtom);
    // Track mouse down position to detect panning vs clicking
    const mouseDownRef = React.useRef<{
      x: number;
      y: number;
      time: number;
    } | null>(null);
    const MOUSE_MOVE_THRESHOLD = 5; // pixels
    const CLICK_TIME_THRESHOLD = 300; // milliseconds

    const handleMouseDown = (e: React.MouseEvent) => {
      mouseDownRef.current = {
        x: e.clientX,
        y: e.clientY,
        time: Date.now(),
      };
    };

    const handleMouseUp = (e: React.MouseEvent, onClickHandler: (e: React.MouseEvent) => void) => {
      if (!mouseDownRef.current) {
        onClickHandler(e);
        return;
      }

      const deltaX = Math.abs(e.clientX - mouseDownRef.current.x);
      const deltaY = Math.abs(e.clientY - mouseDownRef.current.y);
      const deltaTime = Date.now() - mouseDownRef.current.time;
      const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

      // Only trigger click if mouse didn't move much and it was a quick click
      if (distance < MOUSE_MOVE_THRESHOLD && deltaTime < CLICK_TIME_THRESHOLD) {
        onClickHandler(e);
      }

      mouseDownRef.current = null;
    };

    // Check if assignment is a simple variable-to-variable assignment (should not render command as child)
    const isSimpleVarAssignment =
      node.type === "assignment" &&
      node.command &&
      node.command.type === "command" &&
      node.command.name === "_var" &&
      node.command.args &&
      node.command.args.length === 1 &&
      node.command.args[0].type === "var";

    // Check if assignment has an internal command (_array, _object, _literal, _expr) that should not render as child
    const isLiteralAssignment =
      node.type === "assignment" &&
      node.command &&
      node.command.type === "command" &&
      (node.command.name === "_array" || node.command.name === "_object" || node.command.name === "_literal" || node.command.name === "_expr");

    const hasChildren =
      (node.type === "ifBlock" &&
        (node.thenBranch || node.elseBranch || node.elseifBranches)) ||
      (node.type === "together" && node.blocks && node.blocks.length > 0) ||
      (node.type === "define" && node.body) ||
      (node.type === "forLoop" && node.body) ||
      (node.type === "onBlock" && node.body) ||
      (node.type === "assignment" && node.command && !isSimpleVarAssignment && !isLiteralAssignment) ||
      (node.type === "inlineIf" && node.command);

    const isIfBlock = node.type === "ifBlock";
    const isTogether = node.type === "together";
    const isOnBlock = node.type === "onBlock";
    const isThink = node.type === "think";
    const isEndNode = node.type === "command" && node.name === "end";

    const handleNodeBoxClick = (e: React.MouseEvent) => {
      // Don't trigger if clicking on expand button or other interactive elements
      // This check is done in the mouse handlers
      if (onNodeClick) {
        onNodeClick(node, nodeKey, e);
      }
    };

    const handleContextMenu = (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (onNodeContextMenu) {
        onNodeContextMenu(e, node, nodeKey);
      }
    };

    const handleNodeBoxDoubleClick = (e: React.MouseEvent) => {
      // Don't trigger if clicking on expand button or other interactive elements
      if ((e.target as HTMLElement).closest("button")) {
        return;
      }
      if (onNodeDoubleClick) {
        onNodeDoubleClick(node, nodeKey);
      }
    };

    const handleNodeBoxMouseDown = (e: React.MouseEvent) => {
      // Don't track if clicking on expand button or other interactive elements
      if ((e.target as HTMLElement).closest("button")) {
        return;
      }
      handleMouseDown(e);
    };

    const handleNodeBoxMouseUp = (e: React.MouseEvent) => {
      // Don't trigger for right-clicks (button=2) - let context menu handle those
      if (e.button !== 0) {
        mouseDownRef.current = null;
        return;
      }
      // Don't trigger if clicking on expand button or other interactive elements
      if ((e.target as HTMLElement).closest("button")) {
        mouseDownRef.current = null;
        return;
      }
      // Don't trigger if clicking on a child node (let child nodes handle their own clicks)
      if (
        (e.target as HTMLElement).closest(".comp-rp-ast-node") !==
        e.currentTarget.closest(".comp-rp-ast-node")
      ) {
        mouseDownRef.current = null;
        return;
      }
      handleMouseUp(e, handleNodeBoxClick);
    };

    // Special rendering for comments
    if (node.type === "comment") {
      const handleCommentClick = (e: React.MouseEvent) => {
        if (onNodeClick) {
          onNodeClick(node, nodeKey, e);
        }
      };

      const connectedToAttr =
        connectedTo.length > 0 ? connectedTo.join(",") : "";
      return (
        <div
          key={nodeKey}
          data-node-key={nodeKey}
          data-connected-to={connectedToAttr}
          className={`comp-rp-ast-node comp-rp-ast-comment ${
            isSelected ? "comp-rp-ast-node--selected" : ""
          } ${isMultiSelected ? "comp-rp-ast-node--multi-selected" : ""}`}
          onContextMenu={handleContextMenu}
        >
          <div className="comp-rp-ast-node__wrapper">
            <div
              className={`comp-rp-ast-node__box u-cursor-pointer ${
                isSelected ? "comp-rp-ast-node__box--selected" : ""
              }`}
              onMouseDown={handleMouseDown}
              onMouseUp={(e) => { if (e.button === 0) handleMouseUp(e, handleCommentClick); }}
            >
              <div className="comp-rp-ast-node__title-bar node-type-comment">
                <div className="u-flex-center u-flex-1">
                  <span className="comp-rp-ast-node__type-icon">
                    {getNodeIcon(node.type, node)}
                  </span>
                </div>

                <div className="u-flex-center">
                  <span className="comp-rp-ast-node__type-label">
                    {getNodeTypeLabel(node.type)}
                  </span>
                </div>
              </div>

              <div className="comp-rp-ast-node__content-padding">
                {node.comments &&
                  Array.isArray(node.comments) &&
                  node.comments.length > 0 && (
                    <div className="comp-rp-ast-node__details">
                      <div className="comp-rp-ast-comment__text">
                        {(node.comments as Array<{ text?: string }>).map(
                          (comment, index: number) => {
                            const commentText = comment.text || "";
                            const lines = commentText.split("\n");
                            const maxLines = 3;
                            const displayLines = lines.slice(0, maxLines);
                            const hasMore = lines.length > maxLines;

                            return (
                              <div key={index}>
                                {displayLines.map(
                                  (line: string, lineIndex: number) => (
                                    <div key={lineIndex}>{line}</div>
                                  )
                                )}
                                {hasMore && <div>...</div>}
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Special rendering for onBlock - event handler with special styling
    if (isOnBlock) {
      return (
        <OnBlockNode
          node={node}
          nodeKey={nodeKey}
          connectedTo={connectedTo}
          renderNode={renderNode}
          depth={depth}
        />
      );
    }

    // Special rendering for think - AI reasoning block
    if (isThink) {
      return (
        <ThinkBlockNode
          node={node}
          nodeKey={nodeKey}
          connectedTo={connectedTo}
          renderNode={renderNode}
          depth={depth}
        />
      );
    }

    // Special rendering for together - group layout with do blocks
    if (isTogether) {
      const handleTogetherClick = (e: React.MouseEvent) => {
        if (onNodeClick) {
          onNodeClick(node, nodeKey, e);
        }
      };

      const handleTogetherMouseDown = (e: React.MouseEvent) => {
        // Don't track if clicking on expand button or other interactive elements
        if ((e.target as HTMLElement).closest("button")) {
          return;
        }
        handleMouseDown(e);
      };

      const handleTogetherMouseUp = (e: React.MouseEvent) => {
        // Don't trigger for right-clicks (button=2) - let context menu handle those
        if (e.button !== 0) {
          mouseDownRef.current = null;
          return;
        }
        // Don't trigger if clicking on expand button or other interactive elements
        if ((e.target as HTMLElement).closest("button")) {
          mouseDownRef.current = null;
          return;
        }
        // Don't trigger if clicking on a child node (let child nodes handle their own clicks)
        const clickedElement = e.target as HTMLElement;
        const clickedNode = clickedElement.closest("[data-node-key]");
        const currentNode = e.currentTarget;

        // If we clicked on a different node that's inside this together, don't trigger
        if (
          clickedNode &&
          clickedNode !== currentNode &&
          currentNode.contains(clickedNode)
        ) {
          mouseDownRef.current = null;
          return;
        }

        // If clicking inside block content that contains child nodes, don't trigger
        const blockContent = clickedElement.closest(
          ".comp-rp-ast-together-block__content"
        );
        if (blockContent) {
          const childNodeInBlock =
            blockContent.querySelector("[data-node-key]");
          if (
            childNodeInBlock &&
            (childNodeInBlock.contains(clickedElement) ||
              clickedElement === childNodeInBlock)
          ) {
            mouseDownRef.current = null;
            return;
          }
        }

        handleMouseUp(e, handleTogetherClick);
      };

      const connectedToAttr =
        connectedTo.length > 0 ? connectedTo.join(",") : "";

      // Derive together execution state from children
      const allFlowStateT = useAtomValue(nodeFlowStateAtom);
      const togetherDerived = useMemo(() => {
        const own = allFlowStateT.get(nodeKey);
        if (own?.status === 'done' || own?.status === 'error') return own;

        const childStates: Array<import('../atoms/execution').NodeExecutionState> = [];
        allFlowStateT.forEach((state, key) => {
          if (key.startsWith(`${nodeKey}-`) && key !== nodeKey) {
            childStates.push(state);
          }
        });
        if (childStates.length === 0) return own || null;

        const hasRunning = childStates.some(c => c.status === 'running');
        const hasError = childStates.some(c => c.status === 'error');
        const hasDone = childStates.some(c => c.status === 'done');

        if (hasRunning) return { status: 'running' as const };
        if (hasError) return { status: 'error' as const };
        if (hasDone) return { status: 'done' as const };
        return own || null;
      }, [allFlowStateT, nodeKey]);

      const togetherFlowClass = togetherDerived?.status ? ` node-flow-${togetherDerived.status}` : "";

      return (
        <div
          key={nodeKey}
          data-node-key={nodeKey}
          data-connected-to={connectedToAttr}
          className={`comp-rp-ast-node comp-rp-ast-together-cluster u-cursor-pointer ${
            isSelected ? "comp-rp-ast-node--selected" : ""
          } ${isMultiSelected ? "comp-rp-ast-node--multi-selected" : ""}${togetherFlowClass}`}
          onMouseDown={handleTogetherMouseDown}
          onMouseUp={handleTogetherMouseUp}
          onContextMenu={handleContextMenu}
        >
          <div className="comp-rp-ast-together-blocks">
            {node.blocks &&
              node.blocks.length > 0 &&
              node.blocks.map((doBlock: any, i: number) => (
                <div key={`do-${i}`} className="comp-rp-ast-together-block">
                  <div className="comp-rp-ast-together-block__label-wrapper">
                    <div className="comp-rp-ast-together-block__label u-flex-center u-justify-center">
                      <VscLayers className="u-icon-lg" />
                      DO {i + 1}
                    </div>
                  </div>
                  <div className="comp-rp-ast-together-block__content">
                    {doBlock.body &&
                      doBlock.body.map((child: ASTNode, j: number) =>
                        renderNode(
                          child,
                          j,
                          depth + 1,
                          `${nodeKey}-do-${i}`,
                          doBlock.body
                        )
                      )}
                  </div>
                </div>
              ))}
          </div>

          {/* Together execution status — below DO blocks */}
          {togetherDerived && togetherDerived.status !== 'idle' && togetherDerived.status !== 'running' && (
            <div className={`comp-rp-together-execution comp-rp-together-execution__${togetherDerived.status}`}>
              {togetherDerived.status === 'done' && (
                <div className="comp-rp-together-execution__bar">
                  <div className="comp-rp-together-execution__status">
                    <span className="comp-rp-node__check">
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                        <path d="M2 5.5L4 7.5L8 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </span>
                    <span>{node.blocks?.length || 0} parallel tasks completed</span>
                  </div>
                </div>
              )}
              {togetherDerived.status === 'error' && (
                <div className="comp-rp-together-execution__bar">
                  <div className="comp-rp-together-execution__status">
                    <span className="comp-rp-node__error-icon">
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                        <path d="M3 3L7 7M7 3L3 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                      </svg>
                    </span>
                    <span>Parallel execution failed</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Cluster exit anchor — single clean line to next node */}
          {(() => {
            const exitTargets = connectedTo.filter(k => !k.startsWith(`${nodeKey}-`));
            if (exitTargets.length === 0) return null;
            return (
              <div
                data-node-key={`${nodeKey}-cluster-exit`}
                data-connected-to={exitTargets.join(",")}
                className="comp-rp-cluster__exit-anchor"
              />
            );
          })()}
        </div>
      );
    }

    // Special rendering for ifBlock - cluster layout
    if (isIfBlock) {
      // Count the number of branches
      let branchCount = 0;
      if (node.thenBranch && node.thenBranch.length > 0) branchCount++;
      if (node.elseifBranches) branchCount += node.elseifBranches.length;
      if (node.elseBranch && node.elseBranch.length > 0) branchCount++;

      const isSingleBranch = branchCount === 1;

      const handleIfBlockClick = (e: React.MouseEvent) => {
        if (onNodeClick) {
          onNodeClick(node, nodeKey, e);
        }
      };

      const handleIfBlockMouseDown = (e: React.MouseEvent) => {
        // Don't track if clicking on expand button or other interactive elements
        if ((e.target as HTMLElement).closest("button")) {
          return;
        }
        handleMouseDown(e);
      };

      const handleIfBlockMouseUp = (e: React.MouseEvent) => {
        // Don't trigger for right-clicks (button=2) - let context menu handle those
        if (e.button !== 0) {
          mouseDownRef.current = null;
          return;
        }
        // Don't trigger if clicking on expand button or other interactive elements
        if ((e.target as HTMLElement).closest("button")) {
          mouseDownRef.current = null;
          return;
        }
        // Don't trigger if clicking on a child node (let child nodes handle their own clicks)
        const clickedElement = e.target as HTMLElement;
        const clickedNode = clickedElement.closest("[data-node-key]");
        const currentNode = e.currentTarget;

        // If we clicked on a different node that's inside this ifBlock, don't trigger
        // This allows child nodes to handle their own clicks
        if (
          clickedNode &&
          clickedNode !== currentNode &&
          currentNode.contains(clickedNode)
        ) {
          mouseDownRef.current = null;
          return;
        }

        // If clicking inside branch content that contains child nodes, don't trigger
        const branchContent = clickedElement.closest(
          ".comp-rp-ast-branch__content"
        );
        if (branchContent) {
          const childNodeInBranch =
            branchContent.querySelector("[data-node-key]");
          if (
            childNodeInBranch &&
            (childNodeInBranch.contains(clickedElement) ||
              clickedElement === childNodeInBranch)
          ) {
            mouseDownRef.current = null;
            return;
          }
        }

        handleMouseUp(e, handleIfBlockClick);
      };

      const connectedToAttr =
        connectedTo.length > 0 ? connectedTo.join(",") : "";

      // Derive if-block execution state from children in the flow state map
      const allFlowState = useAtomValue(nodeFlowStateAtom);
      const ifDerivedState = useMemo(() => {
        const own = allFlowState.get(nodeKey);
        if (own?.status === 'done' || own?.status === 'error') return own;
        // If branch was taken, the condition is resolved — treat as done
        if (own?.branch) return { ...own, status: 'done' as const };

        // Derive from children: look for any child key that starts with this nodeKey
        const childStates: Array<{ key: string; state: import('../atoms/execution').NodeExecutionState }> = [];
        allFlowState.forEach((state, key) => {
          if (key.startsWith(`${nodeKey}-`) && key !== nodeKey) {
            childStates.push({ key, state });
          }
        });

        if (childStates.length === 0) return own || null;

        const hasRunning = childStates.some(c => c.state.status === 'running');
        const hasDone = childStates.some(c => c.state.status === 'done');
        const hasError = childStates.some(c => c.state.status === 'error');
        const takenBranch = own?.branch || childStates.find(c => c.state.branch)?.state.branch;

        if (hasRunning) return { status: 'running' as const, branch: takenBranch };
        if (hasError) return { status: 'error' as const, error: childStates.find(c => c.state.status === 'error')?.state.error };
        if (hasDone) return { status: 'done' as const, branch: takenBranch };

        // If own is running but no children have any state, check if the
        // overall execution might be done (stale running state)
        if (own?.status === 'running') {
          // Check if any node in the whole map is still running
          let anyRunning = false;
          allFlowState.forEach((s) => { if (s.status === 'running') anyRunning = true; });
          if (!anyRunning) return { status: 'done' as const, branch: own.branch };
        }

        return own || null;
      }, [allFlowState, nodeKey]);

      const ifFlowClass = ifDerivedState?.status ? ` node-flow-${ifDerivedState.status}` : "";

      return (
        <div
          key={nodeKey}
          data-node-key={nodeKey}
          data-connected-to={connectedToAttr}
          className={`comp-rp-ast-node comp-rp-ast-if-cluster u-cursor-pointer ${
            isSelected ? "comp-rp-ast-node--selected" : ""
          } ${isMultiSelected ? "comp-rp-ast-node--multi-selected" : ""}${ifFlowClass}`}
          onMouseDown={handleIfBlockMouseDown}
          onMouseUp={handleIfBlockMouseUp}
          onContextMenu={handleContextMenu}
        >
          {/* If-block execution status — derived from children */}
          {ifDerivedState && ifDerivedState.status !== 'idle' && (
            <div className={`comp-rp-cluster-execution comp-rp-cluster-execution--${ifDerivedState.status}`}>
              {ifDerivedState.status === 'running' && (
                <>
                  <div className="comp-rp-together-execution__stripe" />
                  <div className="comp-rp-together-execution__bar">
                    <div className="comp-rp-together-execution__status">
                      <span className="comp-rp-node__spinner" />
                      <span>Evaluating condition</span>
                    </div>
                  </div>
                </>
              )}
              {ifDerivedState.status === 'done' && (
                <div className="comp-rp-together-execution__bar">
                  <div className="comp-rp-together-execution__status">
                    <span className="comp-rp-node__check">
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                        <path d="M2 5.5L4 7.5L8 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </span>
                    <span>{ifDerivedState.branch ? `Branch: ${ifDerivedState.branch}` : 'Completed'}</span>
                  </div>
                </div>
              )}
              {ifDerivedState.status === 'error' && (
                <div className="comp-rp-together-execution__bar">
                  <div className="comp-rp-together-execution__status">
                    <span className="comp-rp-node__error-icon">
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                        <path d="M3 3L7 7M7 3L3 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                      </svg>
                    </span>
                    <span>Condition failed</span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div
            className={`comp-rp-ast-if-branches${
              isSingleBranch ? " single-if-node" : ""
            }`}
          >
            {node.thenBranch && node.thenBranch.length > 0 && (
              <div className="comp-rp-ast-branch">
                <div className="comp-rp-ast-branch__label-wrapper">
                  <div className="comp-rp-ast-branch__label comp-rp-ast-branch--then">
                    if {formatExpr(node.conditionExpr)}
                  </div>
                </div>
                <div className="comp-rp-ast-branch__content">
                  {node.thenBranch.map((child: ASTNode, i: number) =>
                    renderNode(
                      child,
                      i,
                      depth + 1,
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
                  <div className="comp-rp-ast-branch__label-wrapper">
                    <div className="comp-rp-ast-branch__label comp-rp-ast-branch--elseif">
                      elseif {formatExpr(branch.condition)}
                    </div>
                  </div>
                  <div className="comp-rp-ast-branch__content">
                    {branch.body.map((child: ASTNode, j: number) =>
                      renderNode(
                        child,
                        j,
                        depth + 1,
                        `${nodeKey}-elseif-${i}`,
                        branch.body
                      )
                    )}
                  </div>
                </div>
              ))}
            {node.elseBranch && node.elseBranch.length > 0 && (
              <div className="comp-rp-ast-branch">
                <div className="comp-rp-ast-branch__label-wrapper">
                  <div className="comp-rp-ast-branch__label comp-rp-ast-branch--else">
                    else
                  </div>
                </div>
                <div className="comp-rp-ast-branch__content">
                  {node.elseBranch.map((child: ASTNode, i: number) =>
                    renderNode(
                      child,
                      i,
                      depth + 1,
                      `${nodeKey}-else`,
                      node.elseBranch
                    )
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Cluster exit anchor — single clean line to next node */}
          {(() => {
            const exitTargets = connectedTo.filter(k => !k.startsWith(`${nodeKey}-`));
            if (exitTargets.length === 0) return null;
            return (
              <div
                data-node-key={`${nodeKey}-cluster-exit`}
                data-connected-to={exitTargets.join(",")}
                className="comp-rp-cluster__exit-anchor"
              />
            );
          })()}
        </div>
      );
    }

    const connectedToAttr = connectedTo.length > 0 ? connectedTo.join(",") : "";
    const hasIncoming = depth > 0 || nodeKey !== "main-0"; // not the very first node
    const hasOutgoing = connectedTo.length > 0;

    return (
      <div
        key={nodeKey}
        data-node-key={nodeKey}
        data-connected-to={connectedToAttr}
        className={`comp-rp-ast-node ${
          isSelected ? "comp-rp-ast-node--selected" : ""
        } ${isMultiSelected ? "comp-rp-ast-node--multi-selected" : ""} ${isEndNode ? "node-type-end" : ""}${flowState?.status ? ` node-flow-${flowState.status}` : ""}${isBlockDisabled ? " node-disabled" : ""}`}
        onContextMenu={handleContextMenu}
      >
        {/* Connection ports — FigJam style */}
        {hasIncoming && <div className="comp-rp-port comp-rp-port--top" />}
        {hasOutgoing && <div className="comp-rp-port comp-rp-port--bottom" />}

        <div className="comp-rp-ast-node__wrapper">
          <div
            className={`comp-rp-ast-node__box ${
              isSelected ? "comp-rp-ast-node__box--selected" : ""
            }`}
            onMouseDown={handleNodeBoxMouseDown}
            onMouseUp={handleNodeBoxMouseUp}
            onDoubleClick={handleNodeBoxDoubleClick}
          >
            <div
              className={`comp-rp-ast-node__title-bar node-type-${node.type}`}
            >
              <div className="u-flex-center u-flex-1">
                <span className="comp-rp-ast-node__type-icon">
                  {getNodeIcon(node.type, node)}
                </span>
                <span className="comp-rp-ast-node__label comp-rp-ast-node__label--small">
                  {getNodeLabel(node)}
                </span>
              </div>

              <div className="u-flex-center">
                <span className="comp-rp-ast-node__type-label">
                  {getNodeTypeLabel(node.type)}
                </span>
                {isExpandable && (
                  <button
                    className={`comp-rp-ast-node__expand comp-rp-ast-node__expand-button ${
                      isExpanded ? "comp-rp-ast-node__tab-icon" : ""
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isExpanded) {
                        const tab = tabs.find((t) => t.nodeKey === nodeKey);
                        if (tab && onSetActiveTab) {
                          onSetActiveTab(tab.id);
                        }
                      } else {
                        if (onToggleNode) {
                          onToggleNode(nodeKey, node);
                        }
                      }
                    }}
                    aria-label={isExpanded ? "Switch to tab" : "Expand"}
                  >
                    {isExpanded ? (
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        className="comp-rp-ast-tab-icon-svg"
                      >
                        <path
                          d="M2 3C2 2.44772 2.44772 2 3 2H6.58579C6.851 2 7.10536 2.10536 7.29289 2.29289L8.70711 3.70711C8.89464 3.89464 9.149 4 9.41421 4H13C13.5523 4 14 4.44772 14 5V13C14 13.5523 13.5523 14 13 14H3C2.44772 14 2 13.5523 2 13V3Z"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          fill="none"
                        />
                        <path
                          d="M2 5H14"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        />
                      </svg>
                    ) : (
                      "+"
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* ── Enterprise execution status panel ── */}
            {flowState && flowState.status !== 'idle' && (
              <div className={`comp-rp-node-execution comp-rp-node-execution__${flowState.status}`}>
                {/* Running state — top progress stripe + status */}
                {flowState.status === 'running' && (
                  <>
                    <div className="comp-rp-node-execution__stripe" />
                    <div className="comp-rp-node-execution__bar">
                      <div className="comp-rp-node-execution__status">
                        <span className="comp-rp-node__spinner" />
                        <span>{flowState.progressMessage || 'Executing'}</span>
                      </div>
                      {flowState.progressCurrent != null && flowState.progressTotal != null && (
                        <span className="comp-rp-node-execution__progress-badge">
                          {flowState.progressCurrent}/{flowState.progressTotal}
                        </span>
                      )}
                    </div>
                    {flowState.progressCurrent != null && flowState.progressTotal != null && (
                      <div className="comp-rp-node-progress">
                        <div
                          className="comp-rp-node-progress__fill"
                          style={{ width: `${Math.min(100, Math.round((flowState.progressCurrent / flowState.progressTotal) * 100))}%` }}
                        />
                      </div>
                    )}
                  </>
                )}

                {/* Done state — compact success summary */}
                {flowState.status === 'done' && (
                  <>
                    <div className="comp-rp-node-execution__bar">
                      <div className="comp-rp-node-execution__status">
                        <span className="comp-rp-node__check">
                          <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                            <path d="M2 5.5L4 7.5L8 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        </span>
                        <span>Done</span>
                      </div>
                      <div className="comp-rp-node-execution__meta">
                        {flowState.durationMs != null && (
                          <span className="comp-rp-node-execution__time">
                            {flowState.durationMs < 1000
                              ? `${flowState.durationMs}ms`
                              : `${(flowState.durationMs / 1000).toFixed(1)}s`}
                          </span>
                        )}
                        {flowState.logs && flowState.logs.length > 0 && (
                          <span className="comp-rp-node-execution__count">
                            {flowState.logs.length} output{flowState.logs.length !== 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    {flowState.progressCurrent != null && flowState.progressTotal != null && (
                      <div className="comp-rp-node-progress">
                        <div className="comp-rp-node-progress__fill progress-done" style={{ width: '100%' }} />
                      </div>
                    )}
                    {flowState.logs && flowState.logs.length > 0 && (
                      <div className="comp-rp-node-execution__output">
                        {flowState.logs.slice(0, 3).map((line, i) => (
                          <div key={i} className="comp-rp-node-execution__output-line">
                            {line.length > 60 ? line.slice(0, 57) + '...' : line}
                          </div>
                        ))}
                        {flowState.logs.length > 3 && (
                          <div className="comp-rp-node-execution__output-more">
                            +{flowState.logs.length - 3} more
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* Error state — prominent error banner */}
                {flowState.status === 'error' && (
                  <>
                    <div className="comp-rp-node-execution__bar">
                      <div className="comp-rp-node-execution__status">
                        <span className="comp-rp-node__error-icon">
                          <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
                            <path d="M3 3L7 7M7 3L3 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                          </svg>
                        </span>
                        <span>Failed</span>
                      </div>
                      {flowState.durationMs != null && (
                        <span className="comp-rp-node-execution__time">
                          {flowState.durationMs < 1000
                            ? `${flowState.durationMs}ms`
                            : `${(flowState.durationMs / 1000).toFixed(1)}s`}
                        </span>
                      )}
                    </div>
                    {flowState.error && (
                      <div className="comp-rp-node-execution__error">
                        <span className="comp-rp-node-execution__error-text">
                          {flowState.error.length > 80 ? flowState.error.slice(0, 77) + '...' : flowState.error}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {/* Skipped state */}
                {flowState.status === 'skipped' && (
                  <div className="comp-rp-node-execution__bar">
                    <div className="comp-rp-node-execution__status">
                      <span className="comp-rp-node__skip-icon">
                        <svg width="10" height="8" viewBox="0 0 12 8" fill="none">
                          <path d="M1 4H11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                        </svg>
                      </span>
                      <span>Skipped</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!isEndNode && (
              <div className="comp-rp-ast-node__content-padding">
                {node.type === "command" &&
                node.name === "log" &&
                node.args &&
                node.args.length > 0 ? (
                  <div className="comp-rp-ast-node__command-args">
                    {node.args
                      .filter((arg: any) => arg != null)
                      .map((arg: any, index: number) => {
                        let displayValue = "";
                        if (!arg || typeof arg !== "object") {
                          displayValue = String(arg);
                        } else if (arg.type === "string") {
                          displayValue = `"${arg.value}"`;
                        } else if (arg.type === "number") {
                          displayValue = String(arg.value);
                        } else if (arg.type === "var") {
                          displayValue = `$${arg.name}`;
                        } else if (arg.type === "lastValue") {
                          displayValue = "$";
                        } else if (arg.type === "subexpr") {
                          displayValue = `$(${arg.code})`;
                        } else {
                          displayValue = String(arg.value || arg.type);
                        }
                        return (
                          <span
                            key={index}
                            className="comp-rp-ast-node__command-arg"
                          >
                            {displayValue}
                            {index <
                              node.args.filter((a: any) => a != null).length -
                                1 && (
                              <span className="comp-rp-ast-node__command-arg-separator">
                                ,{" "}
                              </span>
                            )}
                          </span>
                        );
                      })}
                  </div>
                ) : (
                  (getNodeDetails(node) ||
                    (node.lastValue !== null &&
                      node.lastValue !== undefined)) && (
                    <div className="comp-rp-ast-node__details">
                      {getNodeDetails(node) && (
                        <div>{getNodeDetails(node)}</div>
                      )}
                      {node.lastValue !== null &&
                        node.lastValue !== undefined && (
                          <div>
                            Last value:{" "}
                            {formatValue(node.lastValue).substring(0, 40)}
                            {formatValue(node.lastValue).length > 40
                              ? "..."
                              : ""}
                          </div>
                        )}
                    </div>
                  )
                )}
              </div>
            )}
          </div>
        </div>

        {/* Render children - only for non-expandable nodes or when not in tab view */}
        {hasChildren && (!isExpandable || !isExpanded) && (
          <>
            {node.type === "assignment" &&
              node.command &&
              !isSimpleVarAssignment &&
              !isLiteralAssignment && (
                <div className="comp-rp-ast-node__children">
                  {renderNode(node.command, 0, depth + 1, nodeKey, [
                    node.command,
                  ])}
                </div>
              )}
            {node.type === "inlineIf" && node.command && (
              <div className="comp-rp-ast-node__children">
                {renderNode(node.command, 0, depth + 1, nodeKey, [
                  node.command,
                ])}
              </div>
            )}
          </>
        )}
      </div>
    );
  },
  (prevProps, nextProps) => {
    // Custom comparison - only re-render if node reference, nodeKey, or relevant props change
    // Use explicit checks for better performance than JSON.stringify
    if (
      prevProps.node !== nextProps.node ||
      prevProps.nodeKey !== nextProps.nodeKey ||
      prevProps.depth !== nextProps.depth ||
      prevProps.parentKey !== nextProps.parentKey ||
      prevProps.isExpandable !== nextProps.isExpandable
    ) {
      return false;
    }

    // Compare connectedTo arrays
    const prevConn = prevProps.connectedTo;
    const nextConn = nextProps.connectedTo;

    if (prevConn === nextConn) return true;
    if (!prevConn || !nextConn || prevConn.length !== nextConn.length)
      return false;

    for (let i = 0; i < prevConn.length; i++) {
      if (prevConn[i] !== nextConn[i]) return false;
    }

    return true;
  }
);

interface SimpleNodeRendererProps {
  node: ASTNode;
  nodeKey: string;
  depth: number;
  parentKey: string;
  connectedTo?: string[];
  selectedNode?: ASTNode | null;
  onNodeSelect?: (node: ASTNode | null) => void;
  disableExpand?: boolean;
}

export const SimpleNodeRenderer = React.memo(
  function SimpleNodeRenderer({
    node,
    nodeKey,
    connectedTo = [],
    selectedNode: _selectedNode, // eslint-disable-line @typescript-eslint/no-unused-vars
    onNodeSelect,
    disableExpand = false,
  }: SimpleNodeRendererProps) {
    // Use onNodeClick atom (same as normal mode) to ensure nodeKey is set for comments update
    // Must be called before any early returns (React Hooks rule)
    const onNodeClick = useAtomValue(onNodeClickAtom);
    const tabs = useAtomValue(tabsAtom);
    const onSetActiveTab = useAtomValue(onSetActiveTabAtom);
    const onToggleNode = useAtomValue(onToggleNodeAtom);

    // Use selectAtom to only subscribe to relevant changes for this specific node
    // This prevents re-rendering ALL nodes when selectedNodeKey or expandedNodes changes
    const isSelectedAtom = useMemo(
      () => selectAtom(selectedNodeKeyAtom, (key) => key === nodeKey),
      [nodeKey]
    );
    const isExpandedAtom = useMemo(
      () => selectAtom(expandedNodesAtom, (set) => set.has(nodeKey)),
      [nodeKey]
    );

    const isSelected = useAtomValue(isSelectedAtom);
    const isExpanded = useAtomValue(isExpandedAtom);

    if (!node || !node.type) {
      return null;
    }
    const connectedToAttr = connectedTo.length > 0 ? connectedTo.join(",") : "";

    // Same logic as in RobinPathGraphSection
    const isExpandable =
      node.type === "define" ||
      node.type === "forLoop" ||
      node.type === "do" ||
      node.type === "node" ||
      node.type === "ifBlock" ||
      node.type === "together";

    const handleClick = (e: React.MouseEvent) => {
      // Use onNodeClick if available (same as normal mode) to set nodeKey
      if (onNodeClick) {
        onNodeClick(node, nodeKey, e);
      }
      // Also call onNodeSelect for compatibility
      onNodeSelect?.(node);
    };

    const handleExpandButtonClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isExpanded) {
        const tab = tabs.find((t) => t.nodeKey === nodeKey);
        if (tab && onSetActiveTab) {
          onSetActiveTab(tab.id);
        }
      } else {
        if (onToggleNode) {
          onToggleNode(nodeKey, node);
        }
      }
    };

    return (
      <div className="comp-rp-ast-node__simplified-wrapper">
        <div
          key={nodeKey}
          data-node-key={nodeKey}
          data-connected-to={connectedToAttr}
          className={`comp-rp-ast-node__simplified comp-rp-ast-node__simplified-${
            node.type
          } ${isSelected ? "comp-rp-ast-node__simplified--selected" : ""}`}
          onClick={handleClick}
        >
          <div
            className={`comp-rp-ast-node__simplified-icon ${
              node.type === "prompt_block"
                ? "comp-rp-ast-node__simplified-icon--small"
                : ""
            }`}
          >
            {getNodeIcon(node.type, node)}
          </div>
          <div className="comp-rp-ast-node__simplified-label">
            {node.type !== "comment" ? getNodeLabel(node) : "comment"}
          </div>
        </div>
        {isExpandable && !disableExpand && (
          <button
            className={`comp-rp-ast-node__simplified-tab-button comp-rp-ast-node__expand-button ${
              isExpanded ? "comp-rp-ast-node__tab-icon" : ""
            }`}
            onClick={handleExpandButtonClick}
            aria-label={isExpanded ? "Switch to tab" : "Expand"}
          >
            {isExpanded ? (
              <svg
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="comp-rp-ast-tab-icon-svg"
              >
                <path
                  d="M2 3C2 2.44772 2.44772 2 3 2H6.58579C6.851 2 7.10536 2.10536 7.29289 2.29289L8.70711 3.70711C8.89464 3.89464 9.149 4 9.41421 4H13C13.5523 4 14 4.44772 14 5V13C14 13.5523 13.5523 14 13 14H3C2.44772 14 2 13.5523 2 13V3Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  fill="none"
                />
                <path d="M2 5H14" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            ) : (
              <FiPlus size={12} />
            )}
          </button>
        )}
      </div>
    );
  },
  (prevProps, nextProps) => {
    // Custom comparison - only re-render if relevant props change
    if (
      prevProps.node !== nextProps.node ||
      prevProps.nodeKey !== nextProps.nodeKey
    ) {
      return false;
    }

    // Compare connectedTo arrays
    const prevConn = prevProps.connectedTo;
    const nextConn = nextProps.connectedTo;

    if (prevConn === nextConn) return true;
    if (!prevConn || !nextConn || prevConn.length !== nextConn.length)
      return false;

    for (let i = 0; i < prevConn.length; i++) {
      if (prevConn[i] !== nextConn[i]) return false;
    }

    return true;
  }
);
