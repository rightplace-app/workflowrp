import { useEffect, useCallback } from "react";
import { useAtom, useSetAtom, useAtomValue } from "jotai";
import type { ASTNode, TabInfo } from "../types";
import { findNodeInAST } from "../utils/astUtils";
import { getNodeLabel, formatExpr, getDecoratorValue } from "../utils/nodeUtils";
import {
  tabsAtom,
  activeTabAtom,
  expandedNodesAtom,
  astAtom,
  onToggleNodeAtom,
  onSetActiveTabAtom,
  onCloseTabAtom,
  breadcrumbAtom,
  BreadcrumbItem,
} from "../atoms";

export function useTabManager() {
  const [tabs, setTabs] = useAtom(tabsAtom);
  const [activeTab, setActiveTab] = useAtom(activeTabAtom);
  const setExpandedNodes = useSetAtom(expandedNodesAtom);
  const ast = useAtomValue(astAtom);
  const setBreadcrumb = useSetAtom(breadcrumbAtom);

  const setOnToggleNode = useSetAtom(onToggleNodeAtom);
  const setOnSetActiveTab = useSetAtom(onSetActiveTabAtom);
  const setOnCloseTab = useSetAtom(onCloseTabAtom);

  // Update tabs when AST changes. Bail out when the AST is still
  // empty (initial mount, restore-from-localStorage, parse in-flight)
  // — wiping tabs at that point would erase the host-restored tab
  // strip before the parse completes. Once the AST is populated, the
  // sync loop below trims tabs whose nodeKeys no longer resolve.
  useEffect(() => {
    if (!ast || ast.length === 0) return;

    // A tab is known by its place in the script. A step added or removed above
    // it moves the block: a function or an event is found again by its name, and
    // a tab whose place now holds another kind of step is closed.
    const moved = (tab: TabInfo): TabInfo => {
      const name = (node?: ASTNode | null) => node && `${node.type} ${node.name ?? node.eventName ?? ""}`;
      if (tab.node?.type !== "define" && tab.node?.type !== "onBlock") return tab;
      if (name(findNodeInAST(tab.nodeKey, ast)) === name(tab.node)) return tab;
      const at = ast.findIndex((node) => name(node) === name(tab.node));
      return at < 0 ? tab : { ...tab, id: `root-${at}`, nodeKey: `root-${at}` };
    };
    const activeNow = tabs.find((tab) => tab.id === activeTab);
    const activeId = activeNow ? moved(activeNow).id : activeTab;
    if (activeId !== activeTab) setActiveTab(activeId);

    setTabs((prevTabs) => {
      const updatedTabs: TabInfo[] = [];

      for (const tab of prevTabs.map(moved)) {
        if (tab.nodeKey.startsWith("func-")) {
          updatedTabs.push(tab);
        } else {
          const node = findNodeInAST(tab.nodeKey, ast);
          if (node && (!tab.node || node.type === tab.node.type)) {
            const doTitle = (node.type === "do" || node.type === "node") ? getDecoratorValue(node, "title") : undefined;
            const tabLabel =
              node.type === "define"
                ? `def ${node.name || "function"}`
                : node.type === "forLoop"
                ? getNodeLabel(node)
                : node.type === "do"
                ? doTitle ? `do:${doTitle}` : "do"
                : node.type === "node"
                ? doTitle ? `node:${doTitle}` : (node.label || "node")
                : getNodeLabel(node);

            updatedTabs.push({
              ...tab,
              label: tabLabel,
              node: node,
            });
          }
        }
      }

      if (
        activeId !== "main" &&
        !updatedTabs.find((t) => t.id === activeId)
      ) {
        Promise.resolve().then(() => setActiveTab("main"));
      }

      return updatedTabs;
    });
  }, [ast]);

  // Tabs management functions
  const toggleNode = useCallback(
    (nodeKey: string, node: ASTNode) => {
      setExpandedNodes((prev) => {
        const newSet = new Set(prev);
        const isExpanded = newSet.has(nodeKey);

        if (isExpanded) {
          newSet.delete(nodeKey);
          setTabs((prevTabs) => {
            const newTabs = prevTabs.filter((tab) => tab.nodeKey !== nodeKey);
            if (activeTab === nodeKey && newTabs.length > 0) {
              setActiveTab("main");
              setBreadcrumb([]);
            } else if (activeTab === nodeKey) {
              setActiveTab("main");
              setBreadcrumb([]);
            }
            return newTabs;
          });
        } else {
          newSet.add(nodeKey);
          const doTitle = (node.type === "do" || node.type === "node") ? getDecoratorValue(node, "title") : undefined;
          const tabLabel =
            node.type === "define"
              ? `def ${node.name || "function"}`
              : node.type === "forLoop"
              ? getNodeLabel(node)
              : node.type === "ifBlock"
              ? `if ${formatExpr(node.conditionExpr) || "condition"}`
              : node.type === "together"
              ? "together"
              : node.type === "do"
              ? doTitle ? `do:${doTitle}` : "do"
              : node.type === "node"
              ? doTitle ? `node:${doTitle}` : (node.label || "node")
              : getNodeLabel(node);

          const newTab: TabInfo = {
            id: nodeKey,
            label: tabLabel,
            nodeKey: nodeKey,
            node: node,
          };

          setTabs((prevTabs) => {
            if (prevTabs.some((tab) => tab.nodeKey === nodeKey)) {
              return prevTabs;
            }
            return [...prevTabs, newTab];
          });

          // Update breadcrumb when entering a node - always include main
          setBreadcrumb([
            {
              nodeKey: "main",
              label: "main",
              node: null,
            },
            {
              nodeKey: nodeKey,
              label: tabLabel,
              node: node,
            },
          ]);

          setActiveTab(nodeKey);
        }

        return newSet;
      });
    },
    [activeTab, setTabs, setActiveTab, setExpandedNodes, setBreadcrumb]
  );

  const closeTab = useCallback(
    (tabId: string, nodeKey: string) => {
      setTabs((prevTabs) => prevTabs.filter((t) => t.id !== tabId));
      setExpandedNodes((prev) => {
        const newSet = new Set(prev);
        newSet.delete(nodeKey);
        return newSet;
      });
      if (activeTab === tabId) {
        setActiveTab("main");
      }
    },
    [activeTab, setTabs, setActiveTab, setExpandedNodes]
  );

  // Set callback atoms when callbacks change
  useEffect(() => {
    setOnToggleNode(() => toggleNode);
  }, [toggleNode, setOnToggleNode]);

  useEffect(() => {
    setOnSetActiveTab(() => setActiveTab);
  }, [setActiveTab, setOnSetActiveTab]);

  useEffect(() => {
    setOnCloseTab(() => closeTab);
  }, [closeTab, setOnCloseTab]);

  // Update breadcrumb when activeTab changes
  useEffect(() => {
    if (activeTab === "main") {
      setBreadcrumb([]);
      return;
    }

    const tab = tabs.find((t) => t.id === activeTab);
    if (!tab) {
      setBreadcrumb([]);
      return;
    }

    // Build breadcrumb path - always start with main
    const breadcrumbPath: BreadcrumbItem[] = [
      {
        nodeKey: "main",
        label: "main",
        node: null,
      },
    ];

    // Add the current tab
    breadcrumbPath.push({
      nodeKey: tab.nodeKey,
      label: tab.label,
      node: tab.node,
    });

    setBreadcrumb(breadcrumbPath);
  }, [activeTab, tabs, setBreadcrumb]);

  return {
    tabs,
    activeTab,
    setActiveTab,
    closeTab,
    toggleNode,
  };
}
