import React, { useCallback } from "react";
import { useAtom } from "jotai";
import { VscChevronDown, VscChevronRight } from "react-icons/vsc";
import { sidebarExpandedNodesAtom, devToolSelectedNodeKeyAtom } from "../atoms";

export interface ScriptStructureNode {
  key: string;
  label: string;
  type: string;
  children?: ScriptStructureNode[];
}

export interface UseGraphScriptStructureResult {
  renderStructureNode: (node: ScriptStructureNode, depth?: number) => React.ReactNode;
}

/**
 * Recursive renderer for the script-structure tree shown in the dev-tool panel.
 */
export function useGraphScriptStructure(): UseGraphScriptStructureResult {
  const [sidebarExpandedNodes, setSidebarExpandedNodes] = useAtom(sidebarExpandedNodesAtom);
  const [devToolSelectedNodeKey, setDevToolSelectedNodeKey] = useAtom(devToolSelectedNodeKeyAtom);

  const renderStructureNode = useCallback(
    (node: ScriptStructureNode, depth: number = 0): React.ReactNode => {
      const hasChildren = !!node.children && node.children.length > 0;
      const isSelected = devToolSelectedNodeKey === node.key;
      const isExpanded = sidebarExpandedNodes.has(node.key);

      const toggleExpand = (e: React.MouseEvent) => {
        e.stopPropagation();
        setSidebarExpandedNodes((prev) => {
          const next = new Set(prev);
          if (next.has(node.key)) next.delete(node.key);
          else next.add(node.key);
          return next;
        });
      };

      return (
        <div key={node.key} className="comp-rp-dev-tool__tree-node-wrapper">
          <button
            className={`comp-rp-dev-tool__node-item ${isSelected ? "active" : ""}`}
            style={{ paddingLeft: `${depth * 0.75 + (hasChildren ? 0.25 : 0.75)}rem` }}
            onClick={() => setDevToolSelectedNodeKey(node.key)}
          >
            {hasChildren && (
              <span className="comp-rp-dev-tool__expand-icon" onClick={toggleExpand}>
                {isExpanded ? <VscChevronDown size={12} /> : <VscChevronRight size={12} />}
              </span>
            )}
            <span className="comp-rp-dev-tool__node-label">{node.label}</span>
            <span className="comp-rp-dev-tool__node-type-tag">{node.type}</span>
          </button>
          {hasChildren && isExpanded && (
            <div className="comp-rp-dev-tool__tree-children">
              {node.children!.map((child) => renderStructureNode(child, depth + 1))}
            </div>
          )}
        </div>
      );
    },
    [sidebarExpandedNodes, devToolSelectedNodeKey, setSidebarExpandedNodes, setDevToolSelectedNodeKey],
  );

  return { renderStructureNode };
}
