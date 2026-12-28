import { useCallback, useMemo } from 'react';
import { useAtom, useSetAtom, useAtomValue } from 'jotai';
import type { ASTNode } from '../types';
import { extractCodeFromNode } from '../utils/codeExtraction';
import { isDoNode } from '../types/astNodeTypes';
import { rangeForNode, deleteRangesFromScript } from '../utils/scriptOps';
import {
  contextMenuAtom,
  astAtom,
  scriptAtom,
  nodeClipboardAtom,
  type NodeClipboard,
} from '../atoms';

// Helper to find parent node by nodeKey
function findParentNode(nodeKey: string, ast: ASTNode[]): ASTNode | null {
  // Parse the nodeKey to find parent path
  // Format: "root-0-body-1" means: root[0].body[1]
  const parts = nodeKey.split('-');
  if (parts.length < 3) return null; // Top-level node, no parent block

  // Remove the last index to get parent path
  // e.g., "root-0-body-1" -> we want "root-0" (the parent)
  let current: ASTNode[] | ASTNode | undefined = ast;

  for (let i = 1; i < parts.length - 2; i += 2) {
    const idx = parseInt(parts[i], 10);
    const prop = parts[i + 1];

    if (Array.isArray(current)) {
      current = current[idx];
    }
    if (current && typeof current === 'object' && prop) {
      current = (current as Record<string, unknown>)[prop] as ASTNode[] | ASTNode | undefined;
    }
  }

  // Get the parent node index
  const parentIdx = parseInt(parts[parts.length - 3] || parts[1], 10);
  if (Array.isArray(current)) {
    return current[parentIdx] || null;
  }

  return null;
}

// Check if node is inside a do block
function isInsideDoBlock(nodeKey: string, ast: ASTNode[]): boolean {
  // If nodeKey doesn't contain "body", it's at root level
  if (!nodeKey.includes('-body-')) return false;

  const parent = findParentNode(nodeKey, ast);
  return parent?.type === 'do';
}

// Use isDoNode from types/astNodeTypes.ts instead of local function

interface UseNodeContextMenuOptions {
  script?: string;
  onScriptChange?: (script: string) => void;
  onNodeSelect?: (nodeInfo: { node: ASTNode; key: string } | null) => void;
}

export function useNodeContextMenu(options: UseNodeContextMenuOptions = {}) {
  const { script: scriptProp, onScriptChange, onNodeSelect } = options;
  const [contextMenu, setContextMenu] = useAtom(contextMenuAtom);
  const clipboard = useAtomValue(nodeClipboardAtom);
  const setClipboard = useSetAtom(nodeClipboardAtom);
  const [ast] = useAtom(astAtom);
  const [scriptFromAtom] = useAtom(scriptAtom);
  // Use script prop if provided, otherwise fall back to scriptAtom
  const script = scriptProp ?? scriptFromAtom;

  // Code extraction uses codePos from AST nodes + the script text

  const openContextMenu = useCallback((
    e: React.MouseEvent,
    node: ASTNode,
    nodeKey: string,
    multiNodes?: ASTNode[],
    multiNodeKeys?: string[]
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      isOpen: true,
      position: { x: e.clientX, y: e.clientY },
      nodeKey,
      node,
      nodeKeys: multiNodeKeys || [nodeKey],
      nodes: multiNodes || [node],
    });
  }, [setContextMenu]);

  const closeContextMenu = useCallback(() => {
    setContextMenu({
      isOpen: false,
      position: { x: 0, y: 0 },
      nodeKey: null,
      node: null,
      nodeKeys: [],
      nodes: [],
    });
  }, [setContextMenu]);

  const copyNode = useCallback(async () => {
    // Handle multi-selection
    const nodesToCopy = contextMenu.nodes.length > 0 ? contextMenu.nodes : (contextMenu.node ? [contextMenu.node] : []);
    if (nodesToCopy.length === 0) return;

    try {
      // Convert all nodes to code
      const codes: string[] = [];
      for (const node of nodesToCopy) {
        const code = extractCodeFromNode(node, script);
        if (code) {
          codes.push((code || '').trim());
        }
      }

      if (codes.length === 0) {
        console.error('Failed to reconstruct code from nodes');
        return;
      }

      const combinedCode = codes.join('\n');
      setClipboard({
        code: combinedCode,
        nodeType: nodesToCopy.length === 1 ? nodesToCopy[0].type : 'multiple',
        isCut: false,
        sourceNodeKey: contextMenu.nodeKey,
      });

      // Also copy to system clipboard
      await navigator.clipboard.writeText(combinedCode);
    } catch (error) {
      console.error('Failed to copy node:', error);
    }
  }, [contextMenu.node, contextMenu.nodes, contextMenu.nodeKey, setClipboard]);

  const cutNode = useCallback(async () => {
    // Snapshot the nodes/key NOW. The menu auto-closes after this
    // callback fires (handleItemClick → onClose), which clears the
    // contextMenu atom; if we deferred reading until after the
    // clipboard awaits, separately-memoized deleters would see an
    // empty contextMenu and skip the delete (the "cut copies but
    // doesn't remove the original" bug).
    const nodesToCut = contextMenu.nodes.length > 0 ? contextMenu.nodes : (contextMenu.node ? [contextMenu.node] : []);
    const sourceKey = contextMenu.nodeKey;
    if (nodesToCut.length === 0) return;

    try {
      const codes: string[] = [];
      for (const node of nodesToCut) {
        const code = extractCodeFromNode(node, script);
        if (code) codes.push((code || '').trim());
      }
      if (codes.length === 0) {
        console.error('Failed to reconstruct code from nodes');
        return;
      }

      const combinedCode = codes.join('\n');
      setClipboard({
        code: combinedCode,
        nodeType: nodesToCut.length === 1 ? nodesToCut[0].type : 'multiple',
        isCut: true,
        sourceNodeKey: sourceKey,
      });

      // Copy to system clipboard (best-effort — keep going on failure)
      try {
        await navigator.clipboard.writeText(combinedCode);
      } catch {
        // permission denied / no focus — ignore; internal clipboard atom
        // is what paste actually reads from
      }

      // Inline delete using the snapshotted nodesToCut so a stale
      // contextMenu closure can't make this a no-op. Goes through
      // rangeForNode so block-style nodes (do/enddo, if/endif, …),
      // decorators, and leading comments get the same treatment they
      // do for the normal Delete path.
      const ranges = nodesToCut
        .map((n) => rangeForNode(n, script))
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (ranges.length > 0) {
        const newScript = deleteRangesFromScript(script, ranges);
        onScriptChange?.(newScript);
      }
    } catch (error) {
      console.error('Failed to cut node:', error);
    }
  }, [contextMenu.node, contextMenu.nodes, contextMenu.nodeKey, script, onScriptChange, setClipboard]);

  const deleteNodeFromScript = useCallback(async () => {
    const nodesToDelete = contextMenu.nodes.length > 0 ? contextMenu.nodes : (contextMenu.node ? [contextMenu.node] : []);
    if (nodesToDelete.length === 0) return;

    // Route through scriptOps.rangeForNode so block closers
    // (do/enddo, if/endif, for/endfor, …), decorators, and leading
    // comments are all included — same path the canvas Delete button
    // and keyboard Delete use.
    const ranges = nodesToDelete
      .map((n) => rangeForNode(n, script))
      .filter((r): r is NonNullable<typeof r> => r !== null);
    if (ranges.length === 0) return;

    const newScript = deleteRangesFromScript(script, ranges);
    onScriptChange?.(newScript);
  }, [contextMenu.node, contextMenu.nodes, script, onScriptChange]);

  const pasteNode = useCallback(async (position: 'before' | 'after' | 'replace') => {
    if (!clipboard || !contextMenu.node || !contextMenu.node.codePos) return;

    const lines = script.split('\n');
    const { startRow, endRow } = contextMenu.node.codePos;

    let newLines: string[];
    const clipboardLines = clipboard.code.split('\n');

    if (position === 'before') {
      // Insert before the current node
      newLines = [
        ...lines.slice(0, startRow),
        ...clipboardLines,
        ...lines.slice(startRow),
      ];
    } else if (position === 'after') {
      // Insert after the current node
      newLines = [
        ...lines.slice(0, endRow + 1),
        ...clipboardLines,
        ...lines.slice(endRow + 1),
      ];
    } else {
      // Replace the current node
      newLines = [
        ...lines.slice(0, startRow),
        ...clipboardLines,
        ...lines.slice(endRow + 1),
      ];
    }

    const newScript = newLines.join('\n');
    onScriptChange?.(newScript);

    // Clear cut clipboard after paste
    if (clipboard.isCut) {
      setClipboard(null);
    }
  }, [clipboard, contextMenu.node, script, onScriptChange, setClipboard]);

  const deleteNode = useCallback(async () => {
    await deleteNodeFromScript();
  }, [deleteNodeFromScript]);

  const duplicateNode = useCallback(async () => {
    if (!contextMenu.node || !contextMenu.node.codePos || !contextMenu.nodeKey) return;

    try {
      // Convert the node to code
      const code = extractCodeFromNode(contextMenu.node, script);
      if (!code) {
        console.error('Failed to reconstruct code from node');
        return;
      }

      // Insert the duplicated code after the current node
      const lines = (script || '').split('\n');
      const { endRow } = contextMenu.node.codePos;
      const codeLines = (code || '').trim().split('\n');

      const newLines = [
        ...lines.slice(0, endRow + 1),
        ...codeLines,
        ...lines.slice(endRow + 1),
      ];

      const newScript = newLines.join('\n');
      onScriptChange?.(newScript);

      // Calculate the key for the duplicated node (next sibling)
      // Original key format: "root-0", "root-1", "root-0-then-2", etc.
      // The duplicated node's key is the original key with incremented last index
      const keyParts = contextMenu.nodeKey.split('-');
      const lastIndex = parseInt(keyParts[keyParts.length - 1], 10);
      keyParts[keyParts.length - 1] = String(lastIndex + 1);
      const newNodeKey = keyParts.join('-');

      // Select the duplicated node after AST updates
      if (onNodeSelect) {
        setTimeout(() => {
          // Pass a placeholder node - the parent will find the actual node from AST
          onNodeSelect({ node: contextMenu.node!, key: newNodeKey });
        }, 100);
      }
    } catch (error) {
      console.error('Failed to duplicate node:', error);
    }
  }, [contextMenu.node, contextMenu.nodeKey, script, onScriptChange, onNodeSelect]);

  const wrapAsGroup = useCallback(async (title?: string, description?: string) => {
    // Handle multi-selection or single selection
    const nodesToWrap = contextMenu.nodes.length > 0 ? contextMenu.nodes : (contextMenu.node ? [contextMenu.node] : []);
    if (nodesToWrap.length === 0) return;

    // Filter nodes with valid codePos and sort by startRow ascending
    const nodesWithPos = nodesToWrap
      .filter(node => node.codePos)
      .sort((a, b) => (a.codePos?.startRow || 0) - (b.codePos?.startRow || 0));

    if (nodesWithPos.length === 0) return;

    // Get the range of lines to wrap
    const firstNode = nodesWithPos[0];
    const lastNode = nodesWithPos[nodesWithPos.length - 1];
    const startRow = firstNode.codePos!.startRow;
    const endRow = lastNode.codePos!.endRow;

    const lines = script.split('\n');
    const firstLine = lines[startRow] || '';
    const indentMatch = firstLine.match(/^(\s*)/);
    const baseIndent = indentMatch ? indentMatch[1] : '';

    // Indent the original lines in-place by adding 2 spaces
    const wrappedLines = lines.slice(startRow, endRow + 1).map(line =>
      line.trim() ? '  ' + line : ''
    );

    // Build decorator lines
    const decoratorLines: string[] = [];
    if (title) {
      decoratorLines.push(baseIndent + `@title "${title}"`);
    }
    if (description) {
      decoratorLines.push(baseIndent + `@description "${description}"`);
    }

    // Build the new script with decorators and do/enddo wrapper
    const newLines = [
      ...lines.slice(0, startRow),
      ...decoratorLines,
      baseIndent + 'do',
      ...wrappedLines,
      baseIndent + 'enddo',
      ...lines.slice(endRow + 1),
    ];

    const newScript = newLines.join('\n');
    onScriptChange?.(newScript);
  }, [contextMenu.node, contextMenu.nodes, script, onScriptChange]);

  const unwrapGroup = useCallback(async () => {
    if (!contextMenu.node || !contextMenu.node.codePos) return;

    const node = contextMenu.node;
    if (!isDoNode(node) && node.type !== 'node') return;

    const body = node.body || [];
    if (!node.codePos) return;
    if (body.length === 0) {
      // Empty do block - just remove do/enddo lines
      const { startRow, endRow } = node.codePos;
      const lines = script.split('\n');
      const newLines = [...lines.slice(0, startRow), ...lines.slice(endRow + 1)];
      onScriptChange?.(newLines.join('\n'));
      return;
    }

    // Get the do block's position and indentation
    const { startRow, endRow } = node.codePos;
    const lines = script.split('\n');
    const doLine = lines[startRow] || '';
    const indentMatch = doLine.match(/^(\s*)/);
    const baseIndent = indentMatch ? indentMatch[1] : '';

    // Reconstruct body content with base indentation
    const unwrappedLines: string[] = [];
    for (const bodyNode of body) {
      const code = extractCodeFromNode(bodyNode, script);
      if (code) {
        const codeLines = code.split('\n');
        for (const line of codeLines) {
          // Add base indent to each line (reconstructed code has no indent)
          unwrappedLines.push(baseIndent + line);
        }
      }
    }

    // Build new script without do/enddo
    const newLines = [
      ...lines.slice(0, startRow),
      ...unwrappedLines,
      ...lines.slice(endRow + 1),
    ];

    const newScript = newLines.join('\n');
    onScriptChange?.(newScript);
  }, [contextMenu.node, script, onScriptChange]);

  // Check if wrapping is allowed (not already inside a do block)
  const canWrapAsGroup = useMemo(() => {
    const nodeKeys = contextMenu.nodeKeys.length > 0
      ? contextMenu.nodeKeys
      : (contextMenu.nodeKey ? [contextMenu.nodeKey] : []);

    if (nodeKeys.length === 0) return false;

    // Check if any selected node is inside a do block
    for (const nodeKey of nodeKeys) {
      if (isInsideDoBlock(nodeKey, ast)) {
        return false;
      }
    }

    return true;
  }, [contextMenu.nodeKey, contextMenu.nodeKeys, ast]);

  // Check if unwrapping is allowed (single do block selected)
  const canUnwrapGroup = useMemo(() => {
    // Only for single selection
    if (contextMenu.nodeKeys && contextMenu.nodeKeys.length > 1) return false;
    return isDoNode(contextMenu.node) || contextMenu.node?.type === 'node';
  }, [contextMenu.node, contextMenu.nodeKeys]);

  // Keyboard-friendly versions that accept node/nodeKey directly
  const copyNodeDirect = useCallback(async (node: ASTNode, nodeKey: string, nodes: ASTNode[] = []) => {
    const nodesToCopy = nodes.length > 0 ? nodes : [node];
    if (nodesToCopy.length === 0) return;

    try {
      const codes: string[] = [];
      for (const n of nodesToCopy) {
        const code = extractCodeFromNode(n, script);
        if (code) {
          codes.push((code || '').trim());
        }
      }

      if (codes.length === 0) return;

      const combinedCode = codes.join('\n');
      setClipboard({
        code: combinedCode,
        nodeType: nodesToCopy.length === 1 ? nodesToCopy[0].type : 'multiple',
        isCut: false,
        sourceNodeKey: nodeKey,
      });

      await navigator.clipboard.writeText(combinedCode);
    } catch (error) {
      console.error('Failed to copy node:', error);
    }
  }, [setClipboard]);

  const deleteNodeDirect = useCallback(async (node: ASTNode, nodes: ASTNode[] = []) => {
    const nodesToDelete = nodes.length > 0 ? nodes : [node];
    if (nodesToDelete.length === 0) return;

    const ranges = nodesToDelete
      .map((n) => rangeForNode(n, script))
      .filter((r): r is NonNullable<typeof r> => r !== null);
    if (ranges.length === 0) return;

    const newScript = deleteRangesFromScript(script, ranges);
    onScriptChange?.(newScript);
  }, [script, onScriptChange]);

  const cutNodeDirect = useCallback(async (node: ASTNode, nodeKey: string, nodes: ASTNode[] = []) => {
    const nodesToCut = nodes.length > 0 ? nodes : [node];
    if (nodesToCut.length === 0) return;

    try {
      const codes: string[] = [];
      for (const n of nodesToCut) {
        const code = extractCodeFromNode(n, script);
        if (code) {
          codes.push((code || '').trim());
        }
      }

      if (codes.length === 0) return;

      const combinedCode = codes.join('\n');
      setClipboard({
        code: combinedCode,
        nodeType: nodesToCut.length === 1 ? nodesToCut[0].type : 'multiple',
        isCut: true,
        sourceNodeKey: nodeKey,
      });

      await navigator.clipboard.writeText(combinedCode);
      await deleteNodeDirect(node, nodes);
    } catch (error) {
      console.error('Failed to cut node:', error);
    }
  }, [setClipboard, deleteNodeDirect]);

  const duplicateNodeDirect = useCallback(async (node: ASTNode, nodeKey: string) => {
    if (!node || !node.codePos || !nodeKey) return;

    try {
      const code = extractCodeFromNode(node, script);
      if (!code) return;

      const lines = (script || '').split('\n');
      const { endRow } = node.codePos;
      const codeLines = (code || '').trim().split('\n');

      const newLines = [
        ...lines.slice(0, endRow + 1),
        ...codeLines,
        ...lines.slice(endRow + 1),
      ];

      const newScript = newLines.join('\n');
      onScriptChange?.(newScript);

      const keyParts = nodeKey.split('-');
      const lastIndex = parseInt(keyParts[keyParts.length - 1], 10);
      keyParts[keyParts.length - 1] = String(lastIndex + 1);
      const newNodeKey = keyParts.join('-');

      if (onNodeSelect) {
        setTimeout(() => {
          onNodeSelect({ node, key: newNodeKey });
        }, 100);
      }
    } catch (error) {
      console.error('Failed to duplicate node:', error);
    }
  }, [script, onScriptChange, onNodeSelect]);

  const pasteNodeDirect = useCallback(async (node: ASTNode, position: 'before' | 'after') => {
    if (!clipboard || !node || !node.codePos) return;

    const lines = script.split('\n');
    const { startRow, endRow } = node.codePos;
    const clipboardLines = clipboard.code.split('\n');

    // Get indentation from target node
    const targetLine = lines[startRow] || '';
    const targetIndent = targetLine.match(/^(\s*)/)?.[1] || '';

    // Find and strip base indentation from clipboard content
    const nonEmptyLines = clipboardLines.filter(line => line.trim());
    const baseIndent = nonEmptyLines.length > 0
      ? nonEmptyLines.reduce((min, line) => {
          const indent = line.match(/^(\s*)/)?.[1] || '';
          return indent.length < min.length ? indent : min;
        }, nonEmptyLines[0].match(/^(\s*)/)?.[1] || '')
      : '';

    // Re-indent clipboard lines
    const indentedClipboardLines = clipboardLines.map(line => {
      if (!line.trim()) return '';
      const stripped = line.startsWith(baseIndent) ? line.slice(baseIndent.length) : line;
      return targetIndent + stripped;
    });

    let newLines: string[];

    if (position === 'before') {
      newLines = [
        ...lines.slice(0, startRow),
        ...indentedClipboardLines,
        ...lines.slice(startRow),
      ];
    } else {
      newLines = [
        ...lines.slice(0, endRow + 1),
        ...indentedClipboardLines,
        ...lines.slice(endRow + 1),
      ];
    }

    const newScript = newLines.join('\n');
    onScriptChange?.(newScript);

    if (clipboard.isCut) {
      setClipboard(null);
    }
  }, [clipboard, script, onScriptChange, setClipboard]);

  return {
    contextMenu,
    clipboard,
    openContextMenu,
    closeContextMenu,
    copyNode,
    cutNode,
    deleteNode,
    duplicateNode,
    wrapAsGroup,
    canWrapAsGroup,
    unwrapGroup,
    canUnwrapGroup,
    pasteBefore: () => pasteNode('before'),
    pasteAfter: () => pasteNode('after'),
    replaceNode: () => pasteNode('replace'),
    hasClipboard: clipboard !== null,
    // Keyboard-friendly direct versions
    copyNodeDirect,
    cutNodeDirect,
    deleteNodeDirect,
    duplicateNodeDirect,
    pasteNodeDirect,
  };
}
