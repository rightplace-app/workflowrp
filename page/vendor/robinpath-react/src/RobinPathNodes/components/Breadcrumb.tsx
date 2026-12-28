import React, { useMemo } from "react";
import { useAtom, useAtomValue } from "jotai";
import {
  astAtom,
  breadcrumbAtom,
  activeTabAtom,
  onSetActiveTabAtom,
  onCloseTabAtom,
  tabsAtom,
  selectedNodeKeyAtom,
  BreadcrumbItem,
} from "../atoms";
import type { ASTNode } from "../types";
import { getNodeIcon, getNodeLabel } from "../utils/nodeUtils";
import "./Breadcrumb.css";
import { IoCodeSlash } from "react-icons/io5";
import { VscClose } from "react-icons/vsc";

interface AncestorEntry {
  node: ASTNode;
  nodeKey: string;
}

/**
 * Walk the AST to find the ancestor chain ending at `targetKey`. Uses
 * the same nodeKey scheme as React Flow / useASTToFlow ("root-0",
 * "root-1-then-0", …) so the key on each entry matches what other
 * features (selection, pan-to-node) recognise.
 */
function findAncestorChain(ast: ASTNode[], targetKey: string): AncestorEntry[] {
  const chain: AncestorEntry[] = [];
  const walk = (nodes: ASTNode[], parentKey: string): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const key = `${parentKey}-${i}`;
      chain.push({ node, nodeKey: key });
      if (key === targetKey) return true;
      const n = node as any;
      if (n.body && walk(n.body, key)) return true;
      if (n.thenBranch && walk(n.thenBranch, `${key}-then`)) return true;
      if (n.elseBranch && walk(n.elseBranch, `${key}-else`)) return true;
      if (Array.isArray(n.elseifBranches)) {
        for (let j = 0; j < n.elseifBranches.length; j++) {
          const b = n.elseifBranches[j];
          if (b?.body && walk(b.body, `${key}-elseif-${j}`)) return true;
        }
      }
      if (Array.isArray(n.blocks)) {
        for (let j = 0; j < n.blocks.length; j++) {
          const b = n.blocks[j];
          if (b?.body && walk(b.body, `${key}-block-${j}`)) return true;
        }
      }
      chain.pop();
    }
    return false;
  };
  walk(ast, "root");
  return chain;
}

export function Breadcrumb() {
  const [breadcrumb, setBreadcrumb] = useAtom(breadcrumbAtom);
  const activeTab = useAtomValue(activeTabAtom);
  const onSetActiveTab = useAtomValue(onSetActiveTabAtom);
  const onCloseTab = useAtomValue(onCloseTabAtom);
  const tabs = useAtomValue(tabsAtom);
  const selectedNodeKey = useAtomValue(selectedNodeKeyAtom);
  const ast = useAtomValue(astAtom);

  // Derive a breadcrumb from the current selection's ancestor chain so
  // sub-node selections inside def/do/for/together still show context,
  // not just tab switches. Only applies on main tab; sub-tabs use the
  // tab-driven breadcrumb set by useTabManager.
  const derivedFromSelection = useMemo<BreadcrumbItem[]>(() => {
    if (activeTab !== "main" || !selectedNodeKey || !ast) return [];
    const chain = findAncestorChain(ast, selectedNodeKey);
    if (chain.length === 0) return [];
    // ifBlock is structurally part of the path but reads visually as
    // the same canvas surface (the cluster groups all branches), so
    // it shouldn't appear in the breadcrumb. Selecting an ifBlock
    // itself suppresses the breadcrumb entirely; selecting a child
    // inside one skips the ifBlock layer in the chain.
    const filtered = chain.filter(({ node }) => node.type !== "ifBlock");
    if (filtered.length === 0) return [];
    const items: BreadcrumbItem[] = [
      { nodeKey: "main", label: "main", node: null },
    ];
    filtered.forEach(({ node, nodeKey }) => {
      items.push({ nodeKey, label: getNodeLabel(node), node });
    });
    return items;
  }, [activeTab, selectedNodeKey, ast]);

  const items = derivedFromSelection.length > 0 ? derivedFromSelection : breadcrumb;

  if (items.length === 0) return null;

  // On the main tab, suppress the "main → singleTopLevelNode" path —
  // a top-level click isn't a breadcrumb-worthy hierarchy. Sub-tabs
  // (def/do/for/together inside-views) always show the breadcrumb,
  // even at length 2, because that two-step path *is* the navigation
  // context the user needs.
  if (activeTab === "main" && derivedFromSelection.length > 0 && items.length <= 2) {
    return null;
  }

  const handleBreadcrumbClick = (item: BreadcrumbItem, index: number) => {
    if (onSetActiveTab) {
      onSetActiveTab(item.nodeKey);
    }
    // Truncate breadcrumb to clicked item
    setBreadcrumb(breadcrumb.slice(0, index + 1));
  };

  const handleClose = () => {
    // Close the active tab entirely (tab strip + node-editor expansion)
    // when there is one. Falls back to the legacy "go to parent" walk
    // for selection-derived breadcrumbs on the main tab where there is
    // no tab to close.
    if (activeTab !== "main" && onCloseTab) {
      const tab = tabs.find((t) => t.id === activeTab);
      if (tab) {
        onCloseTab(tab.id, tab.nodeKey);
        setBreadcrumb([]);
        return;
      }
    }
    if (breadcrumb.length > 1) {
      const parentItem = breadcrumb[breadcrumb.length - 2];
      if (onSetActiveTab) {
        onSetActiveTab(parentItem.nodeKey);
      }
      setBreadcrumb(breadcrumb.slice(0, -1));
    } else {
      if (onSetActiveTab) {
        onSetActiveTab("main");
      }
      setBreadcrumb([]);
    }
  };

  return (
    <div className="comp-rp-breadcrumb">
      <div className="comp-rp-breadcrumb__items">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          const node = item.node;

          return (
            <React.Fragment key={item.nodeKey}>
              <button
                className={`comp-rp-breadcrumb__item ${
                  isLast ? "comp-rp-breadcrumb__item-active" : ""
                }`}
                onClick={() => !isLast && handleBreadcrumbClick(item, index)}
                disabled={isLast}
              >
                {node && (
                  <span className="comp-rp-breadcrumb__icon">
                    {getNodeIcon(node.type, node)}
                  </span>
                )}
                {!node && item.nodeKey === "main" && (
                  <span className="comp-rp-breadcrumb__icon">
                    <IoCodeSlash />
                  </span>
                )}
                <span className="comp-rp-breadcrumb__label">{item.label}</span>
              </button>
              {!isLast && (
                <span className="comp-rp-breadcrumb__separator">›</span>
              )}
            </React.Fragment>
          );
        })}
      </div>
      <button
        className="comp-rp-breadcrumb__close"
        onClick={handleClose}
        title={activeTab !== "main" ? "Close tab" : "Go to parent level"}
      >
        <VscClose />
      </button>
    </div>
  );
}
