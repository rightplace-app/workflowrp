import { useEffect, useCallback, useRef } from "react";
import { useAtom, useSetAtom, useAtomValue } from "jotai";
import type { ASTNode } from "../types";
import {
  findNodeInAST,
  findNodeByPosition,
  findParentBlock,
  buildNodeMap,
} from "../utils/astUtils";
import { getNodeLabel, formatExpr } from "../utils/nodeUtils";
import {
  internalSelectedNodeAtom,
  selectedNodeKeyAtom,
  selectedNodeKeysAtom,
  selectedNodeFromEditorAstAtom,
  selectedNodeCodePosAtom,
  astAtom,
  extractedFunctionsAtom,
  eventASTAtom,
  onNodeClickAtom,
  onNodeDoubleClickAtom,
  nodeMapAtom,
  tabsAtom,
  activeTabAtom,
  expandedNodesAtom,
  devToolSelectedNodeKeyAtom,
  lastClickPositionAtom,
} from "../atoms";

export function useNodeSelection(
  externalSelectedNode: ASTNode | undefined,
  onNodeSelect?: (node: ASTNode | null) => void
) {
  // Use atoms for selected node state
  const [internalSelectedNode, setInternalSelectedNode] = useAtom(
    internalSelectedNodeAtom
  );

  // Get selected node from editor AST atom (automatically updates when editorAst changes)
  const selectedNodeFromEditorAst = useAtomValue(selectedNodeFromEditorAstAtom);

  const [selectedNodeKey, setSelectedNodeKey] = useAtom(selectedNodeKeyAtom);
  const setSelectedNodeKeys = useSetAtom(selectedNodeKeysAtom);
  // Day-4 note: `editorAst` and `ast` are now the SAME atom (collapsed).
  // Two reads remain so call-sites that distinguish editor vs main AST
  // can be migrated incrementally in a later phase without disturbing
  // useNodeSelection's downstream contract.
  const editorAst = useAtomValue(astAtom);
  const ast = useAtomValue(astAtom);
  const extractedFunctions = useAtomValue(extractedFunctionsAtom);
  const eventAST = useAtomValue(eventASTAtom);

  const setOnNodeClick = useSetAtom(onNodeClickAtom);
  const setOnNodeDoubleClick = useSetAtom(onNodeDoubleClickAtom);
  const setDevToolSelectedNodeKey = useSetAtom(devToolSelectedNodeKeyAtom);
  const setLastClickPosition = useSetAtom(lastClickPositionAtom);

  // Tabs state needed for handleNodeSelectWithTab
  const [tabs, setTabs] = useAtom(tabsAtom);
  const [activeTab, setActiveTab] = useAtom(activeTabAtom);
  const setExpandedNodes = useSetAtom(expandedNodesAtom);

  // Sync internalSelectedNode when selectedNodeKey or ast changes (to restore from localStorage)
  useEffect(() => {
    // Synthetic SET-MULTIPLE bundle keys (`<parentKey>-<idx>-set-bundle`)
    // never live in the AST or the nodeMap — they're constructed at
    // canvas-render time. Without this guard the lookup below fails,
    // the 50ms timeout fallback fires `setInternalSelectedNode(null)`,
    // and the editor panel unmounts ~150ms after a bundle click
    // (visible to users as a flicker). The click handler in
    // RobinPathGraphSection already sets `internalSelectedNode` to
    // the synthesized bundle directly, so we don't need this hook
    // to do any sync work for that key shape.
    if (selectedNodeKey && selectedNodeKey.endsWith("-set-bundle")) {
      return;
    }
    if (selectedNodeKey && ast && ast.length > 0 && (externalSelectedNode === undefined || externalSelectedNode === null)) {
      let foundNode: ASTNode | null = null;

      // Check for special keys (func-, event-)
      if (selectedNodeKey.startsWith("func-")) {
        // Find the function definition by checking if key starts with func-NAME
        const func = extractedFunctions.find(f => selectedNodeKey.startsWith(`func-${f.name}`));
        
        if (func) {
          const tabKey = `func-${func.name}`;
          if (selectedNodeKey === tabKey) {
            // It's the function itself (the define node)
            // But extractedFunctions doesn't store the define node itself, it stores metadata
            // We construct a fake define node or find it in the main AST?
            // Actually RobinPathGraphSection constructs a node on the fly for the tab.
            // Let's try to find the node in the function body
             const body = func.body || [];
             foundNode = findNodeInAST(selectedNodeKey, body, tabKey);
          } else {
             const body = func.body || [];
             foundNode = findNodeInAST(selectedNodeKey, body, tabKey);
          }
        }
      } else if (selectedNodeKey.startsWith("event-")) {
         // Format: event-Index-ChildIndex
         const parts = selectedNodeKey.split("-");
         if (parts.length >= 2) {
           const eventIndex = parseInt(parts[1], 10);
           if (!isNaN(eventIndex) && eventAST && eventAST[eventIndex]) {
             const eventNode = eventAST[eventIndex];
             // If key is just event-Index, it's the event node itself
             if (selectedNodeKey === `event-${eventIndex}`) {
               foundNode = eventNode;
             } else {
               // Search in body
               const body = eventNode.body || [];
               foundNode = findNodeInAST(selectedNodeKey, body, `event-${eventIndex}`);
             }
           }
         }
      } else {
        // Standard node in main AST
        foundNode = findNodeInAST(selectedNodeKey, ast);
      }

      if (foundNode) {
        if (foundNode !== internalSelectedNode) {
          setInternalSelectedNode(foundNode);
        }
      } else {
        // Node might not be found immediately (e.g., in nested structures or comment groups)
        // Check nodeMapRef after a render cycle
        const timeoutId = setTimeout(() => {
          const nodeFromMap = nodeMapRef.current.get(selectedNodeKey);
          if (nodeFromMap) {
            if (externalSelectedNode === undefined) {
              setInternalSelectedNode(nodeFromMap.node);
            }
          } else {
            // DO NOT clear selectedNodeKey here to avoid clearing it during initial loads
            // Only clear internal state
            if (externalSelectedNode === undefined) {
              setInternalSelectedNode(null);
            }
          }
        }, 50);
        return () => clearTimeout(timeoutId);
      }
    }
  }, [selectedNodeKey, ast, extractedFunctions, eventAST, externalSelectedNode, internalSelectedNode, setInternalSelectedNode]);


  // Use external selectedNode if provided, otherwise prefer selectedNodeFromEditorAst
  // (which is always up-to-date with regenerated AST), fallback to internalSelectedNode
  const effectiveSelectedNode =
    externalSelectedNode !== undefined
      ? externalSelectedNode
      : selectedNodeFromEditorAst || internalSelectedNode;

  // Update selectedNode when AST changes (from script updates in RobinPathEditor) - using atoms
  const [selectedNodeCodePos, setSelectedNodeCodePos] = useAtom(
    selectedNodeCodePosAtom
  );

  useEffect(() => {
    if (effectiveSelectedNode && effectiveSelectedNode.codePos) {
      const codePos = effectiveSelectedNode.codePos;
      setSelectedNodeCodePos({
        startRow: codePos.startRow,
        startCol: codePos.startCol,
        endRow: codePos.endRow,
        endCol: codePos.endCol,
        type: effectiveSelectedNode.type,
      });
    } else {
      setSelectedNodeCodePos(null);
    }
  }, [effectiveSelectedNode, setSelectedNodeCodePos]);

  // Update selectedNode when AST changes (script was updated)
  const nodeMapRef = useRef<Map<string, { node: ASTNode; key: string }>>(
    new Map()
  );
  // Need to sync ref with atom for the effect below
  const nodeMap = useAtomValue(nodeMapAtom);
  useEffect(() => {
    nodeMapRef.current = nodeMap;
  }, [nodeMap]);

  // Handle node selection from external source (e.g., editor click)
  useEffect(() => {
    // Only handle external selection if externalSelectedNode is provided
    if (externalSelectedNode === undefined) {
      return;
    }

    if (externalSelectedNode) {
      // Find the key for this node by searching nodeMapRef
      const findNodeKey = (): string | null => {
        let foundKey: string | null = null;

        const selectedCodePos = externalSelectedNode.codePos;

        for (const [key, { node }] of nodeMapRef.current.entries()) {
          // Compare nodes by reference first
          if (node === externalSelectedNode) {
            foundKey = key;
            break;
          }

          // Also check by codePos if nodes match (for when node reference changes)
          const nodeCodePos = node.codePos;
          if (
            nodeCodePos &&
            selectedCodePos &&
            nodeCodePos.startRow === selectedCodePos.startRow &&
            nodeCodePos.startCol === selectedCodePos.startCol &&
            nodeCodePos.endRow === selectedCodePos.endRow &&
            nodeCodePos.endCol === selectedCodePos.endCol &&
            node.type === externalSelectedNode.type
          ) {
            foundKey = key;
            break;
          }
        }

        return foundKey;
      };

      // Try to find the key immediately
      let foundKey = findNodeKey();

      if (foundKey && foundKey !== selectedNodeKey) {
        setSelectedNodeKey(foundKey);
        return;
      }

      // If not found or nodeMapRef is empty, wait for next render cycle
      // Use requestAnimationFrame to wait for DOM to update, then try again
      let rafId: number | null = null;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;

      const tryFindKey = () => {
        // Check if nodeMapRef has been populated
        if (nodeMapRef.current.size === 0) {
          // Still empty, try again after a delay
          timeoutId = setTimeout(() => {
            foundKey = findNodeKey();
            if (foundKey && foundKey !== selectedNodeKey) {
              setSelectedNodeKey(foundKey);
            }
          }, 50);
          return;
        }

        foundKey = findNodeKey();
        if (foundKey && foundKey !== selectedNodeKey) {
          setSelectedNodeKey(foundKey);
        } else if (!foundKey) {
          // If still not found after nodeMapRef is populated, try one more time
          timeoutId = setTimeout(() => {
            foundKey = findNodeKey();
            if (foundKey && foundKey !== selectedNodeKey) {
              setSelectedNodeKey(foundKey);
            }
          }, 100);
        }
      };

      // If nodeMapRef is empty or key not found, wait for render
      if (!foundKey || nodeMapRef.current.size === 0) {
        rafId = requestAnimationFrame(() => {
          tryFindKey();
        });
      }

      return () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
        }
      };
    } else {
      // externalSelectedNode is null - clear selection
      if (selectedNodeKey) {
        setSelectedNodeKey(null);
      }
    }
  }, [externalSelectedNode, ast, activeTab, selectedNodeKey]);

  const handleNodeSelectInternal = useCallback(
    (node: ASTNode | null, nodeKeyFromGraph?: string) => {
      if (externalSelectedNode === undefined) {
        setInternalSelectedNode(node);
      }

      // Update the selectedNodeKey immediately to match the new selection
      // This ensures that the NodeEditor works with the correct node ID
      if (node) {
        // Use nodeKeyFromGraph if provided (it's the actual rendered key)
        if (nodeKeyFromGraph) {
          if (nodeKeyFromGraph !== selectedNodeKey) {
            setSelectedNodeKey(nodeKeyFromGraph);
          }
        } else if (node.codePos) {
          // Fallback: find by position in editorAst
          const cp = node.codePos;
          const foundInfo = findNodeByPosition(
            editorAst,
            cp.startRow,
            cp.startCol
          );
          if (foundInfo) {
            if (foundInfo.key !== selectedNodeKey) {
              setSelectedNodeKey(foundInfo.key);
            }
          }
        }
      } else {
        setSelectedNodeKey(null);
      }

      onNodeSelect?.(node);
    },
    [
      externalSelectedNode,
      onNodeSelect,
      editorAst,
      selectedNodeKey,
      setSelectedNodeKey,
      setInternalSelectedNode,
    ]
  );

  // Enhanced node selection handler that opens tabs for def/do/for blocks
  const handleNodeSelectWithTab = useCallback(
    (node: any, nodeKeyFromGraph?: string, e?: React.MouseEvent) => {
      // Capture click position for mini popup mode
      if (e) {
        setLastClickPosition({ x: e.clientX, y: e.clientY });
      }

      // Check for Cmd/Ctrl key for multi-select toggle
      const isMultiSelectToggle = e && (e.metaKey || e.ctrlKey);

      if (isMultiSelectToggle && nodeKeyFromGraph) {
        // Toggle selection: add if not present, remove if present
        setSelectedNodeKeys(prev => {
          if (prev.includes(nodeKeyFromGraph)) {
            // Remove from selection
            const newSelection = prev.filter(k => k !== nodeKeyFromGraph);
            // If only one left, also set it as single selection
            if (newSelection.length === 1) {
              setSelectedNodeKey(newSelection[0]);
            } else if (newSelection.length === 0) {
              setSelectedNodeKey(null);
              setInternalSelectedNode(null);
            }
            return newSelection;
          } else {
            // Add to selection
            const newSelection = [...prev, nodeKeyFromGraph];
            // If this is the first additional selection (prev had 0 or 1), include current selected
            if (prev.length === 0 && selectedNodeKey && selectedNodeKey !== nodeKeyFromGraph) {
              return [selectedNodeKey, nodeKeyFromGraph];
            }
            return newSelection;
          }
        });
        return;
      }

      // Normal click - clear multi-selection
      setSelectedNodeKeys([]);

      // Also update the sidebar navigator selection
      if (nodeKeyFromGraph) {
        setDevToolSelectedNodeKey(nodeKeyFromGraph);
      }

      if (!node) {
        // Deselect - use normal handler
        handleNodeSelectInternal(node);
        return;
      }

      // Helper function to check if a position is within a codePos range
      const isPositionWithinCodePos = (
        row: number,
        col: number,
        codePos: {
          startRow: number;
          startCol: number;
          endRow: number;
          endCol: number;
        }
      ): boolean => {
        const { startRow, startCol, endRow, endCol } = codePos;
        return (
          row >= startRow &&
          row <= endRow &&
          (row > startRow || col >= startCol) &&
          (row < endRow || col <= endCol)
        );
      };

      // Check if the clicked node is a block type that should open its own tab.
      // ifBlock + whileBlock are included — the user expects "double-click
      // means go inside" for every block-shape node, even if the branches
      // also render inline on main. A duplicate-but-focused view of just
      // the body is still useful for editing inside a deeply nested chain.
      // Block-shape detection accepts both the legacy short type names
      // and the upstream parser's actual emitted long names. See
      // handleNodeDoubleClick for the same dual-shape rationale.
      const isClickedNodeABlock = node.type === "define" ||
        node.type === "defineFunction" ||
        node.type === "do" ||
        node.type === "doBlock" ||
        node.type === "node" ||
        node.type === "forLoop" ||
        node.type === "forBlock" ||
        node.type === "together" ||
        node.type === "togetherBlock" ||
        node.type === "onBlock" ||
        node.type === "ifBlock" ||
        node.type === "whileBlock";

      // Double-click on a container block from main → open the inside-view
      // tab. Single-click already routes through handleNodeSelect (no tab).
      // This handler is only invoked from double-click + sidebar tab opens,
      // so opening the tab here is the desired behavior.
      if (isClickedNodeABlock && nodeKeyFromGraph && activeTab === "main") {
        const existingTab = tabs.find((t) => t.nodeKey === nodeKeyFromGraph);
        if (!existingTab) {
          const tabLabel =
            node.type === "define" || node.type === "defineFunction"
              ? `def ${node.name || "function"}`
              : node.type === "forLoop" || node.type === "forBlock"
              ? getNodeLabel(node)
              : node.type === "ifBlock"
              ? `if ${formatExpr(node.conditionExpr || node.condition) || "condition"}`
              : node.type === "whileBlock"
              ? `while ${formatExpr(node.conditionExpr || node.condition) || "condition"}`
              : node.type === "together" || node.type === "togetherBlock"
              ? "together"
              : node.type === "do" || node.type === "doBlock"
              ? "do"
              : node.type === "node"
              ? (node.label || "node")
              : getNodeLabel(node);
          setTabs((prev) => [...prev, { id: nodeKeyFromGraph, label: tabLabel, nodeKey: nodeKeyFromGraph, node }]);
          setExpandedNodes((prev: Set<string>) => new Set(prev).add(nodeKeyFromGraph));
        }
        setActiveTab(nodeKeyFromGraph);
        if (externalSelectedNode === undefined) {
          setInternalSelectedNode(node);
        }
        setSelectedNodeKey(nodeKeyFromGraph);
        onNodeSelect?.(node);
        return;
      }

      // Check if the node is inside a def, do, forLoop, or onBlock (do this early to inform tab switching)
      // Use editorAst since that's what RobinPathEditor uses
      const parentBlock = findParentBlock(editorAst, node);
      const isInsideAnotherBlock = parentBlock &&
        (parentBlock.node.type === "define" ||
          parentBlock.node.type === "defineFunction" ||
          parentBlock.node.type === "do" ||
          parentBlock.node.type === "doBlock" ||
          parentBlock.node.type === "node" ||
          parentBlock.node.type === "forLoop" ||
          parentBlock.node.type === "forBlock" ||
          parentBlock.node.type === "ifBlock" ||
          parentBlock.node.type === "whileBlock" ||
          parentBlock.node.type === "together" ||
          parentBlock.node.type === "togetherBlock" ||
          parentBlock.node.type === "onBlock");

      // Check if we're currently in a tab view (not 'main')
      // If the clicked node's key starts with the tab's nodeKey, it's inside the tab
      const isClickedNodeInsideCurrentTab = activeTab !== "main" &&
        nodeKeyFromGraph &&
        nodeKeyFromGraph.startsWith(activeTab + "-");

      // FAST PATH: If clicking a node that's clearly inside the current tab, select it directly
      // This avoids complex findParentBlock logic which can fail due to AST sync issues
      if (isClickedNodeInsideCurrentTab) {
        if (externalSelectedNode === undefined) {
          setInternalSelectedNode(node);
        }
        setSelectedNodeKey(nodeKeyFromGraph);
        onNodeSelect?.(node);
        return;
      }

      // Skip this check if clicking on a block or inside another block
      if (activeTab !== "main" && !isClickedNodeABlock && !isInsideAnotherBlock) {
        const currentTab = tabs.find((t) => t.id === activeTab);
        if (currentTab) {
          // Use fresh node from AST instead of potentially stale tab.node
          const freshTabNode = findNodeInAST(currentTab.nodeKey, editorAst);
          const tabBlockCodePos = freshTabNode ? freshTabNode.codePos : currentTab.node?.codePos;
          const clickedCodePos = node.codePos;

          // If the clicked node has a codePos, check if it's outside the current tab's block
          if (tabBlockCodePos && clickedCodePos) {
            const clickedRow = clickedCodePos.startRow;
            const clickedCol = clickedCodePos.startCol;

            // Check if clicked node is outside the tab's block range
            if (
              !isPositionWithinCodePos(clickedRow, clickedCol, tabBlockCodePos)
            ) {
              // Clicked outside the tab - switch back to main view and select normally
              setActiveTab("main");
              handleNodeSelectInternal(node, nodeKeyFromGraph);
              return;
            }
          }
        }
      }

      // Only open a tab when clicking on a node INSIDE a block, not when clicking on the block itself
      // Clicking on a block node directly should just select it (tab opens via expand button)
      let blockToOpen = parentBlock &&
        (parentBlock.node.type === "define" ||
          parentBlock.node.type === "defineFunction" ||
          parentBlock.node.type === "do" ||
          parentBlock.node.type === "doBlock" ||
          parentBlock.node.type === "node" ||
          parentBlock.node.type === "forLoop" ||
          parentBlock.node.type === "forBlock" ||
          parentBlock.node.type === "ifBlock" ||
          parentBlock.node.type === "whileBlock" ||
          parentBlock.node.type === "together" ||
          parentBlock.node.type === "togetherBlock" ||
          parentBlock.node.type === "onBlock")
        ? { key: parentBlock.key, node: parentBlock.node }
        : null;

      // Special handling for event nodes: if nodeKeyFromGraph starts with 'event-',
      // use 'event-X' as the block key (events are rendered with 'event-X' keys)
      if (nodeKeyFromGraph && nodeKeyFromGraph.startsWith('event-') && parentBlock?.node.type === 'onBlock') {
        // Extract the event block key from nodeKeyFromGraph
        // e.g., 'event-0-0' -> 'event-0', 'event-1-2-3' -> 'event-1'
        const parts = nodeKeyFromGraph.split('-');
        if (parts.length >= 2) {
          const eventBlockKey = `${parts[0]}-${parts[1]}`;
          blockToOpen = { key: eventBlockKey, node: parentBlock.node };
        }
      }

      if (blockToOpen) {
        // Node is inside a block - open/create tab for the parent block
        const blockNodeKey = blockToOpen.key;
        const blockNode = blockToOpen.node;

        // Check if tab already exists
        const existingTab = tabs.find((t) => t.nodeKey === blockNodeKey);

        if (!existingTab) {
          // Create new tab
          const tabLabel =
            blockNode.type === "define" || blockNode.type === "defineFunction"
              ? `def ${blockNode.name || "function"}`
              : blockNode.type === "forLoop" || blockNode.type === "forBlock"
              ? `for $${((blockNode.iterable || blockNode.iterableExpr) as { type?: string } | undefined)?.type || "loop"}`
              : blockNode.type === "ifBlock"
              ? `if ${formatExpr(blockNode.conditionExpr) || "condition"}`
              : blockNode.type === "whileBlock"
              ? `while ${formatExpr(blockNode.conditionExpr || blockNode.condition) || "condition"}`
              : blockNode.type === "together" || blockNode.type === "togetherBlock"
              ? "together"
              : blockNode.type === "do" || blockNode.type === "doBlock"
              ? "do"
              : blockNode.type === "node"
              ? (blockNode.label || "node")
              : blockNode.type === "onBlock"
              ? `on ${blockNode.eventName || "event"}`
              : getNodeLabel(blockNode);

          const newTab: {
            id: string;
            label: string;
            nodeKey: string;
            node: ASTNode;
          } = {
            id: blockNodeKey,
            label: tabLabel,
            nodeKey: blockNodeKey,
            node: blockNode,
          };

          // Add tab and expand
          setTabs((prevTabs) => [...prevTabs, newTab]);
          setExpandedNodes((prev: Set<string>) =>
            new Set(prev).add(blockNodeKey)
          );
        }

        // Switch to the tab
        setActiveTab(blockNodeKey);

        // If clicking on the block itself, just select it
        if (node === blockNode || nodeKeyFromGraph === blockNodeKey) {
          if (externalSelectedNode === undefined) {
            setInternalSelectedNode(blockNode);
          }
          setSelectedNodeKey(blockNodeKey);
          onNodeSelect?.(blockNode);
        } else {
          // Use nodeKeyFromGraph directly if available - it's the actual rendered key
          // This is important for event nodes which have different keys in editorAst vs eventAST
          if (nodeKeyFromGraph) {
            if (externalSelectedNode === undefined) {
              setInternalSelectedNode(node);
            }
            setSelectedNodeKey(nodeKeyFromGraph);
            onNodeSelect?.(node);
          } else {
            // Fallback: Find the nodeKey for the clicked node within the block's context
            const foundNodeInfo = node.codePos ? findNodeByPosition(
              editorAst,
              node.codePos.startRow,
              node.codePos.startCol
            ) : null;

            if (foundNodeInfo) {
              if (externalSelectedNode === undefined) {
                setInternalSelectedNode(foundNodeInfo.node);
              }
              setSelectedNodeKey(foundNodeInfo.key);
              onNodeSelect?.(foundNodeInfo.node);
            } else {
              // Last fallback: use the node directly
              if (externalSelectedNode === undefined) {
                setInternalSelectedNode(node);
              }
              // Try to construct nodeKey from blockNodeKey
              const blockBody = blockNode.body || [];
              const targetCodePos = node.codePos;
              let nodeIndex = -1;
              if (targetCodePos) {
                for (let i = 0; i < blockBody.length; i++) {
                  const bodyNode = blockBody[i];
                  const bodyCodePos = bodyNode.codePos;
                  if (
                    bodyCodePos &&
                    bodyCodePos.startRow === targetCodePos.startRow &&
                    bodyCodePos.startCol === targetCodePos.startCol &&
                    bodyCodePos.endRow === targetCodePos.endRow &&
                    bodyCodePos.endCol === targetCodePos.endCol &&
                    bodyNode.type === node.type
                  ) {
                    nodeIndex = i;
                    break;
                  }
                }
              }

              if (nodeIndex >= 0) {
                const nodeKeyInTab = `${blockNodeKey}-${nodeIndex}`;
                setSelectedNodeKey(nodeKeyInTab);
              } else {
                setSelectedNodeKey(blockNodeKey);
              }
              onNodeSelect?.(node);
            }
          }
        }
      } else {
        // Node is not inside a block, or it's the block itself - use normal handler
        handleNodeSelectInternal(node, nodeKeyFromGraph);
      }
    },
    [
      editorAst,
      tabs,
      activeTab,
      setTabs,
      setActiveTab,
      setExpandedNodes,
      externalSelectedNode,
      setInternalSelectedNode,
      setSelectedNodeKey,
      setSelectedNodeKeys,
      setDevToolSelectedNodeKey,
      setLastClickPosition,
      selectedNodeKey,
      onNodeSelect,
      handleNodeSelectInternal,
    ]
  );

  useEffect(() => {
    setOnNodeClick(() => handleNodeSelectWithTab);
  }, [handleNodeSelectWithTab, setOnNodeClick]);

  // Double-click handler — "go inside" the node. Opens the body in its
  // own tab for any block-style node (define, do, forLoop, together,
  // onBlock, node, ifBlock, whileBlock); for leaf nodes (assignment,
  // command, emit, etc.) it just selects so the docked editor opens.
  const handleNodeDoubleClick = useCallback(
    (node: ASTNode, nodeKey: string) => {
      // Anything with a body the user can drill into. Includes ifBlock
      // and whileBlock now — they have a `body` / `thenBranch` worth
      // exploring, even if the branches are also rendered inline on
      // main. The user explicitly asked for "double-click means go
      // inside" semantics across every block.
      // Accept BOTH legacy short names (`do`, `forLoop`, `define`,
      // `together`) AND the upstream parser's actual emitted names
      // (`doBlock`, `forBlock`, `defineFunction`, `togetherBlock`).
      // The parser pinned in `wiredwp/robinpath-php` emits the long
      // shapes (see `vendor/.../src/Types/Ast.php`), but historical
      // code in this repo still references the short shapes. Accepting
      // both keeps double-click drill-down working regardless of which
      // shape `editorAst` carries when the user clicks.
      const openableTypes = [
        "define", "defineFunction",
        "do", "doBlock",
        "node",
        "forLoop", "forBlock",
        "together", "togetherBlock",
        "onBlock",
        "ifBlock",
        "whileBlock",
      ];
      if (!openableTypes.includes(node.type)) {
        // Leaf node — no inside to enter. Select it so the docked
        // editor opens (the `setIsNodeEditorOpen` effect at
        // RobinPathGraphSection.tsx:2256 watches internalSelectedNode).
        setInternalSelectedNode(node);
        setSelectedNodeKey(nodeKey);
        onNodeSelect?.(node);
        return;
      }

      // Check if tab already exists
      const existingTab = tabs.find((t) => t.nodeKey === nodeKey);

      if (!existingTab) {
        // Create new tab. Accept both legacy and upstream parser type
        // names (see openableTypes above for the full pairing).
        const tabLabel =
          node.type === "define" || node.type === "defineFunction"
            ? `def ${node.name || "function"}`
            : node.type === "forLoop" || node.type === "forBlock"
            ? `for $${((node.iterable || node.iterableExpr) as { type?: string } | undefined)?.type || "loop"}`
            : node.type === "ifBlock"
            ? `if ${formatExpr(node.conditionExpr || node.condition) || "condition"}`
            : node.type === "whileBlock"
            ? `while ${formatExpr(node.conditionExpr || node.condition) || "condition"}`
            : node.type === "together" || node.type === "togetherBlock"
            ? "together"
            : node.type === "onBlock"
            ? `on ${node.eventName || "event"}`
            : node.type === "do" || node.type === "doBlock"
            ? "do"
            : node.type === "node"
            ? (node.label || "node")
            : getNodeLabel(node);

        const newTab: {
          id: string;
          label: string;
          nodeKey: string;
          node: ASTNode;
        } = {
          id: nodeKey,
          label: tabLabel,
          nodeKey: nodeKey,
          node: node,
        };

        // Add tab and expand
        setTabs((prevTabs) => [...prevTabs, newTab]);
        setExpandedNodes((prev: Set<string>) => new Set(prev).add(nodeKey));
      }

      // Switch to the tab
      setActiveTab(nodeKey);

      // Select the node
      setInternalSelectedNode(node);
      setSelectedNodeKey(nodeKey);
      onNodeSelect?.(node);
    },
    [tabs, setTabs, setActiveTab, setExpandedNodes, setInternalSelectedNode, setSelectedNodeKey, onNodeSelect]
  );

  useEffect(() => {
    setOnNodeDoubleClick(() => handleNodeDoubleClick);
  }, [handleNodeDoubleClick, setOnNodeDoubleClick]);

  return {
    effectiveSelectedNode,
    selectedNodeKey,
    handleNodeSelectWithTab,
    setInternalSelectedNode,
    setSelectedNodeKey,
  };
}
