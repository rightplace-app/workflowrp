import React from "react";
import { useAtomValue } from "jotai";
import { nodeViewStyleAtom, nodeMapAtom, nodeFlowStateAtom } from "../atoms";
import { ConnectionPath, type ConnectionFlowStatus } from "./ConnectionPath";
import { LeafNodePlusButton } from "./LeafNodePlusButton";

export interface Connection {
  from: { x: number; y: number };
  to: { x: number; y: number };
  parentKey: string;
  childKey: string;
  fromKey: string;
  toKey: string;
}

interface NodeConnectionsLayerProps {
  containerRef: React.RefObject<HTMLElement>;
  ast?: any[]; // AST data to trigger recalculation when it changes
  parentNodeKey?: string; // Optional parent node key for nested contexts (e.g., onBlock bodies)
  onConnectionHover?: (fromKey: string | null, toKey: string | null) => void; // Callback when connection is hovered
  onAddNode?: (context: { fromKey?: string; toKey?: string }) => void; // Callback when add button is clicked
  onPlusButtonContextMenu?: (e: React.MouseEvent, context: { fromKey?: string; toKey?: string }) => void; // Right-click on plus button
  addContext?: { fromKey?: string; toKey?: string } | null;
  plusButtonMenuContext?: { fromKey?: string; toKey?: string }; // Context for plus button when context menu is open
  layoutMode?: "horizontal" | "vertical";
}

export function NodeConnectionsLayer({
  containerRef,
  ast,
  parentNodeKey,
  onConnectionHover,
  onAddNode,
  onPlusButtonContextMenu,
  addContext,
  plusButtonMenuContext,
  layoutMode = "vertical",
}: NodeConnectionsLayerProps) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const [connections, setConnections] = React.useState<Connection[]>([]);
  const [hoveredConnection, setHoveredConnection] = React.useState<
    number | null
  >(null);
  const connectionHoverTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hoveredNodeKey, setHoveredNodeKey] = React.useState<string | null>(
    null
  );
  const hoverTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced hover clearing to prevent flickering
  const clearHoveredNodeKey = React.useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
    }
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredNodeKey(null);
      hoverTimeoutRef.current = null;
    }, 100); // Small delay to allow re-hover
  }, []);

  // Set hover immediately but clear with delay
  const setHoveredNodeKeyWithDebounce = React.useCallback((key: string | null) => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    if (key !== null) {
      setHoveredNodeKey(key);
    } else {
      clearHoveredNodeKey();
    }
  }, [clearHoveredNodeKey]);

  // Cleanup timeout on unmount
  React.useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
      }
    };
  }, []);

  // Ref for debounced function to use in event handlers without dependency issues
  const clearHoveredNodeKeyRef = React.useRef(clearHoveredNodeKey);
  React.useEffect(() => {
    clearHoveredNodeKeyRef.current = clearHoveredNodeKey;
  }, [clearHoveredNodeKey]);
  const [leafNodes, setLeafNodes] = React.useState<
    Map<
      string,
      {
        x: number;
        y: number;
        bottom: number;
        right: number;
        left: number;
        width: number;
        height: number;
        isSimplified?: boolean;
      }
    >
  >(new Map());
  const connectionsRef = React.useRef<Connection[]>([]);
  const nodeViewStyle = useAtomValue(nodeViewStyleAtom);
  const nodeMap = useAtomValue(nodeMapAtom);
  const flowState = useAtomValue(nodeFlowStateAtom);

  // Keep connectionsRef in sync with connections state
  React.useEffect(() => {
    connectionsRef.current = connections;
  }, [connections]);

  // Handle node hover
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement;

      // Check for leaf labels first
      const leafEl = target.closest("[data-leaf-key]");
      if (leafEl) {
        setHoveredNodeKey(leafEl.getAttribute("data-leaf-key"));
        return;
      }

      // Check for regular nodes
      const nodeEl = target.closest("[data-node-key]");
      if (nodeEl) {
        const key = nodeEl.getAttribute("data-node-key");
        if (key && nodeMap.has(key)) {
          const entry = nodeMap.get(key);
          if (entry && entry.node.type === "comment") {
            // If it's a comment, try to find the next non-comment node in the same parent
            const parts = key.split("-");
            const index = parseInt(parts.pop() || "0", 10);
            const parentKey = parts.join("-");
            
            // Look for next siblings
            let nextIndex = index + 1;
            while (true) {
              const nextKey = `${parentKey}-${nextIndex}`;
              const nextEntry = nodeMap.get(nextKey);
              if (!nextEntry) break; // End of siblings
              
              if (nextEntry.node.type !== "comment") {
                setHoveredNodeKey(nextKey);
                return;
              }
              nextIndex++;
            }
          }
        }
        setHoveredNodeKey(key);
      }
    };

    const handleMouseOut = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const relatedTarget = e.relatedTarget as HTMLElement;

      const nodeEl = target.closest("[data-node-key], [data-leaf-key]");
      if (nodeEl && (!relatedTarget || !nodeEl.contains(relatedTarget))) {
        // If we're moving to the SVG layer, don't clear immediately to allow extension hover
        if (
          relatedTarget &&
          (relatedTarget.closest(".comp-rp-connections-layer") ||
            relatedTarget.tagName === "svg" ||
            relatedTarget.tagName === "rect" ||
            relatedTarget.tagName === "g")
        ) {
          return;
        }
        // Use debounced clearing to prevent flickering
        clearHoveredNodeKeyRef.current();
      }
    };

    container.addEventListener("mouseover", handleMouseOver);
    container.addEventListener("mouseout", handleMouseOut);

    return () => {
      container.removeEventListener("mouseover", handleMouseOver);
      container.removeEventListener("mouseout", handleMouseOut);
    };
  }, [containerRef]);

  // Handle connection hover and notify parent, also highlight nodes
  const handleConnectionHover = React.useCallback(
    (index: number | null, immediate: boolean = false) => {
      // Clear any pending timeout
      if (connectionHoverTimeoutRef.current) {
        clearTimeout(connectionHoverTimeoutRef.current);
        connectionHoverTimeoutRef.current = null;
      }

      // If clearing hover but we are in add mode, check if we should keep the active connection
      if (index === null && addContext) {
        const activeIndex = connectionsRef.current.findIndex(
          (c) =>
            c.fromKey === addContext.fromKey && c.toKey === addContext.toKey
        );
        if (activeIndex !== -1) {
          index = activeIndex;
        }
      }

      // If clearing hover, use debounce unless immediate is requested
      if (index === null && !immediate) {
        connectionHoverTimeoutRef.current = setTimeout(() => {
          setHoveredConnection(null);
          // Clear highlights
          if (containerRef.current) {
            const container = containerRef.current;
            const previouslyHighlighted = container.querySelectorAll(
              '[data-connection-highlighted="true"]'
            );
            previouslyHighlighted.forEach((el) => {
              el.removeAttribute("data-connection-highlighted");
              el.classList.remove("comp-rp-connection--highlighted");
            });
          }
          if (onConnectionHover) {
            onConnectionHover(null, null);
          }
          connectionHoverTimeoutRef.current = null;
        }, 100);
        return;
      }

      setHoveredConnection(index);

      // Remove previous highlights
      if (containerRef.current) {
        const container = containerRef.current;
        const previouslyHighlighted = container.querySelectorAll(
          '[data-connection-highlighted="true"]'
        );
        previouslyHighlighted.forEach((el) => {
          el.removeAttribute("data-connection-highlighted");
          el.classList.remove("comp-rp-connection--highlighted");
        });
      }

      // Highlight new nodes if hovering
      if (
        index !== null &&
        connectionsRef.current[index] &&
        containerRef.current
      ) {
        const conn = connectionsRef.current[index];
        const container = containerRef.current;

        // Highlight "from" node
        if (conn.fromKey) {
          const fromNode = container.querySelector(
            `[data-node-key="${conn.fromKey}"]`
          );
          if (fromNode) {
            fromNode.setAttribute("data-connection-highlighted", "true");
            fromNode.classList.add("comp-rp-connection--highlighted");
          }
        }

        // Highlight "to" node
        if (conn.toKey) {
          const toNode = container.querySelector(
            `[data-node-key="${conn.toKey}"]`
          );
          if (toNode) {
            toNode.setAttribute("data-connection-highlighted", "true");
            toNode.classList.add("comp-rp-connection--highlighted");
          }
        }

        if (onConnectionHover) {
          onConnectionHover(conn.fromKey || null, conn.toKey || null);
        }
      } else {
        if (onConnectionHover) {
          onConnectionHover(null, null);
        }
      }
    },
    [onConnectionHover, containerRef, addContext]
  );

  const rafRef = React.useRef<number | undefined>(undefined);
  const containerElementRef = React.useRef<HTMLElement | null>(null);
  const astStringRef = React.useRef<string>("");
  const prevAstLengthRef = React.useRef<number>(0);
  const isUpdatingRef = React.useRef<boolean>(false);
  const astRef = React.useRef<any[] | undefined>(ast);

  // Update astRef when ast changes
  React.useEffect(() => {
    astRef.current = ast;
  }, [ast]);

  // Keep handleConnectionHover in a ref to avoid effect dependency issues
  const handleConnectionHoverRef = React.useRef(handleConnectionHover);
  React.useEffect(() => {
    handleConnectionHoverRef.current = handleConnectionHover;
  }, [handleConnectionHover]);

  // Trigger highlight when addContext changes (for connections)
  // Use primitive deps only to avoid infinite loops with React Compiler
  const addContextFromKey = addContext?.fromKey;
  const addContextToKey = addContext?.toKey;
  React.useEffect(() => {
    if (addContextFromKey && addContextToKey) {
      const index = connectionsRef.current.findIndex(
        (c) => c.fromKey === addContextFromKey && c.toKey === addContextToKey
      );
      if (index !== -1) {
        handleConnectionHoverRef.current(index);
      }
    } else if (addContextFromKey && !addContextToKey) {
      // For leaf nodes
      setHoveredNodeKey(addContextFromKey);
    } else {
      // Clear highlights when addContext is cleared
      handleConnectionHoverRef.current(null);
      setHoveredNodeKey(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addContextFromKey, addContextToKey]);

  // Helper to get position relative to container
  // Uses offset-based calculation to work correctly with zoom/pan transforms
  const getRelativePosition = (element: Element, container: HTMLElement) => {
    const htmlElement = element as HTMLElement;
    const isSimplified = htmlElement.classList.contains(
      "comp-rp-ast-node__simplified"
    );

    // Use offset-based calculation which works correctly with CSS transforms (zoom/pan)
    // This gives us coordinates relative to the container's local coordinate system
    let offsetX = htmlElement.offsetLeft;
    let offsetY = htmlElement.offsetTop;
    let current: HTMLElement | null = htmlElement.offsetParent as HTMLElement;

    // Traverse up the offset parent chain until we reach the container
    while (current && current !== container && current !== document.body) {
      offsetX += current.offsetLeft;
      offsetY += current.offsetTop;
      current = current.offsetParent as HTMLElement;
    }

    const offsetWidth = htmlElement.offsetWidth;
    const offsetHeight = htmlElement.offsetHeight;

    // Validate dimensions
    if (
      !offsetWidth ||
      !offsetHeight ||
      !isFinite(offsetX) ||
      !isFinite(offsetY)
    ) {
      // Fallback to getBoundingClientRect if offset calculation fails
      const containerRect = container.getBoundingClientRect();
      const elementRect = htmlElement.getBoundingClientRect();
      const x = elementRect.left - containerRect.left;
      const y = elementRect.top - containerRect.top;
      const width = elementRect.width;
      const height = elementRect.height;

      const centerX = x + width / 2;
      const centerY = y + height / 2;

      return {
        x: centerX,
        y: isSimplified ? centerY : y, // Simplified: center, Normal: top
        bottom: isSimplified ? centerY : y + height,
        right: isSimplified ? centerX : x + width,
        left: isSimplified ? centerX : x,
        width,
        height,
      };
    }

    const centerX = offsetX + offsetWidth / 2;
    const centerY = offsetY + offsetHeight / 2;

    return {
      x: centerX, // Always centered x
      y: isSimplified ? centerY : offsetY, // Simplified: center, Normal: top
      bottom: isSimplified ? centerY : offsetY + offsetHeight, // Simplified: center, Normal: bottom
      right: isSimplified ? centerX : offsetX + offsetWidth, // Simplified: center, Normal: right edge
      left: isSimplified ? centerX : offsetX, // Simplified: center, Normal: left edge
      width: offsetWidth,
      height: offsetHeight,
    };
  };

  // Track layout mode and view style to detect changes
  const layoutModeRef = React.useRef<string>("");
  const nodeViewStyleRef = React.useRef<string>("");

  const updateConnections = React.useCallback(() => {
    if (!containerRef.current) return;

    const container = containerRef.current;
    const currentAst = astRef.current || [];

    // Detect current layout mode
    const isHorizontalMode =
      container.classList.contains("horizontal-mode") ||
      container.closest(".horizontal-mode") !== null;
    const currentLayoutMode = isHorizontalMode ? "horizontal" : "vertical";

    // Serialize AST to detect changes
    const astString = JSON.stringify(currentAst);
    const layoutChanged = layoutModeRef.current !== currentLayoutMode;
    const viewStyleChanged = nodeViewStyleRef.current !== nodeViewStyle;

    // Update refs
    layoutModeRef.current = currentLayoutMode;
    nodeViewStyleRef.current = nodeViewStyle;

    // Force update if AST changed, layout mode changed, or view style changed
    if (
      astString === astStringRef.current &&
      !layoutChanged &&
      !viewStyleChanged
    ) {
      return; // No changes, skip update
    }
    astStringRef.current = astString;

    if (isUpdatingRef.current) {
      return;
    }

    // Check if nodes are actually present in the DOM
    const nodes = container.querySelectorAll("[data-node-key]");
    if (nodes.length === 0) {
      setConnections([]);
      setLeafNodes(new Map());
      return;
    }

    isUpdatingRef.current = true;

    // Use requestAnimationFrame to batch DOM reads and avoid blocking main thread
    requestAnimationFrame(() => {
      try {
        const isHorizontalMode =
          container.classList.contains("horizontal-mode") ||
          container.closest(".horizontal-mode") !== null;

        // Phase 1: Collect all connection pairs (DOM traversal, no layout reads)
        const pairs: {
          fromEl: Element;
          toEl: Element;
          fromId: string;
          toId: string;
        }[] = [];
        const nodeIdMap = new Map<string, Element>();

        // Map all nodes first
        const nodeElements = container.querySelectorAll("[data-node-key]");
        nodeElements.forEach((el) => {
          const id = el.getAttribute("data-node-key");
          if (id) nodeIdMap.set(id, el);
        });

        const allLabels = container.querySelectorAll(
          ".comp-rp-ast-branch__label, .comp-rp-ast-together-block__label, .comp-rp-ast-onblock-label"
        );

        // 1. Node-to-Node connections
        nodeElements.forEach((el) => {
          const fromId = el.getAttribute("data-node-key");
          const connectedTo = el.getAttribute("data-connected-to");
          if (!fromId || !connectedTo) return;

          // Skip clusters (they connect via labels)
          if (
            el.classList.contains("comp-rp-ast-if-cluster") ||
            el.classList.contains("comp-rp-ast-together-cluster") ||
            el.classList.contains("comp-rp-ast-onblock")
          )
            return;

          // Skip command nodes that are children of assignment or inlineIf
          // Check if this node is inside a .comp-rp-ast-node__children container
          const parentContainer = el.closest(".comp-rp-ast-node__children");
          if (parentContainer && el.classList.contains("comp-rp-ast-node")) {
            // This is a child node inside assignment/inlineIf, skip it
            return;
          }

          connectedTo
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean)
            .forEach((toId) => {
              const toEl = nodeIdMap.get(toId);
              if (toEl) {
                if (toEl.classList.contains("comp-rp-ast-if-cluster")) {
                  // Connect to branch labels
                  const ifBranchesContainer = toEl.querySelector(
                    ".comp-rp-ast-if-branches"
                  );
                  if (ifBranchesContainer) {
                    const branches = ifBranchesContainer.querySelectorAll(
                      ":scope > .comp-rp-ast-branch"
                    );
                    branches.forEach((branch) => {
                      const labelWrapper = branch.querySelector(
                        ":scope > .comp-rp-ast-branch__label-wrapper"
                      );
                      const label = branch.querySelector(
                        ":scope > .comp-rp-ast-branch__label"
                      );
                      const target = labelWrapper || label;
                      if (target)
                        pairs.push({ fromEl: el, toEl: target, fromId, toId });
                    });
                  }
                } else if (
                  toEl.classList.contains("comp-rp-ast-together-cluster")
                ) {
                  // Connect to all DO block labels
                  const togetherBlocksContainer = toEl.querySelector(
                    ".comp-rp-ast-together-blocks"
                  );
                  if (togetherBlocksContainer) {
                    const doBlocks = togetherBlocksContainer.querySelectorAll(
                      ":scope > .comp-rp-ast-together-block"
                    );
                    doBlocks.forEach((doBlock) => {
                      const labelWrapper = doBlock.querySelector(
                        ":scope > .comp-rp-ast-together-block__label-wrapper"
                      );
                      const label = doBlock.querySelector(
                        ":scope > .comp-rp-ast-together-block__label"
                      );
                      const target = labelWrapper || label;
                      if (target)
                        pairs.push({ fromEl: el, toEl: target, fromId, toId });
                    });
                  }
                } else {
                  pairs.push({ fromEl: el, toEl: toEl, fromId, toId });
                }
              }
            });
        });

        // 2. Branch labels to children
        const branchLabels = container.querySelectorAll(
          ".comp-rp-ast-branch__label"
        );
        branchLabels.forEach((label) => {
          const wrapper =
            label.closest(".comp-rp-ast-branch__label-wrapper") || label;
          const branch = label.closest(".comp-rp-ast-branch");
          const content = branch?.querySelector(
            ".comp-rp-ast-branch__content"
          );
          const child = content?.querySelector(":scope > [data-node-key]");
          if (child) {
            const childId = child.getAttribute("data-node-key")!;
            pairs.push({
              fromEl: wrapper,
              toEl: child,
              fromId: "",
              toId: childId,
            });
          }
        });

        // 3. Together blocks to children
        const doLabels = container.querySelectorAll(
          ".comp-rp-ast-together-block__label"
        );
        doLabels.forEach((label) => {
          const wrapper =
            label.closest(".comp-rp-ast-together-block__label-wrapper") ||
            label;
          const block = label.closest(".comp-rp-ast-together-block");
          const content = block?.querySelector(
            ".comp-rp-ast-together-block__content"
          );
          const child = content?.querySelector(":scope > [data-node-key]");

          if (child) {
            const childId = child.getAttribute("data-node-key")!;
            if (child.classList.contains("comp-rp-ast-if-cluster")) {
              // Connect to all branch labels
              const ifBranchesContainer = child.querySelector(
                ".comp-rp-ast-if-branches"
              );
              if (ifBranchesContainer) {
                const branches = ifBranchesContainer.querySelectorAll(
                  ":scope > .comp-rp-ast-branch"
                );
                branches.forEach((branch) => {
                  const bLabelWrapper = branch.querySelector(
                    ":scope > .comp-rp-ast-branch__label-wrapper"
                  );
                  const bLabel = branch.querySelector(
                    ":scope > .comp-rp-ast-branch__label"
                  );
                  const target = bLabelWrapper || bLabel;
                  if (target)
                    pairs.push({
                      fromEl: wrapper,
                      toEl: target,
                      fromId: "",
                      toId: childId,
                    });
                });
              }
            } else {
              pairs.push({
                fromEl: wrapper,
                toEl: child,
                fromId: "",
                toId: childId,
              });
            }
          }
        });

        // 4. OnBlocks to children
        const onBlockLabels = container.querySelectorAll(
          ".comp-rp-ast-onblock-label"
        );
        onBlockLabels.forEach((label) => {
          const onBlock = label.closest(".comp-rp-ast-onblock");
          const content = onBlock?.querySelector(
            ".comp-rp-ast-onblock__content"
          );
          const child = content?.querySelector(":scope > [data-node-key]");
          if (child) {
            pairs.push({
              fromEl: label,
              toEl: child,
              fromId: "",
              toId: child.getAttribute("data-node-key")!,
            });
          }
        });

        // Phase 2: Batch Measure
        const elementsToMeasure = new Set<Element>();
        pairs.forEach((p) => {
          elementsToMeasure.add(p.fromEl);
          elementsToMeasure.add(p.toEl);
        });

        // Add all node elements and labels to ensure we have positions for leaf nodes
        nodeElements.forEach((el) => elementsToMeasure.add(el));
        allLabels.forEach((label) => {
          const wrapper =
            label.closest(".comp-rp-ast-branch__label-wrapper") ||
            label.closest(".comp-rp-ast-together-block__label-wrapper") ||
            label;
          elementsToMeasure.add(wrapper);
          elementsToMeasure.add(label);
        });
        // Add elements with data-leaf-key (e.g., empty body boxes)
        container.querySelectorAll("[data-leaf-key]").forEach((el) => {
          elementsToMeasure.add(el);
        });

        const positions = new Map<Element, any>();
        elementsToMeasure.forEach((el) =>
          positions.set(el, getRelativePosition(el, container))
        );

        // Phase 3: Create Connections
        const newConnections = pairs
          .map((p) => {
            const fromPos = positions.get(p.fromEl);
            const toPos = positions.get(p.toEl);
            if (!fromPos || !toPos) return null;

            const fromIsSimplified = (
              p.fromEl as HTMLElement
            ).classList.contains("comp-rp-ast-node__simplified");
            const toIsSimplified = (p.toEl as HTMLElement).classList.contains(
              "comp-rp-ast-node__simplified"
            );

            // For simplified nodes, connections come from/to the edge of the circle
            // For normal nodes, connections come from bottom (vertical) or right (horizontal)
            let fromX, fromY, toX, toY;

            if (isHorizontalMode) {
              // Horizontal layout: connections go from right edge to left edge
              if (fromIsSimplified) {
                // Simplified node: getRelativePosition already returns center coords
                // Connect from right edge (center x + half width)
                fromX = fromPos.x + fromPos.width / 2;
                fromY = fromPos.y;
              } else {
                fromX = fromPos.right;
                fromY = fromPos.y + fromPos.height / 2;
              }

              if (toIsSimplified) {
                // Simplified node: connect to left edge (center x - half width)
                toX = toPos.x - toPos.width / 2;
                toY = toPos.y;
              } else {
                toX = toPos.left;
                toY = toPos.y + toPos.height / 2;
              }
            } else {
              // Vertical layout: connections go from bottom edge to top edge
              if (fromIsSimplified) {
                // Simplified node: getRelativePosition returns center coords
                // Connect from bottom edge (center y + half height)
                fromX = fromPos.x;
                fromY = fromPos.y + fromPos.height / 2;
              } else {
                fromX = fromPos.x;
                fromY = fromPos.bottom;
              }

              if (toIsSimplified) {
                // Simplified node: connect to top edge (center y - half height)
                toX = toPos.x;
                toY = toPos.y - toPos.height / 2;
              } else {
                toX = toPos.x;
                toY = toPos.y;
              }
            }

            return {
              from: { x: fromX, y: fromY },
              to: { x: toX, y: toY },
              parentKey: "",
              childKey: "",
              fromKey: p.fromId,
              toKey: p.toId,
            };
          })
          .filter(Boolean) as Connection[];

        setConnections(newConnections);

        // Phase 4: Identify Leaf Nodes
        const sourceElements = new Set<Element>();
        pairs.forEach((p) => sourceElements.add(p.fromEl));

        const leafNodesMap = new Map<string, any>();

        // Check regular nodes
        nodeElements.forEach((el) => {
          const id = el.getAttribute("data-node-key");
          if (!id) return;

          // A node is a leaf if it's not a source element
          // AND it's not a cluster (clusters connect via labels)
          // AND it's not an "end" node
          // AND it's not an empty body wrapper (def/for/do body container)
          // AND it's not a tab parent node (the def/for/do header in tab view)
          if (
            !sourceElements.has(el) &&
            !el.classList.contains("comp-rp-ast-if-cluster") &&
            !el.classList.contains("comp-rp-ast-together-cluster") &&
            !el.classList.contains("comp-rp-ast-onblock") &&
            !el.classList.contains("node-type-end") &&
            !el.hasAttribute("data-empty-body") &&
            !id.startsWith("tab-parent-")
          ) {
            const pos = positions.get(el);
            if (pos) {
              const isSimplified = el.classList.contains(
                "comp-rp-ast-node__simplified"
              );
              leafNodesMap.set(id, { ...pos, isSimplified });
            }
          }
        });

        // Check labels (branch, together-block, onblock)
        allLabels.forEach((label) => {
          const wrapper =
            label.closest(".comp-rp-ast-branch__label-wrapper") ||
            label.closest(".comp-rp-ast-together-block__label-wrapper") ||
            label;

          if (!sourceElements.has(wrapper) && !sourceElements.has(label)) {
            // This is an empty branch/block/onblock
            // Use a combined key to identify it
            const parentNode = label.closest("[data-node-key]");
            const parentId =
              parentNode?.getAttribute("data-node-key") || "label";
            const labelText = label.textContent?.trim() || "leaf";
            const labelKey = `${parentId}-label-${labelText}`;

            console.log("[NodeConnectionsLayer] Empty label detected:", {
              labelText,
              parentId,
              labelKey,
              labelClasses: label.className,
            });

            // Set data attribute on the label so we can detect it on hover
            label.setAttribute("data-leaf-key", labelKey);
            leafNodesMap.set(
              labelKey,
              positions.get(wrapper) || positions.get(label)
            );
          }
        });

        // Check elements with data-leaf-key attribute (e.g., empty body boxes)
        // Exclude empty boxes since they are click targets themselves and don't need plus buttons
        const leafKeyElements = container.querySelectorAll("[data-leaf-key]:not(.comp-rp-ast-empty-box):not(.comp-rp-ast-empty-box--body)");
        leafKeyElements.forEach((el) => {
          const leafKey = el.getAttribute("data-leaf-key");
          if (leafKey && !leafNodesMap.has(leafKey)) {
            const pos = positions.get(el) || getRelativePosition(el, container);
            if (pos) {
              leafNodesMap.set(leafKey, pos);
            }
          }
        });

        // Check if-clusters that are the last node in their container
        // These need plus buttons below them when they're at the end
        const ifClusters = container.querySelectorAll(".comp-rp-ast-if-cluster");
        ifClusters.forEach((ifCluster) => {
          const id = ifCluster.getAttribute("data-node-key");
          if (!id) return;

          // Find the parent container (branch-content, body, or main nodes container)
          const parent = ifCluster.parentElement;
          if (!parent) return;

          // Get all sibling nodes with data-node-key
          const siblings = parent.querySelectorAll(":scope > [data-node-key]");
          const lastSibling = siblings[siblings.length - 1];

          // If this if-cluster is the last node in its container, add it as a leaf
          if (lastSibling === ifCluster) {
            const pos = positions.get(ifCluster) || getRelativePosition(ifCluster, container);
            if (pos) {
              leafNodesMap.set(id, pos);
            }
          }
        });

        setLeafNodes(leafNodesMap);
      } catch (error) {
        console.error("Error updating connections:", error);
      } finally {
        isUpdatingRef.current = false;
      }
    });
  }, [containerRef, nodeViewStyle]);

  // Store updateConnections in a ref to avoid dependency issues
  const updateConnectionsRef = React.useRef(updateConnections);
  React.useEffect(() => {
    updateConnectionsRef.current = updateConnections;
  }, [updateConnections]);

  // Update connections when view style changes
  React.useEffect(() => {
    if (!containerRef.current) return;

    // Wait for DOM to update after view style change
    let frameCount = 0;
    const maxFrames = 3;

    const update = () => {
      frameCount++;
      if (frameCount < maxFrames) {
        rafRef.current = requestAnimationFrame(update);
      } else {
        // Force update by clearing astStringRef
        astStringRef.current = "";
        updateConnectionsRef.current();
        rafRef.current = undefined;
      }
    };

    if (rafRef.current === undefined) {
      rafRef.current = requestAnimationFrame(update);
    }

    return () => {
      if (rafRef.current !== undefined) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = undefined;
      }
    };
  }, [nodeViewStyle, updateConnectionsRef, containerRef]);

  // Recalculate connections when flow state changes (node heights change with execution output)
  React.useEffect(() => {
    if (flowState.size === 0 || !containerRef.current) return;
    // Wait a frame for DOM to update after flow state changes
    const raf = requestAnimationFrame(() => {
      astStringRef.current = ""; // Force recalculation
      updateConnectionsRef.current();
    });
    return () => cancelAnimationFrame(raf);
  }, [flowState, containerRef]);

  // Helper to check if nodes are ready (present and have valid dimensions)
  const checkNodesReady = React.useCallback(
    (container: HTMLElement): boolean => {
      const nodes = container.querySelectorAll("[data-node-key]");
      if (nodes.length === 0) return false;

      // Check if at least some nodes have valid dimensions
      let validNodes = 0;
      for (let i = 0; i < Math.min(nodes.length, 5); i++) {
        const node = nodes[i] as HTMLElement;
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          validNodes++;
        }
      }

      // At least one node should have valid dimensions
      return validNodes > 0;
    },
    []
  );

  // Update connections when AST changes or layout mode changes
  // Use MutationObserver + RAF to ensure nodes are fully rendered before calculating positions
  React.useEffect(() => {
    if (!containerRef.current) return;

    containerElementRef.current = containerRef.current;

    // Detect layout mode to include in dependency tracking
    const isHorizontalMode =
      containerRef.current.classList.contains("horizontal-mode") ||
      containerRef.current.closest(".horizontal-mode") !== null;
    const currentLayoutMode = isHorizontalMode ? "horizontal" : "vertical";

    // Force update by clearing astStringRef when layout mode changes
    if (layoutModeRef.current && layoutModeRef.current !== currentLayoutMode) {
      astStringRef.current = "";
    }
    layoutModeRef.current = currentLayoutMode;

    const container = containerRef.current;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | undefined = undefined;
    let mutationObserver: MutationObserver | null = null;
    let hasTriggeredUpdate = false;

    const scheduleUpdate = () => {
      if (hasTriggeredUpdate) return;

      // Clear any existing timeouts/RAF
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (rafId !== undefined) {
        cancelAnimationFrame(rafId);
        rafId = undefined;
      }

      // Wait for multiple frames to ensure layout is complete
      let frameCount = 0;
      const maxFrames = 3;

      const update = () => {
        frameCount++;
        const container = containerRef.current;

        if (!container) {
          rafId = undefined;
          return;
        }

        // Check if nodes are ready (present and have dimensions)
        const nodesReady = checkNodesReady(container);

        if (nodesReady && frameCount >= maxFrames) {
          // Nodes are ready and we've waited enough frames
          hasTriggeredUpdate = true;
          updateConnectionsRef.current();
          rafId = undefined;
        } else if (frameCount < maxFrames * 2) {
          // Continue waiting
          rafId = requestAnimationFrame(update);
        } else {
          // Give up after max attempts
          rafId = undefined;
        }
      };

      rafId = requestAnimationFrame(update);
    };

    // Use MutationObserver to detect when nodes are added to the DOM
    mutationObserver = new MutationObserver((mutations) => {
      // Check if any nodes were added or attributes changed (which might affect layout)
      const hasRelevantChanges = mutations.some((mutation) => {
        if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
          // Check if any added node is a data-node-key element or contains one
          return Array.from(mutation.addedNodes).some((node) => {
            if (node.nodeType !== Node.ELEMENT_NODE) return false;
            const el = node as Element;
            return (
              el.hasAttribute?.("data-node-key") ||
              el.querySelector?.("[data-node-key]") !== null
            );
          });
        }
        if (mutation.type === "attributes") {
          // Attribute changes might affect layout (e.g., class changes)
          return (
            mutation.attributeName === "class" ||
            mutation.attributeName === "style" ||
            mutation.attributeName === "data-connected-to"
          );
        }
        return false;
      });

      if (hasRelevantChanges) {
        hasTriggeredUpdate = false;
        scheduleUpdate();
      }
    });

    // Observe the container for child additions and attribute changes
    mutationObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "data-connected-to"],
    });

    // Initial check - wait a bit to ensure React has rendered
    timeoutId = setTimeout(() => {
      scheduleUpdate();
    }, 50);

    return () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      if (rafId !== undefined) {
        cancelAnimationFrame(rafId);
      }
      if (mutationObserver) {
        mutationObserver.disconnect();
      }
    };
  }, [ast, containerRef, checkNodesReady]); // Added checkNodesReady to dependencies

  // Also watch for layout mode changes by observing class changes
  React.useEffect(() => {
    if (!containerRef.current) return;

    const container = containerRef.current;

    // Use MutationObserver to detect class changes (layout mode changes)
    const observer = new MutationObserver(() => {
      const isHorizontalMode =
        container.classList.contains("horizontal-mode") ||
        container.closest(".horizontal-mode") !== null;
      const currentLayoutMode = isHorizontalMode ? "horizontal" : "vertical";

      if (layoutModeRef.current !== currentLayoutMode) {
        // Layout mode changed, force update
        astStringRef.current = "";
        layoutModeRef.current = currentLayoutMode;

        // Wait for nodes to be fully rendered using multiple RAF calls
        let frameCount = 0;
        const maxFrames = 3;

        const update = () => {
          frameCount++;
          if (frameCount < maxFrames) {
            rafRef.current = requestAnimationFrame(update);
          } else {
            updateConnectionsRef.current();
            rafRef.current = undefined;
          }
        };

        if (rafRef.current === undefined) {
          rafRef.current = requestAnimationFrame(update);
        }
      }
    });

    observer.observe(container, {
      attributes: true,
      attributeFilter: ["class"],
      subtree: true,
    });

    return () => {
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef]);

  // Also update on resize - wait for rendering to complete
  React.useEffect(() => {
    if (!containerRef.current) return;

    const resizeObserver = new ResizeObserver(() => {
      if (rafRef.current === undefined) {
        // Wait for multiple frames to ensure rendering is complete after resize
        let frameCount = 0;
        const maxFrames = 2;

        const update = () => {
          frameCount++;
          if (frameCount < maxFrames) {
            rafRef.current = requestAnimationFrame(update);
          } else {
            updateConnections();
            rafRef.current = undefined;
          }
        };

        rafRef.current = requestAnimationFrame(update);
      }
    });

    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
    };
  }, [containerRef]); // Removed updateConnections from dependencies, using ref instead

  if (!containerRef.current) {
    return null;
  }

  const container = containerRef.current;
  const isHorizontal = layoutMode === "horizontal";

  return (
    <svg ref={svgRef} className="comp-rp-connections-layer">
      {connections.map((conn, index) => {
        const isPhantomLocation =
          (addContext &&
          addContext.fromKey === conn.fromKey &&
          addContext.toKey === conn.toKey) ||
          (plusButtonMenuContext &&
          plusButtonMenuContext.fromKey === conn.fromKey &&
          plusButtonMenuContext.toKey === conn.toKey);

        const isHovered = hoveredConnection === index;

        // Compute connection flow status from node states.
        // If a node doesn't have its own flow state, inherit from its
        // nearest ancestor that does (e.g., nodes inside an if-branch
        // inherit from the if-block itself).
        const resolveFlowState = (key: string) => {
          if (!key) return undefined;
          const direct = flowState.get(key);
          if (direct) return direct;
          // Walk up the key hierarchy: "root-1-then-0" → "root-1-then" → "root-1"
          const parts = key.split('-');
          for (let i = parts.length - 1; i >= 1; i--) {
            const parentKey = parts.slice(0, i).join('-');
            const parentState = flowState.get(parentKey);
            if (parentState) return parentState;
          }
          // For sequential nodes (root-N): if a later sibling has state, this one is done
          if (parts.length === 2) {
            const prefix = parts[0];
            const idx = parseInt(parts[1], 10);
            if (!isNaN(idx)) {
              for (const [k, s] of flowState) {
                if (!k.startsWith(`${prefix}-`)) continue;
                const sp = k.split('-');
                if (sp.length >= 2) {
                  const si = parseInt(sp[1], 10);
                  if (!isNaN(si) && si > idx && (s.status === 'done' || s.status === 'running')) {
                    return { status: 'done' as const };
                  }
                }
              }
            }
          }
          return undefined;
        };

        let connFlowStatus: ConnectionFlowStatus = 'idle';
        if (flowState.size > 0) {
          const fromState = resolveFlowState(conn.fromKey || '');
          const toState = resolveFlowState(conn.toKey || '');
          if (fromState?.status === 'done' && toState?.status === 'done') {
            connFlowStatus = 'done';
          } else if (fromState?.status === 'done' && toState?.status === 'running') {
            connFlowStatus = 'running';
          } else if (fromState?.status === 'done' && toState?.status === 'error') {
            connFlowStatus = 'error';
          } else if (fromState?.status === 'skipped' || toState?.status === 'skipped') {
            connFlowStatus = 'skipped';
          // Label-to-node connections (fromKey is empty): inherit from target
          } else if (!conn.fromKey && toState?.status === 'done') {
            connFlowStatus = 'done';
          } else if (!conn.fromKey && toState?.status === 'running') {
            connFlowStatus = 'running';
          } else if (fromState?.status === 'done') {
            connFlowStatus = 'done';
          }
        }

        return (
          <ConnectionPath
            key={index}
            from={conn.from}
            to={conn.to}
            fromKey={conn.fromKey || ""}
            toKey={conn.toKey || ""}
            isHorizontal={isHorizontal}
            isHovered={isHovered}
            isActive={isPhantomLocation || false}
            flowStatus={connFlowStatus}
            onMouseEnter={() => handleConnectionHover(index)}
            onMouseLeave={() => handleConnectionHover(null)}
            onAddNode={onAddNode}
            onContextMenu={onPlusButtonContextMenu}
          />
        );
      })}

      {/* Add button for leaf nodes when hovered */}
      {(() => {
        const isHorizontalLayout = layoutMode === "horizontal";
        const leafEntries = Array.from(leafNodes.entries());

        // Find last leaf nodes - both global and per-branch for if blocks
        // Group leaf nodes by their parent container (branch prefix)
        const branchGroups = new Map<string, Array<[string, typeof leafEntries[0][1]]>>();

        leafEntries.forEach(([key, leaf]) => {
          // Extract the branch prefix (e.g., "root-0-then", "root-0-elseif-0", "root-0-else", or just parent key)
          // For if branches: root-X-then-Y -> branch is "root-X-then"
          // For elseif: root-X-elseif-Z-Y -> branch is "root-X-elseif-Z"
          // For else: root-X-else-Y -> branch is "root-X-else"
          let branchPrefix = 'root';
          const thenMatch = key.match(/^(.+-then)(-\d+)?$/);
          const elseifMatch = key.match(/^(.+-elseif-\d+)(-\d+)?$/);
          const elseMatch = key.match(/^(.+-else)(-\d+)?$/);

          if (thenMatch) {
            branchPrefix = thenMatch[1];
          } else if (elseifMatch) {
            branchPrefix = elseifMatch[1];
          } else if (elseMatch) {
            branchPrefix = elseMatch[1];
          } else {
            // For non-branch nodes, use parent key or 'root'
            const lastDash = key.lastIndexOf('-');
            branchPrefix = lastDash > 0 ? key.substring(0, lastDash) : 'root';
          }

          if (!branchGroups.has(branchPrefix)) {
            branchGroups.set(branchPrefix, []);
          }
          branchGroups.get(branchPrefix)!.push([key, leaf]);
        });

        // Find last node in each branch group
        const lastLeafKeys = new Set<string>();
        branchGroups.forEach((entries) => {
          let maxPosition = -Infinity;
          let lastKey: string | null = null;
          entries.forEach(([key, leaf]) => {
            const position = isHorizontalLayout ? leaf.right : leaf.bottom;
            if (position > maxPosition) {
              maxPosition = position;
              lastKey = key;
            }
          });
          if (lastKey) {
            lastLeafKeys.add(lastKey);
          }
        });

        return leafEntries.map(([key, leaf]) => {
          const isPhantomLocation = (addContext && addContext.fromKey === key && !addContext.toKey) ||
            (plusButtonMenuContext && plusButtonMenuContext.fromKey === key && !plusButtonMenuContext.toKey);
          const isHovered = hoveredNodeKey === key || isPhantomLocation;
          const isLastLeafNode = lastLeafKeys.has(key);

          return (
            <LeafNodePlusButton
              key={`leaf-${key}`}
              nodeKey={key}
              leaf={leaf}
              isHorizontal={isHorizontalLayout}
              isHovered={isHovered}
              isPhantomLocation={isPhantomLocation || false}
              isLastLeafNode={isLastLeafNode}
              onMouseEnter={setHoveredNodeKeyWithDebounce}
              onMouseLeave={() => {
                // Don't clear if this is the active add context
                if (!isPhantomLocation) {
                  clearHoveredNodeKey();
                }
              }}
              onAddNode={onAddNode}
              onContextMenu={onPlusButtonContextMenu}
            />
          );
        });
      })()}
    </svg>
  );
}
