/**
 * UI state atoms - hover, node map, code position
 */

import { atom } from "jotai";
import type { ASTNode } from "../types";
import { astAtom, eventASTAtom, extractedFunctionsAtom } from "./ast";
import { activeTabAtom, tabsAtom } from "./tabs";

/** True when Space is held — Figma-style pan mode */
export const isSpacePanningAtom = atom(false);

/** React Flow instance — set by InnerCanvas, used by ZoomControls */
export const reactFlowInstanceAtom = atom<any>(null);

/**
 * Counter atom that triggers a forced layout pass inside `useLayoutNodes`.
 * Bumped by the pane context menu's "Auto Arrange" action and any other
 * caller that needs to repopulate elk's positions and re-fit the view
 * (e.g. after stripping every `@pos` decorator from the AST). Treat as
 * an event channel: increment the counter, the consumer in
 * `useLayoutNodes` notices the new value and runs `runLayout({fit:true})`.
 */
export const forceLayoutCounterAtom = atom<number>(0);

/** Monaco theme injected by host app — name or IStandaloneThemeData */
export const monacoThemeAtom = atom<string | Record<string, any> | null>(null);

// Layout and UI atoms
export const hoveredConnectionAtom = atom(
  null as { from: string | null; to: string | null } | null
);

// Node map atom (for tracking rendered nodes)
export const nodeMapAtom = atom(
  new Map<string, { node: ASTNode; key: string }>()
);

// Refs that need to be stored (these are component-specific, but we can use atoms for them)
export const selectedNodeCodePosAtom = atom(
  null as {
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
    type: string;
  } | null
);

// Computed atoms for better performance
// AST for connections (based on active tab)
export const astForConnectionsAtom = atom((get) => {
  const ast = get(astAtom);
  const eventAST = get(eventASTAtom);
  const activeTab = get(activeTabAtom);
  const tabs = get(tabsAtom);
  const extractedFunctions = get(extractedFunctionsAtom);

  if (activeTab === "main") {
    // Main canvas hides events (onBlock) and functions (define) — both
    // open in their own tabs via the navigator. Match what the canvas
    // actually renders so the connections layer doesn't draw to phantom
    // nodes.
    return ast.filter(
      (node) => node && node.type !== "onBlock" && node.type !== "define"
    );
  }

  const tab = tabs.find((t) => t.id === activeTab);
  if (!tab) return ast;

  // Check if active tab is a function tab
  if (tab.nodeKey.startsWith("func-")) {
    const funcName = tab.nodeKey.replace("func-", "");
    const func = extractedFunctions.find((f: ASTNode) => f.name === funcName);
    if (func && func.body) {
      return func.body;
    }
  } else if (tab.nodeKey.startsWith("event-")) {
    // Get the event handler's body AST
    const index = parseInt(tab.nodeKey.replace("event-", ""), 10);
    if (!isNaN(index) && eventAST && eventAST[index]) {
      const eventNode = eventAST[index];
      if (eventNode.body) {
        return eventNode.body;
      }
    }
  } else if (tab.node) {
    // For other tabs (like forLoop, define, etc.), use the node's body if it exists
    if (tab.node.type === "forLoop" && tab.node.body) {
      return tab.node.body;
    } else if (tab.node.type === "define" && tab.node.body) {
      return tab.node.body;
    } else if (tab.node.type === "do" && tab.node.body) {
      return tab.node.body;
    } else if (tab.node.type === "node" && tab.node.body) {
      return tab.node.body;
    }
  }

  return ast;
});
