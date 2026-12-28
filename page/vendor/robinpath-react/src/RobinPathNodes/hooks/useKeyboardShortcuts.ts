import { useEffect } from "react";
import type { ASTNode } from "../types";
import { findNodeInAST } from "../utils/astUtils";
import type { NodeClipboard } from "../atoms";

interface NodeOperations {
  copyNodeDirect: (node: ASTNode, nodeKey: string, multiNodes?: ASTNode[]) => void;
  cutNodeDirect: (node: ASTNode, nodeKey: string, multiNodes?: ASTNode[]) => void;
  deleteNodeDirect: (node: ASTNode, multiNodes?: ASTNode[]) => void;
  duplicateNodeDirect: (node: ASTNode, nodeKey: string) => void;
  pasteNodeDirect: (node: ASTNode, position: "before" | "after") => void;
}

interface SelectionState {
  selectedNodeKey: string | null;
  selectedNodeKeys: string[];
  internalSelectedNode: ASTNode | null;
}

interface SelectionSetters {
  setSelectedNodeKey: (key: string | null) => void;
  setSelectedNodeKeys: (keys: string[]) => void;
  setInternalSelectedNode: (node: ASTNode | null) => void;
}

interface UseKeyboardShortcutsOptions {
  ast: ASTNode[];
  /** The key of the block whose tab is open, if it is one. */
  openBlock?: string;
  clipboard: NodeClipboard | null;
  selection: SelectionState;
  selectionSetters: SelectionSetters;
  nodeOperations: NodeOperations;
  /**
   * Append the clipboard at the end of the currently-visible scope.
   * Triggered when Ctrl/Cmd+V fires with no node selected — main tab
   * appends to root, sub-tabs append to the anchor's body.
   */
  pasteAtEnd?: () => void;
}

/**
 * Hook for handling keyboard shortcuts for node operations.
 * Supports copy, cut, paste, duplicate, and delete operations.
 */
export function useKeyboardShortcuts({
  ast,
  openBlock,
  clipboard,
  selection,
  selectionSetters,
  nodeOperations,
  pasteAtEnd,
}: UseKeyboardShortcutsOptions): void {
  const { selectedNodeKey, selectedNodeKeys, internalSelectedNode } = selection;
  const { setSelectedNodeKey, setSelectedNodeKeys, setInternalSelectedNode } = selectionSetters;
  const {
    copyNodeDirect,
    cutNodeDirect,
    deleteNodeDirect,
    duplicateNodeDirect,
    pasteNodeDirect,
  } = nodeOperations;

  useEffect(() => {
    const handleKeyboardShortcuts = (e: KeyboardEvent) => {
      // Skip if typing in an input field — and any time the user is
      // inside an editor/navigator/dev panel surface where Cmd+C/V/X
      // need to act on text or list rows, not on AST nodes. Without
      // these extra safe zones, Cmd+C with the cursor over the
      // navigator or node-editor body silently called preventDefault
      // and broke native copy/paste even though the user wasn't
      // operating on the canvas.
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable ||
        target.closest(".ace_editor") ||
        target.closest(".monaco-editor") ||
        target.closest(".panel-rp-node-editor") ||
        target.closest(".pane-rp-ast-navigator") ||
        target.closest(".comp-rp-dev-tool__column") ||
        target.closest(".comp-rp-dev-panel-host") ||
        // Browser-native text selection in progress (drag-select on a
        // pre/code block, the Result tab's value, etc.). Treat
        // Cmd+C as "copy that text" and bail out.
        ((e.key === "c" || e.key === "C") && (window.getSelection()?.toString().length ?? 0) > 0);
      if (isInput) return;

      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      // No-selection paste fallback. When the user hits Ctrl/Cmd+V on
      // an empty pane (no node selected), append the clipboard at the
      // end of the current scope rather than no-op'ing — matches how
      // text editors append on plain V with caret at end of doc.
      if (!selectedNodeKey && selectedNodeKeys.length === 0) {
        if (cmdOrCtrl && e.key === "v" && !e.shiftKey && clipboard && pasteAtEnd) {
          e.preventDefault();
          pasteAtEnd();
        }
        return;
      }

      // The block whose tab this is, chosen when the tab opens, is not deleted
      // or cut from inside: only steps in it are.
      const removes = e.key === "Delete" || e.key === "Backspace" || (cmdOrCtrl && e.key === "x");
      const keys = removes ? selectedNodeKeys.filter((key) => key !== openBlock) : selectedNodeKeys;
      if (removes && keys.length === 0 && selectedNodeKey === openBlock) return;

      // Get the selected node(s)
      let targetNode = internalSelectedNode;
      let targetNodes: ASTNode[] = [];

      if (keys.length > 0) {
        // Multi-selection
        targetNodes = keys
          .map((key) => findNodeInAST(key, ast))
          .filter(Boolean) as ASTNode[];
        targetNode = targetNodes[0] || null;
      } else if (selectedNodeKey && !targetNode) {
        targetNode = findNodeInAST(selectedNodeKey, ast);
      }

      if (!targetNode) return;

      // Ctrl/Cmd+C: Copy
      if (cmdOrCtrl && e.key === "c" && !e.shiftKey) {
        e.preventDefault();
        copyNodeDirect(targetNode, selectedNodeKey || selectedNodeKeys[0], targetNodes);
        return;
      }

      // Ctrl/Cmd+X: Cut
      if (cmdOrCtrl && e.key === "x" && !e.shiftKey) {
        e.preventDefault();
        cutNodeDirect(targetNode, selectedNodeKey || selectedNodeKeys[0], targetNodes);
        // Clear selection after cut
        setSelectedNodeKey(null);
        setSelectedNodeKeys([]);
        setInternalSelectedNode(null);
        return;
      }

      // Ctrl/Cmd+V: Paste After
      if (cmdOrCtrl && e.key === "v" && !e.shiftKey) {
        if (clipboard) {
          e.preventDefault();
          pasteNodeDirect(targetNode, "after");
        }
        return;
      }

      // Ctrl/Cmd+Shift+V: Paste Before
      if (cmdOrCtrl && e.key === "v" && e.shiftKey) {
        if (clipboard) {
          e.preventDefault();
          pasteNodeDirect(targetNode, "before");
        }
        return;
      }

      // Ctrl/Cmd+D: Duplicate
      if (cmdOrCtrl && e.key === "d") {
        e.preventDefault();
        duplicateNodeDirect(targetNode, selectedNodeKey || selectedNodeKeys[0]);
        return;
      }

      // Delete or Backspace: Delete
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteNodeDirect(targetNode, targetNodes);
        // Clear selection after delete
        setSelectedNodeKey(null);
        setSelectedNodeKeys([]);
        setInternalSelectedNode(null);
        return;
      }
    };

    window.addEventListener("keydown", handleKeyboardShortcuts);

    return () => {
      window.removeEventListener("keydown", handleKeyboardShortcuts);
    };
  }, [
    selectedNodeKey,
    selectedNodeKeys,
    internalSelectedNode,
    ast,
    openBlock,
    clipboard,
    copyNodeDirect,
    cutNodeDirect,
    deleteNodeDirect,
    duplicateNodeDirect,
    pasteNodeDirect,
    pasteAtEnd,
    setSelectedNodeKey,
    setSelectedNodeKeys,
    setInternalSelectedNode,
  ]);
}
