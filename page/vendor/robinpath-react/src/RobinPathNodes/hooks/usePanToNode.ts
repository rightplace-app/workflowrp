import { useCallback, RefObject } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import type { ASTNode } from '../types';
import { findNodeInAST } from '../utils/astUtils';
import {
  astAtom,
  eventASTAtom,
  selectedNodeKeyAtom,
  internalSelectedNodeAtom,
  isNodeEditorOpenAtom,
  onNodeClickAtom,
} from '../atoms';

interface UsePanToNodeOptions {
  nodesContainerRef: RefObject<HTMLDivElement>;
  transformRef: RefObject<any>;
  onNodeSelect?: (node: ASTNode | null) => void;
  onTransformChange?: (ref: any) => void;
}

export function usePanToNode({
  nodesContainerRef,
  transformRef,
  onNodeSelect,
  onTransformChange,
}: UsePanToNodeOptions) {
  const [ast] = useAtom(astAtom);
  const [eventAST] = useAtom(eventASTAtom);
  const [onNodeClick] = useAtom(onNodeClickAtom);
  const setSelectedNodeKey = useSetAtom(selectedNodeKeyAtom);
  const setInternalSelectedNode = useSetAtom(internalSelectedNodeAtom);
  const setIsNodeEditorOpen = useSetAtom(isNodeEditorOpenAtom);

  // Helper to pan to a node element
  const panToNodeElement = useCallback((nodeKey: string, animate: boolean) => {
    const nodesContainer = nodesContainerRef.current;
    if (!nodesContainer || !transformRef.current) return false;

    const nodeElement = nodesContainer.querySelector(`[data-node-key="${nodeKey}"]`) as HTMLElement;
    if (!nodeElement) return false;

    const viewportContainer = document.querySelector('.comp-rp-ast-transform-container__wrapper') as HTMLElement;
    const contentContainer = document.querySelector('.comp-rp-ast-transform-container__content') as HTMLElement;
    if (!viewportContainer || !contentContainer) return false;

    const scale = transformRef.current.state?.scale || 1;
    const viewportWidth = viewportContainer.clientWidth;
    const viewportHeight = viewportContainer.clientHeight;

    let nodeX = 0;
    let nodeY = 0;
    let el: HTMLElement | null = nodeElement;

    while (el && el !== contentContainer && el !== document.body) {
      nodeX += el.offsetLeft;
      nodeY += el.offsetTop;
      el = el.offsetParent as HTMLElement;
    }

    nodeX += nodeElement.offsetWidth / 2;
    nodeY += nodeElement.offsetHeight / 2;

    const newPositionX = (viewportWidth / 2) - (nodeX * scale);
    const newPositionY = (viewportHeight / 2) - (nodeY * scale);

    transformRef.current.setTransform(newPositionX, newPositionY, scale, animate ? 300 : 0);

    if (onTransformChange) {
      setTimeout(() => {
        if (transformRef.current) {
          onTransformChange(transformRef.current);
        }
      }, animate ? 350 : 50);
    }

    return true;
  }, [nodesContainerRef, transformRef, onTransformChange]);

  const panToNode = useCallback((nodeKey: string, options?: { select?: boolean; animate?: boolean; panEnabled?: boolean; openTab?: boolean }) => {
    const { select = true, animate = false, panEnabled = true, openTab = true } = options || {};

    // First, find and select the node
    if (select) {
      // Search in main AST with 'root' prefix, then in eventAST with 'event' prefix
      const node = findNodeInAST(nodeKey, ast) || findNodeInAST(nodeKey, eventAST || [], 'event');
      if (node) {
        if (openTab && onNodeClick) {
          // Use onNodeClick callback which handles tab opening for def/do/etc
          onNodeClick(node, nodeKey);
        } else {
          // Select without opening tabs (used for block nodes in navigator)
          setSelectedNodeKey(nodeKey);
          setInternalSelectedNode(node);
          onNodeSelect?.(node);
          setIsNodeEditorOpen(true);
        }
      }
    }

    // Skip panning if disabled (e.g., from navigator where we just want to open tabs)
    if (!panEnabled) {
      return;
    }

    // Try to pan to the node element immediately
    const panned = panToNodeElement(nodeKey, animate);

    // If element wasn't found (might be in a newly opened tab), retry after DOM updates
    // Use multiple retries with increasing delays to handle tab animations
    if (!panned) {
      const retryDelays = [100, 200, 400];
      retryDelays.forEach((delay) => {
        setTimeout(() => {
          panToNodeElement(nodeKey, animate);
        }, delay);
      });
    }
  }, [ast, eventAST, onNodeClick, setSelectedNodeKey, setInternalSelectedNode, onNodeSelect, setIsNodeEditorOpen, panToNodeElement]);

  return { panToNode };
}
