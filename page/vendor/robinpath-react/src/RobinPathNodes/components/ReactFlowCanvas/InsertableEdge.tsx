/**
 * Custom edge that shows a "+" button at the midpoint on hover.
 * Clicking the "+" opens the node editor in "create" mode,
 * inserting the new node between the source and target nodes.
 *
 * Pure SVG — no foreignObject (avoids centering and namespace issues).
 * Single <g> wraps both the wide hover path and the button so the mouse
 * never leaves the group when moving between them → no flicker.
 */

import React, { useState, useCallback, useRef } from 'react';
import {
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';

/** Pixel tolerance for treating two near-aligned nodes as visually aligned.
 *  Within this range we draw a straight line instead of a smooth-step S-curve
 *  so dragging a node a few pixels doesn't introduce an ugly kink. */
const STRAIGHT_LINE_THRESHOLD = 8;

export function InsertableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  data,
}: EdgeProps) {
  const [hovered, setHovered] = useState(false);
  // Brief delay on mouseLeave swallows pointer slip across adjacent
  // edges' hit areas. Without this, dragging the cursor along an edge
  // with a neighboring edge nearby causes the visible line and `+`
  // button to flicker as the pointer dips in and out of each edge's
  // 30px-wide stroke catcher.
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enter = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setHovered(true);
  };
  const leave = () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = setTimeout(() => setHovered(false), 80);
  };

  // If source and target are nearly aligned on the X axis, draw a perfectly
  // straight vertical line. Otherwise use the smooth-step path with a small
  // corner radius. The small radius (8) keeps minor offsets from looking like
  // accidental kinks while still flowing nicely around larger gaps.
  const dx = Math.abs(sourceX - targetX);
  let edgePath: string;
  let labelX: number;
  let labelY: number;

  if (dx <= STRAIGHT_LINE_THRESHOLD) {
    // Straight line — average the X so a 1px offset doesn't make the path
    // look like it starts/ends in two different columns.
    const x = (sourceX + targetX) / 2;
    edgePath = `M ${x},${sourceY} L ${x},${targetY}`;
    labelX = x;
    labelY = (sourceY + targetY) / 2;
  } else {
    // `offset: 0` kills the default 20px straight leg out of each
    // handle — that leg is what produces the up-down "wave" when
    // source.bottom is near target.top (post-ifBlock merges, branch
    // labels under a tightly-packed cluster, etc.). With offset 0
    // the path turns immediately at the handle.
    [edgePath, labelX, labelY] = getSmoothStepPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      borderRadius: 8,
      offset: 0,
    });
  }

  const onAddNode = data?.onAddNode as
    | ((ctx: { fromKey?: string; toKey?: string }) => void)
    | undefined;
  const sourceNodeKey = data?.sourceNodeKey as string | undefined;
  const targetNodeKey = data?.targetNodeKey as string | undefined;

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onAddNode?.({ fromKey: sourceNodeKey, toKey: targetNodeKey });
    },
    [onAddNode, sourceNodeKey, targetNodeKey],
  );

  return (
    /* Single group owns both hover-zone and button — mouse stays inside */
    <g
      onMouseEnter={enter}
      onMouseLeave={leave}
      style={{ cursor: 'pointer' }}
    >
      {/* Visible edge path. On hover, recolor to match the plus button
          (accent-cyan) so the line and the affordance read as one
          control. Falls back to whatever stroke `style` carried when
          not hovered (default edge stroke from defaultEdgeOptions). */}
      <path
        id={id}
        d={edgePath}
        fill="none"
        className="react-flow__edge-path"
        style={
          hovered
            ? { ...style, stroke: 'var(--rf-accent-cyan, #5cc4d4)' }
            : style
        }
      />

      {/* Wide invisible path for easy hover — always rendered, fixed size */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={30}
        pointerEvents="stroke"
      />

      {/* Plus button — pure SVG, always in DOM, toggled via opacity.
          Wrapped with a transparent hit-area circle so the cursor
          can graze the button's outer edge without falling into a
          dead-zone between the wide edge stroke and the button —
          previously the cursor near the button border kept slipping
          into a region that hit neither the stroke nor the button,
          tripping mouseleave→mouseenter and making the button blink. */}
      {onAddNode && (
        <g
          transform={`translate(${labelX}, ${labelY})`}
          onClick={handleClick}
          style={{ cursor: 'pointer' }}
        >
          {/* Persistent hover catcher — invisible, always pointer-active.
              Generous radius so a 1-2px slip past the visible button
              still sits inside the catcher and keeps `hovered` true. */}
          <circle r={22} fill="transparent" pointerEvents="all" />

          {/* Visible button — opacity-toggled. Pointer events stay on
              regardless so mouseenter/click never falls through. */}
          {/* Sized at 85% of the previous chip — radius 12→10, plus
              arms 5→4. Stroke widths kept so the smaller circle still
              reads as a button at zoom-out. */}
          <g style={{ opacity: hovered ? 1 : 0, pointerEvents: 'all' }}>
            <circle
              r={10}
              fill="var(--rf-card-bg, #1a1a22)"
              stroke="var(--rf-accent-cyan, #5cc4d4)"
              strokeWidth={1.5}
            />
            <line x1={-4} y1={0} x2={4} y2={0} stroke="var(--rf-accent-cyan, #5cc4d4)" strokeWidth={2} strokeLinecap="round" />
            <line x1={0} y1={-4} x2={0} y2={4} stroke="var(--rf-accent-cyan, #5cc4d4)" strokeWidth={2} strokeLinecap="round" />
          </g>
        </g>
      )}
    </g>
  );
}

/** Edge types registry for React Flow */
export const edgeTypes = {
  insertable: InsertableEdge,
};
