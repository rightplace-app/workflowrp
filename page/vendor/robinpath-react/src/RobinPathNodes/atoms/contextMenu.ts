/**
 * Context menu state atom
 */

import { atom } from "jotai";
import type { ASTNode } from "../types";

// Context menu state
export interface ContextMenuState {
  isOpen: boolean;
  position: { x: number; y: number };
  nodeKey: string | null;
  node: ASTNode | null;
  // Multi-selection support
  nodeKeys: string[];
  nodes: ASTNode[];
}

export const contextMenuAtom = atom<ContextMenuState>({
  isOpen: false,
  position: { x: 0, y: 0 },
  nodeKey: null,
  node: null,
  nodeKeys: [],
  nodes: [],
});
