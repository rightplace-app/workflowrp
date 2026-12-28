import { useEffect } from "react";
import type { MutableRefObject } from "react";
import type { ASTNode } from "../types";

export interface UseGraphCanvasShortcutsOptions {
  containerRef: React.RefObject<HTMLDivElement>;
  transformRef: MutableRefObject<any>;
  undoStackRef: MutableRefObject<string[]>;
  redoStackRef: MutableRefObject<string[]>;
  isUndoRedoRef: MutableRefObject<boolean>;
  ast: ASTNode[] | null | undefined;
  /**
   * The hierarchical id prefix the canvas is using right now. On the
   * main tab this is `"root"`; on a function / event / do / for / node
   * sub-tab it's `"func-myFunc"`, `"event-0"`, or the parent's nodeKey
   * (`"root-3"` etc.). The keyboard-delete walker uses it as the start
   * of its index path so selection keys like `"func-myFunc-2"` resolve
   * to the right AST node. Defaults to `"root"` when unspecified.
   */
  astPrefix?: string;
  /** The key of the block whose tab is open, if it is one. */
  openBlock?: string;
  script: string;
  selectedNodeKey: string | null;
  selectedNodeKeys: string[];
  onScriptChange?: (script: string) => void;
  onRun?: () => void;
  onRunPartial?: (nodeKeys: string[]) => void;
  isRunning?: boolean;
  onTransformChange: (ref: any) => void;
  zoomCenter: (zoomIn: boolean) => void;
  resetZoom: () => void;
  fitToView: () => void;
  zoomToSelection: () => void;
  initiateDelete: (nodes: ASTNode[]) => void;
  /** Optional shared undo/redo callbacks. When provided, the
   *  keyboard shortcut routes through these instead of touching the
   *  raw stack refs — keeps Ctrl+Z and the context-menu Undo in sync. */
  onUndo?: () => void;
  onRedo?: () => void;
}

/**
 * Figma-style keyboard shortcuts for the graph canvas:
 *  - Ctrl+/-/0/1 + Shift+0/1/2 → zoom controls
 *  - Delete/Backspace → delete selected nodes
 *  - Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y → undo/redo
 *  - Enter / Ctrl+Shift+Enter → full / partial run
 *  - Arrow keys → pan (when nothing is selected)
 *
 * Plus middle-mouse-button drag-to-pan on the canvas container.
 */
export function useGraphCanvasShortcuts({
  containerRef,
  transformRef,
  undoStackRef,
  redoStackRef,
  isUndoRedoRef,
  ast,
  astPrefix = "root",
  openBlock,
  script,
  selectedNodeKey,
  selectedNodeKeys,
  onScriptChange,
  onRun,
  onRunPartial,
  isRunning,
  onTransformChange,
  zoomCenter,
  resetZoom,
  fitToView,
  zoomToSelection,
  initiateDelete,
  onUndo,
  onRedo,
}: UseGraphCanvasShortcutsOptions) {
  // ── Comprehensive keyboard shortcuts ──
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable ||
        target.closest(".ace_editor") ||
        target.closest(".monaco-editor");
      if (isInput) return;

      const isMod = e.ctrlKey || e.metaKey;
      const isShift = e.shiftKey;

      // Zoom
      if (isMod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        zoomCenter(true);
        return;
      }
      if (isMod && e.key === "-") {
        e.preventDefault();
        zoomCenter(false);
        return;
      }
      if ((isMod && e.key === "0") || (isShift && e.code === "Digit0")) {
        e.preventDefault();
        resetZoom();
        return;
      }
      if ((isMod && e.key === "1") || (isShift && e.code === "Digit1")) {
        e.preventDefault();
        fitToView();
        return;
      }
      if (isShift && e.code === "Digit2") {
        e.preventDefault();
        zoomToSelection();
        return;
      }

      // Delete
      if (e.key === "Delete" || e.key === "Backspace") {
        if (!selectedNodeKey && selectedNodeKeys.length === 0) return;
        e.preventDefault();
        const selectedKeys =
          selectedNodeKeys.length > 0 ? selectedNodeKeys : selectedNodeKey ? [selectedNodeKey] : [];
        if (selectedKeys.length === 0 || !ast) return;

        // Selection keys come from React Flow's own scheme (`root-0`,
        // `root-1-then-0`, `root-3-do-0`, …) — the tree index path
        // from useASTToFlow. Walk the AST with the same indexing to
        // resolve back to nodes. Must include EVERY branch the canvas
        // descends into (then/else/elseif bodies + together's `blocks`
        // with their inner do bodies); without those, selecting an
        // inner node and pressing Delete silently does nothing because
        // the walker never reaches the AST node behind the canvas card.
        //
        // Set-Multiple bundles: `useASTToFlow` aggregates consecutive
        // set/assign/shorthand nodes into a single synthetic
        // `setMultipleNode` keyed `${parentKey}-${startIndex}-set-bundle`.
        // The bundle has no AST node of its own — selecting it and
        // pressing Delete must remove ALL underlying assignments.
        // Mirror the `isSetLike` predicate from useASTToFlow so the
        // walker expands these synthetic keys back to the actual AST
        // nodes the bundle represents.
        const isSetLike = (n: any): boolean => {
          if (!n) return false;
          if (n.type === "command" && (n.name === "set" || n.name === "assign")) return true;
          if (n.type === "assignment" || n.type === "shorthand") return true;
          return false;
        };
        // The block whose tab this is stays: only steps inside it are deleted here.
        const keySet = new Set(selectedKeys.filter((key) => key !== openBlock));
        const found: ASTNode[] = [];
        const walk = (nodes: ASTNode[], parentKey: string) => {
          nodes.forEach((node, i) => {
            const key = `${parentKey}-${i}`;
            if (keySet.has(key)) found.push(node);
            // Expand `${parentKey}-${i}-set-bundle` to every consecutive
            // set-like sibling starting at index `i`. Comments inside
            // the run are skipped (the bundle visualises them away too).
            if (keySet.has(`${key}-set-bundle`) && isSetLike(node)) {
              found.push(node);
              for (let j = i + 1; j < nodes.length; j++) {
                const sib: any = nodes[j];
                if (sib?.type === "comment") continue;
                if (isSetLike(sib)) {
                  found.push(sib);
                  continue;
                }
                break;
              }
            }
            const n = node as any;
            if (n.body) walk(n.body, key);
            if (n.thenBranch) walk(n.thenBranch, `${key}-then`);
            if (n.elseBranch) walk(n.elseBranch, `${key}-else`);
            if (Array.isArray(n.elseifBranches)) {
              n.elseifBranches.forEach((b: any, j: number) => {
                if (b?.body) walk(b.body, `${key}-elseif-${j}`);
              });
            }
            // `together` holds an array of `do` blocks under `.blocks`;
            // each gets its own canvas column with id `${parent}-do-${j}`.
            if (Array.isArray(n.blocks)) {
              n.blocks.forEach((doBlock: any, j: number) => {
                const doKey = `${key}-do-${j}`;
                if (keySet.has(doKey)) found.push(doBlock);
                if (doBlock?.body) walk(doBlock.body, doKey);
              });
            }
          });
        };
        walk(ast, astPrefix);
        if (found.length > 0) initiateDelete(found);
        return;
      }

      // Undo (Ctrl/Cmd+Z). Routes through the shared `onUndo` prop
      // when the host passes one — that path also fires the React
      // version-counter so context-menu enabled state stays in sync.
      if (isMod && !isShift && e.key === "z") {
        e.preventDefault();
        if (onUndo) {
          onUndo();
        } else if (undoStackRef.current.length > 0) {
          isUndoRedoRef.current = true;
          const prev = undoStackRef.current.pop()!;
          redoStackRef.current.push(script);
          onScriptChange?.(prev);
        }
        return;
      }

      // Redo (Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y).
      if ((isMod && isShift && e.key === "z") || (isMod && e.key === "y")) {
        e.preventDefault();
        if (onRedo) {
          onRedo();
        } else if (redoStackRef.current.length > 0) {
          isUndoRedoRef.current = true;
          const next = redoStackRef.current.pop()!;
          undoStackRef.current.push(script);
          onScriptChange?.(next);
        }
        return;
      }

      // Partial run
      if (e.key === "Enter" && isMod && isShift) {
        e.preventDefault();
        const keys =
          selectedNodeKeys.length > 0 ? selectedNodeKeys : selectedNodeKey ? [selectedNodeKey] : [];
        if (keys.length > 0 && onRunPartial) onRunPartial(keys);
        return;
      }

      // Full run
      if (e.key === "Enter" && !isMod && !isShift) {
        if (onRun && !isRunning) {
          e.preventDefault();
          onRun();
        }
        return;
      }

      // Arrow-key panning (only when nothing selected)
      if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (selectedNodeKey) return;
        e.preventDefault();
        if (!transformRef.current) return;
        const { positionX, positionY, scale } = transformRef.current.state;
        const step = isShift ? 80 : 30;
        let dx = 0,
          dy = 0;
        if (e.key === "ArrowUp") dy = step;
        if (e.key === "ArrowDown") dy = -step;
        if (e.key === "ArrowLeft") dx = step;
        if (e.key === "ArrowRight") dx = -step;
        transformRef.current.setTransform(positionX + dx, positionY + dy, scale, 100);
        transformRef.current.state = { positionX: positionX + dx, positionY: positionY + dy, scale };
        onTransformChange(transformRef.current);
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    zoomCenter,
    resetZoom,
    fitToView,
    zoomToSelection,
    selectedNodeKey,
    selectedNodeKeys,
    onTransformChange,
    onScriptChange,
    onRun,
    onRunPartial,
    isRunning,
    script,
    ast,
    astPrefix,
    openBlock,
    initiateDelete,
    transformRef,
    undoStackRef,
    redoStackRef,
    isUndoRedoRef,
    onUndo,
    onRedo,
  ]);

  // ── Middle mouse button pan ──
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let isMiddlePanning = false;
    let lastX = 0;
    let lastY = 0;

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        isMiddlePanning = true;
        lastX = e.clientX;
        lastY = e.clientY;
        container.style.cursor = "grab";
      }
    };
    const handleMouseMove = (e: MouseEvent) => {
      if (!isMiddlePanning || !transformRef.current) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const { positionX, positionY, scale } = transformRef.current.state;
      const newX = positionX + dx;
      const newY = positionY + dy;
      transformRef.current.setTransform(newX, newY, scale, 0);
      transformRef.current.state = { positionX: newX, positionY: newY, scale };
      container.style.cursor = "grabbing";
    };
    const handleMouseUp = (e: MouseEvent) => {
      if (e.button === 1 && isMiddlePanning) {
        isMiddlePanning = false;
        container.style.cursor = "";
        onTransformChange(transformRef.current);
      }
    };

    container.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      container.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [onTransformChange, containerRef, transformRef]);
}
