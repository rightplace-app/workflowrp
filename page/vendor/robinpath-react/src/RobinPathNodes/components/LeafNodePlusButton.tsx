/**
 * LeafNodePlusButton - Plus button that appears on leaf nodes in the graph
 * Extracted from NodeConnectionsLayer for reusability
 */

import React from "react";

interface LeafNodePosition {
  x: number;
  y: number;
  bottom: number;
  right: number;
  left: number;
  width: number;
  height: number;
  isSimplified?: boolean;
}

interface LeafNodePlusButtonProps {
  nodeKey: string;
  leaf: LeafNodePosition;
  isHorizontal: boolean;
  isHovered: boolean;
  isPhantomLocation: boolean;
  isLastLeafNode: boolean;
  onMouseEnter: (key: string) => void;
  onMouseLeave: () => void;
  onAddNode?: (context: { fromKey: string }) => void;
  onContextMenu?: (e: React.MouseEvent, context: { fromKey: string }) => void;
}

export function LeafNodePlusButton({
  nodeKey,
  leaf,
  isHorizontal,
  isHovered,
  isPhantomLocation,
  isLastLeafNode,
  onMouseEnter,
  onMouseLeave,
  onAddNode,
  onContextMenu,
}: LeafNodePlusButtonProps) {
  // Position at the same distance as a connection midpoint (half of 3rem gap = 24px)
  const midpointDist = 24;
  const x = isHorizontal ? leaf.right + midpointDist : leaf.x;
  const y = isHorizontal
    ? leaf.isSimplified
      ? leaf.y
      : leaf.y + leaf.height / 2
    : leaf.bottom + midpointDist;

  // Hover area extension: includes requested 18px plus enough to cover the button
  const extension = 35;

  const showButton = isPhantomLocation || isHovered || isLastLeafNode;

  return (
    <g
      onMouseEnter={() => onMouseEnter(nodeKey)}
      onMouseLeave={onMouseLeave}
    >
      {/* Invisible hover detector for the area below/right of the node */}
      {/* Overlaps slightly with node to prevent gaps when moving to plus button */}
      <rect
        x={isHorizontal ? leaf.right - 10 : leaf.left}
        y={isHorizontal ? leaf.y : leaf.bottom - 10}
        width={isHorizontal ? extension + 10 : leaf.width}
        height={isHorizontal ? leaf.height : extension + 10}
        fill="transparent"
        pointerEvents="all"
        className="u-cursor-pointer"
      />

      {showButton && (
        <g
          transform={`translate(${x}, ${y})`}
          className={`u-cursor-pointer comp-rp-connection__plus-button ${
            isPhantomLocation ? "comp-rp-connection__plus-button-active" : ""
          } ${isLastLeafNode && !isHovered && !isPhantomLocation ? "comp-rp-connection__plus-button-dim" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            onAddNode?.({ fromKey: nodeKey });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onContextMenu?.(e, { fromKey: nodeKey });
          }}
        >
          <circle
            r="10"
            fill="#00ffff"
            stroke="#09090b"
            strokeWidth="1"
          />
          <line
            x1="-5"
            y1="0"
            x2="5"
            y2="0"
            stroke="#09090b"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="0"
            y1="-5"
            x2="0"
            y2="5"
            stroke="#09090b"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      )}
    </g>
  );
}
