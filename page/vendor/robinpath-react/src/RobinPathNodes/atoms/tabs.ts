/**
 * Tab management atoms
 */

import { atom } from "jotai";
import type { TabInfo } from "../types";

// Tabs / activeTab — session-only atoms. Persistence is host-owned
// via the centralized `initialUiState` / `onUiStateChange` channel
// on RobinPathNodes. The host strips the live `node` ref before
// serializing; `useTabManager` re-binds it from the live AST after
// restore.
export const tabsAtom = atom<TabInfo[]>([]);
export const activeTabAtom = atom<string>("main");
export const expandedNodesAtom = atom(new Set<string>());

// Sidebar expand/collapse state (for dev tool tree)
export const sidebarExpandedNodesAtom = atom(new Set<string>());
