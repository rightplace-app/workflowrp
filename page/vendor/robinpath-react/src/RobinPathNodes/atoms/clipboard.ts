/**
 * Clipboard and recently used nodes atoms
 */

import { atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "../../../shims/jotai-utils";

// Recently used nodes tracking
export interface RecentNodeUsage {
  nodeType: string; // e.g., "core.log" or "math.add"
  count: number;
  lastUsed: string; // ISO date string
}

export const recentlyUsedNodesAtom = atomWithStorage<RecentNodeUsage[]>(
  "robinpath-recently-used-nodes",
  []
);

// Clipboard for node operations (stores the code string)
export interface NodeClipboard {
  code: string;
  nodeType: string;
  isCut: boolean;
  sourceNodeKey: string | null;
}

export const nodeClipboardAtom = atom<NodeClipboard | null>(null) as PrimitiveAtom<NodeClipboard | null>;
