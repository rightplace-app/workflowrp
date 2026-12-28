import React from "react";
import type { ASTNode } from "../../types";

interface SelectedNodeInfo {
  node: ASTNode;
  nodeKey: string;
}

interface MultiSelectionViewProps {
  selectedNodes: SelectedNodeInfo[];
  onNodeSelect?: (info: { node: ASTNode; key: string }) => void;
}

/**
 * Renders a list of selected nodes when multiple nodes are selected.
 * Clicking a node in the list will select it individually for editing.
 */
export function MultiSelectionView({ selectedNodes, onNodeSelect }: MultiSelectionViewProps) {
  const getNodeLabel = (node: ASTNode): string => {
    const type = node.type;
    if (type === "command" && node.name) {
      return node.name;
    } else if (type === "assignment" && node.targetName) {
      return `$${node.targetName}`;
    } else if (type === "define" && node.name) {
      return `def ${node.name}`;
    } else if (type === "do") {
      return "do block";
    } else if (type === "node") {
      return node.label || "node block";
    } else if (type === "ifBlock") {
      return "if block";
    } else if (type === "forLoop") {
      return "for loop";
    }
    return type;
  };

  return (
    <div className="panel-rp-node-editor__multi-selection">
      <div className="panel-rp-node-editor__multi-selection-list">
        {selectedNodes.map(({ node, nodeKey }) => {
          const label = getNodeLabel(node);
          return (
            <div
              key={nodeKey}
              className="panel-rp-node-editor__multi-selection-item"
              onClick={() => onNodeSelect?.({ node, key: nodeKey })}
            >
              <span className="panel-rp-node-editor__multi-selection-type">{node.type}</span>
              <span className="panel-rp-node-editor__multi-selection-label">{label}</span>
            </div>
          );
        })}
      </div>
      {selectedNodes.length > 0 && (
        <div className="panel-rp-node-editor__multi-selection-hint">
          Click a node to edit it individually
        </div>
      )}
    </div>
  );
}
