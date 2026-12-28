/**
 * Node selection atoms
 */

import { atom } from "jotai";
import type { ASTNode } from "../types";
import { findNodeInAST } from "../utils/astUtils";
import { astAtom } from "./ast";
import { selectedNodeKeyAtom } from "./settings";

// Selected node atoms
export const internalSelectedNodeAtom = atom(null as ASTNode | null);

// Derived atom: selectedNode from editor AST (automatically updates when editorAst changes)
// This ensures NodeForm always gets the latest node reference from the regenerated AST
export const selectedNodeFromEditorAstAtom = atom((get) => {
  // Day-4: editorAstAtom collapsed into astAtom; reads the same atom.
  const ast = get(astAtom);
  const selectedNodeKey = get(selectedNodeKeyAtom);

  if (!selectedNodeKey || !ast || ast.length === 0) {
    return null;
  }

  return findNodeInAST(selectedNodeKey, ast) || null;
});

// Multi-selection atoms
export const selectedNodeKeysAtom = atom([] as string[]);

// Last click position for mini popup mode
export const lastClickPositionAtom = atom({ x: 0, y: 0 } as { x: number; y: number });
