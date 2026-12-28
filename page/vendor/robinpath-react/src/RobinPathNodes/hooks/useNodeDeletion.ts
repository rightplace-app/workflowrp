/**
 * Hook for handling node deletion.
 *
 * Deletes immediately on `initiateDelete` — no modal, no two-step
 * confirmation. The hook keeps the legacy `showDeleteConfirm` /
 * `confirmDelete` / `cancelDelete` exports as no-ops so existing
 * call sites (RobinPathGraphSection's ConfirmModal binding,
 * useGraphCanvasShortcuts wiring) keep type-checking without an
 * invasive refactor.
 */

import { useCallback } from "react";
import type { ASTNode } from "../types";
import { rangeForNode, deleteRangesFromScript, type LineRange } from "../utils/scriptOps";

interface UseNodeDeletionProps {
  script: string;
  onScriptChange?: (script: string) => void;
  onClearSelection?: () => void;
}

// Re-exported for callers that still type against this shape.
type DeleteRange = LineRange;

// Day-8: `BLOCK_OPENER_KEYWORDS`, `findBlockCloser`, `rangeForNode`,
// `deleteRangesFromScript` moved to `../utils/scriptOps.ts`. This file
// now stays as a thin React-aware wrapper that wires the pure helpers
// to onScriptChange / onClearSelection callbacks.

export function useNodeDeletion({
  script,
  onScriptChange,
  onClearSelection,
}: UseNodeDeletionProps) {
  const initiateDelete = useCallback(
    (nodes: ASTNode[]) => {
      const ranges = nodes
        .map((n) => rangeForNode(n, script))
        .filter((r): r is DeleteRange => r !== null);
      if (ranges.length === 0) return;

      onClearSelection?.();
      const newScript = deleteRangesFromScript(script, ranges);
      onScriptChange?.(newScript);
    },
    [script, onScriptChange, onClearSelection]
  );

  // Legacy no-op exports so existing consumers keep compiling.
  // The modal flow was removed entirely — deletion is now a single
  // synchronous step.
  const noop = useCallback(() => {}, []);

  return {
    showDeleteConfirm: false as const,
    pendingDeleteNodes: [] as DeleteRange[],
    initiateDelete,
    confirmDelete: noop,
    cancelDelete: noop,
  };
}
