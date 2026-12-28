import React from "react";
import {
  getBezierPoints,
  getBezierPoint,
  getBezierPathData,
  getArrowAngle,
  type Point,
} from "../utils/connectionUtils";

/** Execution flow status for this connection */
export type ConnectionFlowStatus = 'idle' | 'done' | 'running' | 'error' | 'skipped';

interface ConnectionPathProps {
  from: Point;
  to: Point;
  fromKey: string;
  toKey: string;
  isHorizontal: boolean;
  isHovered: boolean;
  isActive: boolean;
  flowStatus?: ConnectionFlowStatus;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onAddNode?: (context: { fromKey?: string; toKey?: string }) => void;
  onContextMenu?: (e: React.MouseEvent, context: { fromKey?: string; toKey?: string }) => void;
}

/**
 * ConnectionPath - Renders a single connection line between nodes with plus button
 */
export function ConnectionPath({
  from,
  to,
  fromKey,
  toKey,
  isHorizontal,
  isHovered,
  isActive,
  flowStatus = 'idle',
  onMouseEnter,
  onMouseLeave,
  onAddNode,
  onContextMenu,
}: ConnectionPathProps) {
  const isHighlighted = isHovered || isActive;

  // Flow-aware colors
  let strokeColor: string;
  let strokeWidth: number;
  let opacity: number;

  if (isHighlighted) {
    strokeColor = "var(--robinpath-accent-blue, #60a5fa)";
    strokeWidth = 2;
    opacity = 1;
  } else if (flowStatus === 'done') {
    strokeColor = "#4ade80";
    strokeWidth = 1.5;
    opacity = 0.7;
  } else if (flowStatus === 'running') {
    strokeColor = "#22d3ee";
    strokeWidth = 1.5;
    opacity = 0.8;
  } else if (flowStatus === 'error') {
    strokeColor = "#f87171";
    strokeWidth = 1.5;
    opacity = 0.7;
  } else if (flowStatus === 'skipped') {
    strokeColor = "var(--robinpath-text-muted, #6b7280)";
    strokeWidth = 1;
    opacity = 0.25;
  } else {
    strokeColor = "var(--robinpath-text-muted, #6b7280)";
    strokeWidth = 1;
    opacity = 0.5;
  }

  const points = getBezierPoints(from, to, isHorizontal);
  const pathData = getBezierPathData(points);
  const arrowAngle = getArrowAngle(points);
  const midpoint = getBezierPoint(points, 0.5);

  const connectionLabel = fromKey && toKey ? `${fromKey} → ${toKey}` : "";

  return (
    <g onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      {/* Invisible hover area - wider stroke for easier hovering */}
      <path
        d={pathData}
        stroke="transparent"
        strokeWidth={20}
        fill="none"
        opacity={0}
        data-from-key={fromKey}
        data-to-key={toKey}
        data-connection-label={connectionLabel}
        className="comp-rp-connection__path-hover-area"
      />

      {/* Visible connection line */}
      <path
        d={pathData}
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity={opacity}
        data-from-key={fromKey}
        data-to-key={toKey}
        data-connection-label={connectionLabel}
      />

      {/* Flowing animation for running connections */}
      {flowStatus === 'running' && (
        <path
          d={pathData}
          stroke="#22d3ee"
          strokeWidth={2}
          strokeLinecap="round"
          fill="none"
          opacity={0.6}
          strokeDasharray="4 8"
          className="comp-rp-connection__flow-animation"
        />
      )}

      {/* Travel pulse for done connections (one-shot) */}
      {flowStatus === 'done' && (
        <circle r="2.5" fill="#4ade80" opacity="0.7" className="comp-rp-connection__travel-dot">
          <animateMotion dur="0.5s" repeatCount="1" fill="freeze">
            <mpath href={`#flow-path-${fromKey}-${toKey}`} />
          </animateMotion>
        </circle>
      )}

      {/* Hidden path for animateMotion reference */}
      {flowStatus === 'done' && (
        <path
          id={`flow-path-${fromKey}-${toKey}`}
          d={pathData}
          fill="none"
          stroke="none"
        />
      )}

      {/* Arrow — smooth curved chevron (enterprise style) */}
      <path
        d={arrowAngle === 90
          ? `M ${to.x - 4} ${to.y - 8} Q ${to.x} ${to.y - 3}, ${to.x + 4} ${to.y - 8}`
          : arrowAngle === -90
          ? `M ${to.x - 4} ${to.y + 8} Q ${to.x} ${to.y + 3}, ${to.x + 4} ${to.y + 8}`
          : arrowAngle === 0
          ? `M ${to.x - 8} ${to.y - 4} Q ${to.x - 3} ${to.y}, ${to.x - 8} ${to.y + 4}`
          : `M ${to.x + 8} ${to.y - 4} Q ${to.x + 3} ${to.y}, ${to.x + 8} ${to.y + 4}`
        }
        stroke={strokeColor}
        strokeWidth={1.5}
        strokeLinecap="round"
        fill="none"
        opacity={opacity}
        className="u-pointer-events-none"
      />

      {/* Plus button on hover/active */}
      {(isActive || isHovered) && (
        <g
          transform={`translate(${midpoint.x}, ${midpoint.y})`}
          className={`u-cursor-pointer comp-rp-connection__plus-button ${
            isActive ? "comp-rp-connection__plus-button-active" : ""
          }`}
          onClick={(e) => {
            e.stopPropagation();
            onAddNode?.({ fromKey, toKey });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onContextMenu?.(e, { fromKey, toKey });
          }}
        >
          <circle r="8" fill="var(--robinpath-accent-blue, #60a5fa)" stroke="none" opacity="0.9" />
          <line
            x1="-3.5"
            y1="0"
            x2="3.5"
            y2="0"
            stroke="#fff"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <line
            x1="0"
            y1="-3.5"
            x2="0"
            y2="3.5"
            stroke="#fff"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>
      )}
    </g>
  );
}
