/**
 * Hook for drag-to-reorder nodes within sequences.
 * Handles drag events, drop indicators, and script rewriting.
 */

import { useState, useCallback, useRef } from 'react';
import type { ASTNode } from '../types';
import { reorderInScript } from '../utils/scriptOps';

interface DragState {
  /** Key of the node being dragged */
  nodeKey: string;
  /** Code position of the dragged node */
  startRow: number;
  endRow: number;
}

interface DropTarget {
  /** Key of the node being hovered over */
  nodeKey: string;
  /** Insert before or after the target node */
  position: 'before' | 'after';
}

interface UseNodeDragProps {
  script: string;
  onScriptChange?: (script: string) => void;
}

export function useNodeDrag({ script, onScriptChange }: UseNodeDragProps) {
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const dragNodeRef = useRef<DragState | null>(null);

  /**
   * Start dragging a node
   */
  const onDragStart = useCallback((node: ASTNode, nodeKey: string, e: React.DragEvent) => {
    if (!node.codePos) return;

    const pos = (node as any).fullCodePos || node.codePos;
    const state: DragState = {
      nodeKey,
      startRow: pos.startRow,
      endRow: node.codePos.endRow,
    };

    dragNodeRef.current = state;
    setDragState(state);

    // Set drag image and data
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', nodeKey);

    // Use the node element as drag image
    const el = (e.target as HTMLElement).closest('[data-node-key]') as HTMLElement;
    if (el) {
      el.style.opacity = '0.5';
      // Reset opacity after drag starts
      requestAnimationFrame(() => { el.style.opacity = ''; });
    }
  }, []);

  /**
   * Handle drag over a potential drop target
   */
  const onDragOver = useCallback((targetNode: ASTNode, targetKey: string, e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    if (!dragNodeRef.current || !targetNode.codePos) return;

    // Don't drop on self
    if (dragNodeRef.current.nodeKey === targetKey) {
      setDropTarget(null);
      return;
    }

    // Must be in the same parent context (same depth/sequence)
    const dragParts = dragNodeRef.current.nodeKey.split('-');
    const targetParts = targetKey.split('-');
    const dragParent = dragParts.slice(0, -1).join('-');
    const targetParent = targetParts.slice(0, -1).join('-');

    if (dragParent !== targetParent) {
      setDropTarget(null);
      return;
    }

    // Determine before/after based on mouse Y position
    const el = (e.target as HTMLElement).closest('[data-node-key]') as HTMLElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const position = e.clientY < midY ? 'before' : 'after';

    setDropTarget({ nodeKey: targetKey, position });
  }, []);

  /**
   * Handle drop — reorder the script lines
   */
  const onDrop = useCallback((targetNode: ASTNode, targetKey: string, e: React.DragEvent) => {
    e.preventDefault();

    const drag = dragNodeRef.current;
    if (!drag || !targetNode.codePos || !onScriptChange) {
      cleanup();
      return;
    }

    // Same parent check
    const dragParts = drag.nodeKey.split('-');
    const targetParts = targetKey.split('-');
    const dragParent = dragParts.slice(0, -1).join('-');
    const targetParent = targetParts.slice(0, -1).join('-');

    if (dragParent !== targetParent || drag.nodeKey === targetKey) {
      cleanup();
      return;
    }

    // Day-8: line-splicing logic moved to `utils/scriptOps.reorderInScript`.
    // This handler now just resolves the drop position from the mouse,
    // resolves the target range from the AST node, and delegates.
    const targetPos = (targetNode as any).fullCodePos || targetNode.codePos;
    const el = (e.target as HTMLElement).closest('[data-node-key]') as HTMLElement;
    const rect = el?.getBoundingClientRect();
    const position: 'before' | 'after' =
      rect && e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

    const next = reorderInScript(
      script,
      { startRow: drag.startRow, endRow: drag.endRow },
      { startRow: targetPos.startRow, endRow: targetNode.codePos.endRow },
      position,
    );
    onScriptChange(next);
    cleanup();
  }, [script, onScriptChange]);

  const cleanup = useCallback(() => {
    dragNodeRef.current = null;
    setDragState(null);
    setDropTarget(null);
  }, []);

  const onDragEnd = useCallback(() => {
    cleanup();
  }, [cleanup]);

  return {
    dragState,
    dropTarget,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
  };
}
