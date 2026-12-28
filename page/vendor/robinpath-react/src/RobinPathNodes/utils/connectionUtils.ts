/**
 * Utility functions for computing node connections
 * This file provides a simplified way to compute connected node keys
 * that can be used during rendering to set data-connected-to attributes
 */

import type { ASTNode } from "../types";
import { findNodeInAST } from "./astUtils";

/** Point type for path calculations */
export interface Point {
  x: number;
  y: number;
}

/** Bezier control points — kept for API compatibility */
export interface BezierPoints {
  p0: Point;
  p1: Point;
  p2: Point;
  p3: Point;
}

/** Corner radius for orthogonal path bends */
const CORNER_RADIUS = 16;

/**
 * Get control points for a connection path.
 * Returns the start/end points — actual path is orthogonal (see getOrthogonalPathData).
 */
export function getBezierPoints(
  from: Point,
  to: Point,
  isHorizontal: boolean
): BezierPoints {
  // For orthogonal routing, we just need from/to.
  // p1/p2 encode the bend points for the orthogonal path.
  // Use a small offset from source (not midpoint) for the bend.
  const dy = to.y - from.y;
  const dx = to.x - from.x;
  const bendY = from.y + Math.min(Math.abs(dy) * 0.35, 56) * (dy > 0 ? 1 : -1);
  const bendX = from.x + Math.min(Math.abs(dx) * 0.35, 56) * (dx > 0 ? 1 : -1);

  return {
    p0: from,
    p1: isHorizontal ? { x: bendX, y: from.y } : { x: from.x, y: bendY },
    p2: isHorizontal ? { x: bendX, y: to.y } : { x: to.x, y: bendY },
    p3: to,
  };
}

/**
 * Calculate point on the orthogonal path at t (0 to 1).
 * Approximation using linear interpolation along the 3-segment path.
 */
export function getBezierPoint(p: BezierPoints, t: number): Point {
  const { p0, p1, p2, p3 } = p;
  // 3 segments: p0→p1, p1→p2, p2→p3
  if (t <= 0.33) {
    const st = t / 0.33;
    return { x: p0.x + (p1.x - p0.x) * st, y: p0.y + (p1.y - p0.y) * st };
  } else if (t <= 0.66) {
    const st = (t - 0.33) / 0.33;
    return { x: p1.x + (p2.x - p1.x) * st, y: p1.y + (p2.y - p1.y) * st };
  } else {
    const st = (t - 0.66) / 0.34;
    return { x: p2.x + (p3.x - p2.x) * st, y: p2.y + (p3.y - p2.y) * st };
  }
}

/**
 * Generate SVG path data — FigJam-style orthogonal routing with rounded corners.
 * Vertical layout: goes down from `from`, bends horizontally at midpoint, then down to `to`.
 * Horizontal layout: goes right from `from`, bends vertically at midpoint, then right to `to`.
 */
export function getBezierPathData(points: BezierPoints): string {
  return getOrthogonalPathData(points.p0, points.p3, points.p1.y !== points.p0.y);
}

function getOrthogonalPathData(from: Point, to: Point, isVerticalFirst: boolean): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  // Shorten endpoint so lines + arrow stop before the target node
  const GAP = 10;
  const endX = absDx < 2 ? to.x : to.x;
  const endY = absDy < 2 ? to.y : (dy > 0 ? to.y - GAP : to.y + GAP);

  // Straight line (no bend needed)
  if (absDx < 2) {
    return `M ${from.x} ${from.y} L ${endX} ${endY}`;
  }
  if (absDy < 2) {
    const ex = dx > 0 ? to.x - GAP : to.x + GAP;
    return `M ${from.x} ${from.y} L ${ex} ${to.y}`;
  }

  const r = Math.min(CORNER_RADIUS, absDx / 2, absDy / 2);

  if (isVerticalFirst) {
    // Vertical first: down from `from`, bend near source, horizontal to `to.x`, bend down to `to`.
    // Use a small offset from source (not midpoint) so the horizontal bar stays
    // close to the source and doesn't overlap targets in fan-out layouts.
    const bendOffset = Math.min(absDy * 0.35, 56);
    const signY1 = dy > 0 ? 1 : -1;
    const midY = from.y + bendOffset * signY1;
    const signX = dx > 0 ? 1 : -1;

    return [
      `M ${from.x} ${from.y}`,
      // Vertical segment down to first bend
      `L ${from.x} ${midY - r * signY1}`,
      // Rounded corner: vertical → horizontal
      `Q ${from.x} ${midY}, ${from.x + r * signX} ${midY}`,
      // Horizontal segment
      `L ${to.x - r * signX} ${midY}`,
      // Rounded corner: horizontal → vertical
      `Q ${to.x} ${midY}, ${to.x} ${midY + r * signY1}`,
      // Vertical segment down to target (shortened by GAP)
      `L ${to.x} ${endY}`,
    ].join(' ');
  } else {
    // Horizontal first: right from `from`, bend at midX, vertical to `to.y`, bend right to `to`
    const midX = from.x + dx / 2;
    const signY = dy > 0 ? 1 : -1;
    const signX1 = dx > 0 ? 1 : -1;
    const ex = dx > 0 ? to.x - GAP : to.x + GAP;

    return [
      `M ${from.x} ${from.y}`,
      `L ${midX - r * signX1} ${from.y}`,
      `Q ${midX} ${from.y}, ${midX} ${from.y + r * signY}`,
      `L ${midX} ${to.y - r * signY}`,
      `Q ${midX} ${to.y}, ${midX + r * signX1} ${to.y}`,
      `L ${ex} ${to.y}`,
    ].join(' ');
  }
}

/**
 * Calculate arrow angle at the end of the path.
 * For orthogonal routing, this is always 0° (right), 90° (down), 180° (left), or 270° (up).
 */
export function getArrowAngle(points: BezierPoints): number {
  const { p2, p3 } = points;
  const tx = p3.x - p2.x;
  const ty = p3.y - p2.y;
  // For orthogonal paths, the last segment is always axis-aligned
  if (Math.abs(ty) > Math.abs(tx)) {
    return ty > 0 ? 90 : -90;
  }
  return tx > 0 ? 0 : 180;
}

/**
 * Compute connected node keys for a given node during rendering
 * This is a simplified version that works with the rendering context
 */
export function computeConnectedNodeKeys(
  node: ASTNode,
  nodeKey: string,
  statements: ASTNode[],
  index: number,
  ast: ASTNode[]
): string[] {
  const connectedKeys: string[] = [];

  // If current node is an 'end' command or return, no connections
  if (node.type === "command" && node.name === "end") {
    return [];
  }
  if (node.type === "return") {
    return [];
  }

  // Special handling for ifBlock - connect to all branch labels
  if (node.type === "ifBlock") {
    if (node.thenBranch && node.thenBranch.length > 0) {
      connectedKeys.push(`${nodeKey}-then-0`);
    }
    if (node.elseifBranches) {
      node.elseifBranches.forEach((_, i) => {
        connectedKeys.push(`${nodeKey}-elseif-${i}-0`);
      });
    }
    if (node.elseBranch && node.elseBranch.length > 0) {
      connectedKeys.push(`${nodeKey}-else-0`);
    }
    // Also connect to next node after ifBlock (for simplified mode)
    // Only if we have statements and index (meaning we're in a sequence)
    if (statements && index >= 0) {
      const parts = nodeKey.split("-");
      const nextIndex = getNextStatementIndex(statements, index);
      if (nextIndex >= 0) {
        parts[parts.length - 1] = nextIndex.toString();
        connectedKeys.push(parts.join("-"));
      } else {
        // No next statement in this context - check parent context
        if (parts.length > 1) {
          const parentParts = parts.slice(0, -1);
          const parentKey = parentParts.join("-");
          const parentIndex = parseInt(parentParts[parentParts.length - 1], 10);
          const parentStatements = findParentStatements(ast, parentKey);
          if (
            parentStatements &&
            parentIndex >= 0 &&
            parentIndex < parentStatements.length
          ) {
            const nextInParent = getNextStatementIndex(
              parentStatements,
              parentIndex
            );
            if (nextInParent >= 0) {
              parentParts[parentParts.length - 1] = nextInParent.toString();
              connectedKeys.push(parentParts.join("-"));
            }
          }
        }
      }
    }
    return connectedKeys;
  }

  // Special handling for together - connect to first child of each do block
  if (node.type === "together" && node.blocks) {
    node.blocks.forEach((_, i) => {
      if (node.blocks[i].body && node.blocks[i].body.length > 0) {
        connectedKeys.push(`${nodeKey}-do-${i}-0`);
      }
    });
    // Also connect to next node after together (for simplified mode)
    // Only if we have statements and index (meaning we're in a sequence)
    if (statements && index >= 0) {
      const parts = nodeKey.split("-");
      const nextIndex = getNextStatementIndex(statements, index);
      if (nextIndex >= 0) {
        parts[parts.length - 1] = nextIndex.toString();
        connectedKeys.push(parts.join("-"));
      } else {
        // No next statement in this context - check parent context
        if (parts.length > 1) {
          const parentParts = parts.slice(0, -1);
          const parentKey = parentParts.join("-");
          const parentIndex = parseInt(parentParts[parentParts.length - 1], 10);
          const parentStatements = findParentStatements(ast, parentKey);
          if (
            parentStatements &&
            parentIndex >= 0 &&
            parentIndex < parentStatements.length
          ) {
            const nextInParent = getNextStatementIndex(
              parentStatements,
              parentIndex
            );
            if (nextInParent >= 0) {
              parentParts[parentParts.length - 1] = nextInParent.toString();
              connectedKeys.push(parentParts.join("-"));
            }
          }
        }
      }
    }
    return connectedKeys;
  }

  // Special handling for onBlock - connect to first child
  if (
    node.type === "onBlock" &&
    node.body &&
    node.body.length > 0
  ) {
    connectedKeys.push(`${nodeKey}-0`);
    return connectedKeys;
  }

  // Skip onBlock nodes - they don't connect to next nodes (they're event handlers)
  if (node.type === "onBlock") {
    return [];
  }

  // Skip connections for command nodes that are children of assignment or inlineIf
  // These are rendered as visual children but shouldn't create separate connections
  const parts = nodeKey.split("-");
  if (parts.length > 1 && node.type === "command") {
    // Check if parent is an assignment or inlineIf
    const parentParts = parts.slice(0, -1);
    const parentKey = parentParts.join("-");
    const parentNode = findNodeInAST(parentKey, ast);

    if (parentNode) {
      // If this command is a child of assignment or inlineIf, don't create connections
      if (parentNode.type === "assignment" || parentNode.type === "inlineIf") {
        return [];
      }
    }
  }

  // Check if we're inside an onBlock body and if this is the last statement
  let isLastInOnBlock = false;

  // Check if we're in an event onBlock body (e.g., "event-0-1" means we're in event-0's body)
  if (parts[0] === "event" && parts.length >= 3) {
    // We're in an event onBlock body
    // Check if this is the last non-comment, non-define statement in the statements array
    let actualLastIndex = -1;
    for (let i = statements.length - 1; i >= 0; i--) {
      const stmt = statements[i];
      if (
        stmt &&
        stmt.type &&
        stmt.type !== "define" &&
        stmt.type !== "comment"
      ) {
        actualLastIndex = i;
        break;
      }
    }
    if (actualLastIndex >= 0 && index === actualLastIndex) {
      isLastInOnBlock = true;
    }
  } else {
    // Check if parent is an onBlock by looking at the statements array
    // If statements is an onBlock body, we're inside an onBlock
    // We can detect this by checking if the statements array matches an onBlock body
    const parentParts = parts.slice(0, -1);
    if (parentParts.length > 0) {
      const parentKey = parentParts.join("-");
      const parentStatements = findParentStatements(ast, parentKey);
      if (parentStatements) {
        const parentIndex = parseInt(parentParts[parentParts.length - 1], 10);
        if (parentIndex >= 0 && parentIndex < parentStatements.length) {
          const parentNode = parentStatements[parentIndex];
          if (parentNode && parentNode.type === "onBlock") {
            // We're in an onBlock body - check if this is the last statement
            // The statements parameter should be the onBlock body
            let actualLastIndex = -1;
            for (let i = statements.length - 1; i >= 0; i--) {
              const stmt = statements[i];
              if (
                stmt &&
                stmt.type &&
                stmt.type !== "define" &&
                stmt.type !== "comment"
              ) {
                actualLastIndex = i;
                break;
              }
            }
            if (actualLastIndex >= 0 && index === actualLastIndex) {
              isLastInOnBlock = true;
            }
          }
        }
      }
    }
  }

  // If this is the last statement in an onBlock body, don't create connections
  if (isLastInOnBlock) {
    return connectedKeys;
  }

  // Get next statement in the same context
  const nextIndex = getNextStatementIndex(statements, index);

  if (nextIndex >= 0) {
    // Next statement is in the same context
    parts[parts.length - 1] = nextIndex.toString();
    connectedKeys.push(parts.join("-"));
  } else {
    // No next statement in this context - check if we need to go up to parent context

    // If we're in a branch (then/else/elseif), DON'T create exit connections
    // from individual branch last nodes — the cluster-exit element handles this
    // with a single clean line instead of N crossed lines.
    if (
      parts.includes("then") ||
      parts.includes("else") ||
      parts.includes("elseif")
    ) {
      // Suppress — cluster-exit div on the ifBlock handles exit connection
    } else if (parts.includes("do")) {
      // Suppress — cluster-exit div on the together block handles exit connection
    } else {
      // We're in a forLoop, define, or do body
      // Note: onBlock is handled above - last statement in onBlock doesn't connect
      // After the body completes, execution continues after the loop/define/do
      const parentParts = parts.slice(0, -1); // Remove last index
      if (parentParts.length > 1) {
        const parentKey = parentParts.join("-");
        const parentIndex = parseInt(parentParts[parentParts.length - 1], 10);
        const parentStatements = findParentStatements(ast, parentKey);

        if (
          parentStatements &&
          parentIndex >= 0 &&
          parentIndex < parentStatements.length
        ) {
          const parentNode = parentStatements[parentIndex];
          // Don't connect if parent is an onBlock (event handlers don't continue after)
          if (parentNode && parentNode.type !== "onBlock") {
            const nextInParent = getNextStatementIndex(
              parentStatements,
              parentIndex
            );
            if (nextInParent >= 0) {
              parentParts[parentParts.length - 1] = nextInParent.toString();
              connectedKeys.push(parentParts.join("-"));
            }
          }
        }
      }
    }
  }

  // Special handling for forLoop, define, do - connect to first child
  if (
    (node.type === "forLoop" || node.type === "define" || node.type === "do" || node.type === "node") &&
    node.body &&
    node.body.length > 0
  ) {
    connectedKeys.push(`${nodeKey}-0`);
  }

  return connectedKeys;
}

/**
 * Get the next statement index within a statements array
 */
function getNextStatementIndex(
  statements: any[],
  currentIndex: number
): number {
  if (currentIndex < 0 || currentIndex >= statements.length) {
    return -1;
  }

  const currentStmt = statements[currentIndex];

  // Handle return statements - execution stops
  if (currentStmt.type === "return") {
    return -1;
  }

  // Handle end command - execution stops
  if (currentStmt.type === "command" && currentStmt.name === "end") {
    return -1;
  }

  // Handle comments - next is the next statement (skip def and onBlock nodes)
  if (currentStmt.type === "comment") {
    let nextIdx = currentIndex + 1;
    while (nextIdx < statements.length) {
      const nextStmt = statements[nextIdx];
      // Skip def nodes and onBlock nodes - they are not part of execution flow or rendered separately
      if (
        nextStmt &&
        nextStmt.type &&
        nextStmt.type !== "define" &&
        nextStmt.type !== "onBlock"
      ) {
        return nextIdx;
      }
      nextIdx++;
    }
    return -1;
  }

  // Default: next statement in sequence, but skip def and onBlock nodes
  let nextIdx = currentIndex + 1;
  while (nextIdx < statements.length) {
    const nextStmt = statements[nextIdx];
    // Skip def nodes and onBlock nodes - they are not part of execution flow or rendered separately
    if (
      nextStmt &&
      nextStmt.type &&
      nextStmt.type !== "define" &&
      nextStmt.type !== "onBlock"
    ) {
      return nextIdx;
    }
    nextIdx++;
  }

  return -1; // No next non-def node found
}

/**
 * Helper to find parent statements for a node key
 */
function findParentStatements(
  ast: ASTNode[],
  nodeKey: string
): ASTNode[] | null {
  const parts = nodeKey.split("-");

  if (parts.length <= 1) {
    return ast; // Root level
  }

  // Remove last part to get parent key
  const parentParts = parts.slice(0, -1);
  const parentKey = parentParts.join("-");

  // Find parent node by navigating AST
  let currentStatements = ast;
  let i = 0;

  // Handle root keys
  if (parts[0] === "root" && parts.length >= 2) {
    i = 1; // Skip "root"
  } else if (parts[0] === "event" && parts.length >= 2) {
    // Find event nodes
    const eventNodes = ast.filter((n) => n && n.type === "onBlock");
    const eventIndex = parseInt(parts[1], 10);
    if (eventIndex >= 0 && eventIndex < eventNodes.length) {
      const eventNode = eventNodes[eventIndex];
      if (eventNode.body) {
        return eventNode.body;
      }
    }
    return null;
  } else {
    return null;
  }

  // Navigate through the path to find parent
  while (i < parentParts.length) {
    const part = parentParts[i];
    const index = parseInt(part, 10);

    if (!isNaN(index) && index >= 0 && index < currentStatements.length) {
      const currentNode = currentStatements[index];

      // Check if we need to go deeper
      if (i + 1 < parentParts.length) {
        const nextPart = parentParts[i + 1];

        if (
          nextPart === "then" &&
          currentNode.type === "ifBlock" &&
          currentNode.thenBranch
        ) {
          currentStatements = currentNode.thenBranch;
          i += 2;
          continue;
        } else if (
          nextPart === "else" &&
          currentNode.type === "ifBlock" &&
          currentNode.elseBranch
        ) {
          currentStatements = currentNode.elseBranch;
          i += 2;
          continue;
        } else if (
          nextPart === "elseif" &&
          currentNode.type === "ifBlock" &&
          currentNode.elseifBranches
        ) {
          if (i + 2 < parentParts.length) {
            const elseifIndex = parseInt(parentParts[i + 2], 10);
            if (
              !isNaN(elseifIndex) &&
              elseifIndex < currentNode.elseifBranches.length
            ) {
              currentStatements = currentNode.elseifBranches[elseifIndex].body;
              i += 3;
              continue;
            }
          }
          return null;
        } else if (currentNode.type === "forLoop" && currentNode.body) {
          currentStatements = currentNode.body;
          i += 1;
          continue;
        } else if (currentNode.type === "define" && currentNode.body) {
          currentStatements = currentNode.body;
          i += 1;
          continue;
        } else if (currentNode.type === "do" && currentNode.body) {
          currentStatements = currentNode.body;
          i += 1;
          continue;
        } else if (currentNode.type === "node" && currentNode.body) {
          currentStatements = currentNode.body;
          i += 1;
          continue;
        } else if (
          currentNode.type === "onBlock" &&
          currentNode.body
        ) {
          currentStatements = currentNode.body;
          i += 1;
          continue;
        } else if (
          nextPart === "do" &&
          currentNode.type === "together" &&
          currentNode.blocks
        ) {
          if (i + 2 < parentParts.length) {
            const doIndex = parseInt(parentParts[i + 2], 10);
            if (
              !isNaN(doIndex) &&
              doIndex < currentNode.blocks.length &&
              currentNode.blocks[doIndex].body
            ) {
              currentStatements = currentNode.blocks[doIndex].body;
              i += 3;
              continue;
            }
          }
          return null;
        }
      }

      // We've reached the parent node - return its parent's statements
      // Need to go up one more level
      if (parentParts.length > 1) {
        const grandParentParts = parentParts.slice(0, -1);
        return findParentStatements(ast, grandParentParts.join("-"));
      }

      return ast; // Root level
    }

    i++;
  }

  return ast; // Fallback to root
}
