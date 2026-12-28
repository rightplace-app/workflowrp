/**
 * Callback atoms - event handlers set once for stable references
 */

import React from "react";
import { atom } from "jotai";
import type { ASTNode } from "../types";

// Callback atoms - these are set once and provide stable references
export const onToggleNodeAtom = atom(
  null as ((nodeKey: string, node: ASTNode) => void) | null
);

export const onSetActiveTabAtom = atom(
  null as ((tabId: string) => void) | null
);

export const onCloseTabAtom = atom(
  null as ((tabId: string, nodeKey: string) => void) | null
);

export const onNodeClickAtom = atom(
  null as ((node: ASTNode, nodeKey: string, e?: React.MouseEvent) => void) | null
);

export const onNodeDoubleClickAtom = atom(
  null as ((node: ASTNode, nodeKey: string) => void) | null
);

export const onNodeContextMenuAtom = atom(
  null as ((e: React.MouseEvent, node: ASTNode, nodeKey: string, multiNodes?: ASTNode[], multiNodeKeys?: string[]) => void) | null
);

// Drag-to-reorder callbacks
export const onNodeDragStartAtom = atom(
  null as ((node: ASTNode, nodeKey: string, e: React.DragEvent) => void) | null
);

export const onNodeDragOverAtom = atom(
  null as ((node: ASTNode, nodeKey: string, e: React.DragEvent) => void) | null
);

export const onNodeDropAtom = atom(
  null as ((node: ASTNode, nodeKey: string, e: React.DragEvent) => void) | null
);

export const onNodeDragEndAtom = atom(
  null as (() => void) | null
);

/** The nodeKey of the current drop target + position */
export const dropTargetAtom = atom(
  null as { nodeKey: string; position: 'before' | 'after' } | null
);
