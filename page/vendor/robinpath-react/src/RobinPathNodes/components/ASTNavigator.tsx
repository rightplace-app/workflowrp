import { RUN_AVAILABLE } from "../../../shims/run-available";
import React, { useMemo, useState, useCallback } from 'react';
import { useAtom } from 'jotai';
import { VscChevronDown, VscChevronRight, VscSearch, VscClose } from 'react-icons/vsc';
import { Accordion } from './ui/Accordion';
import { useAtomValue } from 'jotai';
import {
  devToolSelectedNodeKeyAtom,
  sidebarExpandedNodesAtom,
  scriptStructureAtom,
  nodeFlowStateAtom,
  variablesAtom,
  formVariablesAtom,
  astAtom,
} from '../atoms';
import { findNodeInAST, findVariableUsages } from '../utils/astUtils';
import { getNodeLabel } from '../utils/nodeUtils';
import './ASTNavigator.css';

const ARRAY_TRIM_LIMIT = 99;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

interface JsonTreeProps {
  value: unknown;
  name?: string;
  depth?: number;
  defaultExpanded?: boolean;
}

function JsonTree({ value, name, depth = 0, defaultExpanded = false }: JsonTreeProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showAll, setShowAll] = useState(false);

  const isArr = Array.isArray(value);
  const isObj = isPlainObject(value);
  const isContainer = isArr || isObj;

  if (!isContainer) {
    let display: string;
    if (typeof value === 'string') display = `"${value}"`;
    else if (value === null) display = 'null';
    else if (value === undefined) display = 'undefined';
    else display = String(value);
    const cls = value === null || value === undefined
      ? 'comp-rp-json__null'
      : typeof value === 'string'
      ? 'comp-rp-json__string'
      : typeof value === 'number'
      ? 'comp-rp-json__number'
      : typeof value === 'boolean'
      ? 'comp-rp-json__boolean'
      : 'comp-rp-json__primitive';
    return (
      <div className="comp-rp-json__row" style={{ paddingLeft: `${depth * 12}px` }}>
        {name !== undefined && <span className="comp-rp-json__key">{name}:</span>}
        <span className={`comp-rp-json__value ${cls}`}>{display}</span>
      </div>
    );
  }

  const arr = isArr ? (value as unknown[]) : null;
  const obj = isObj ? (value as Record<string, unknown>) : null;
  const count = arr ? arr.length : Object.keys(obj!).length;
  const summary = isArr ? `Array(${count})` : `Object{${count}}`;

  const visibleArr = arr && !showAll && count > ARRAY_TRIM_LIMIT
    ? arr.slice(0, ARRAY_TRIM_LIMIT)
    : arr;
  const hiddenCount = arr && count > ARRAY_TRIM_LIMIT && !showAll
    ? count - ARRAY_TRIM_LIMIT
    : 0;

  return (
    <div className="comp-rp-json__node">
      <button
        type="button"
        className="comp-rp-json__row comp-rp-json__row--toggle"
        style={{ paddingLeft: `${depth * 12}px` }}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="comp-rp-json__chevron">
          {expanded ? <VscChevronDown size={10} /> : <VscChevronRight size={10} />}
        </span>
        {name !== undefined && <span className="comp-rp-json__key">{name}:</span>}
        <span className="comp-rp-json__summary">{summary}</span>
      </button>
      {expanded && (
        <div className="comp-rp-json__children">
          {arr && visibleArr!.map((child, i) => (
            <JsonTree key={i} value={child} name={String(i)} depth={depth + 1} />
          ))}
          {arr && hiddenCount > 0 && (
            <button
              type="button"
              className="comp-rp-json__expand-more"
              style={{ paddingLeft: `${(depth + 1) * 12}px` }}
              onClick={() => setShowAll(true)}
            >
              + {hiddenCount} more (expand to view)
            </button>
          )}
          {obj && Object.entries(obj).map(([k, v]) => (
            <JsonTree key={k} value={v} name={k} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

interface VariableRowProps {
  name: string;
  value: unknown;
}

function VariableRow({ name, value }: VariableRowProps) {
  // Drag-out: same MIME (`application/robinpath-variable`) NodeForm +
  // AssignmentNodeForm already accept. Payload is the bare variable
  // name; the drop handler flips the target field's `_type` to `var`
  // and stores the name without the `$` prefix (the AST-to-source
  // emitter prepends `$` when it serializes a var-kind argument).
  //
  // Only top-level rows are draggable. Nested JSON properties stay
  // un-draggable for now — supporting `$user.email` style drops would
  // need a richer path payload and dot-access at the drop site.
  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.dataTransfer.setData('application/robinpath-variable', name);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const isContainer = Array.isArray(value) || isPlainObject(value);
  if (isContainer) {
    return (
      <div
        className="comp-rp-nav-list__item comp-rp-nav-list__item--value comp-rp-nav-list__item--json comp-rp-nav-list__item--draggable"
        draggable
        onDragStart={handleDragStart}
        title="Drag onto a node input"
      >
        <JsonTree value={value} name={name} depth={0} />
      </div>
    );
  }
  return (
    <div
      className="comp-rp-nav-list__item comp-rp-nav-list__item--value comp-rp-nav-list__item--draggable"
      draggable
      onDragStart={handleDragStart}
      title="Drag onto a node input"
    >
      <span className="comp-rp-nav-list__label">{name}</span>
      <span className="comp-rp-nav-list__value">
        {typeof value === 'string' ? value : JSON.stringify(value)}
      </span>
    </div>
  );
}

interface StructureNode {
  key: string;
  label: string;
  type: string;
  children?: StructureNode[];
}

interface ScriptStructure {
  main?: StructureNode[];
  functions?: StructureNode[];
  events?: StructureNode[];
}

// Helper to recursively find nodes of a specific type
function findNodesOfType(nodes: StructureNode[], types: string[]): StructureNode[] {
  const result: StructureNode[] = [];

  function traverse(nodeList: StructureNode[]) {
    for (const node of nodeList) {
      if (types.includes(node.type)) {
        result.push(node);
      }
      if (node.children) {
        traverse(node.children);
      }
    }
  }

  traverse(nodes);
  return result;
}

// Block types that should NOT open a tab when clicked directly
const BLOCK_TYPES = ['define', 'do', 'forLoop', 'ifBlock', 'together', 'onBlock'];

interface ASTNavigatorProps {
  onNodeSelect?: (nodeKey: string) => void;
  onPanToNode?: (nodeKey: string, options?: { openTab?: boolean }) => void;
  onCollapse?: () => void;
  className?: string;
}

export function ASTNavigator({ onNodeSelect, onPanToNode, className = '' }: ASTNavigatorProps) {
  const [scriptStructure] = useAtom(scriptStructureAtom);
  const [devToolSelectedNodeKey, setDevToolSelectedNodeKey] = useAtom(devToolSelectedNodeKeyAtom);
  const [sidebarExpandedNodes, setSidebarExpandedNodes] = useAtom(sidebarExpandedNodesAtom);
  const flowState = useAtomValue(nodeFlowStateAtom);
  const variables = useAtomValue(variablesAtom);
  const formVariables = useAtomValue(formVariablesAtom);
  const editorAst = useAtomValue(astAtom);

  // Active inner tab: structural nodes vs runtime variables.
  const [activeTab, setActiveTab] = useState<'nodes' | 'variables'>('nodes');

  // Track which accordion sections are expanded
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(['all', 'variables-selected', 'variables-all']));
  const [search, setSearch] = useState('');
  const searchLower = search.trim().toLowerCase();
  const isSearching = searchLower.length > 0;

  const toggleSection = useCallback((section: string) => {
    setExpandedSections(prev => {
      const newSet = new Set(prev);
      if (newSet.has(section)) {
        newSet.delete(section);
      } else {
        newSet.add(section);
      }
      return newSet;
    });
  }, []);

  // Extract different types of blocks
  const { allNodes, functions, events, doBlocks, togetherBlocks, conditionals } = useMemo(() => {
    if (!scriptStructure) {
      return { allNodes: [], functions: [], events: [], doBlocks: [], togetherBlocks: [], conditionals: [] };
    }

    const structure = scriptStructure as ScriptStructure;
    const mainNodes = structure.main || [];
    const funcNodes = structure.functions || [];
    const eventNodes = structure.events || [];

    // All nodes is just mainNodes (which already contains functions)
    // funcNodes and eventNodes are separate filtered views, not additional nodes
    const allNodes = mainNodes;

    // Functions are already in structure.functions
    const functions = funcNodes;

    // Events (on blocks) are already in structure.events
    const events = eventNodes;

    // Find do blocks in main
    const doBlocks = findNodesOfType(mainNodes, ['do']);

    // Find together blocks in main
    const togetherBlocks = findNodesOfType(mainNodes, ['together']);

    // Find conditionals (if blocks) in main
    const conditionals = findNodesOfType(mainNodes, ['ifBlock']);

    return { allNodes, functions, events, doBlocks, togetherBlocks, conditionals };
  }, [scriptStructure]);

  // ── Search filter ──
  // Tree filter: keep node if its own label/type matches OR any
  // descendant matches. Returned nodes shallow-clone with pruned
  // children so the tree retains structure but hides irrelevant
  // siblings. Empty array when nothing matches → caller can hide
  // the whole section.
  const filterTree = useCallback((nodes: StructureNode[], q: string): StructureNode[] => {
    if (!q) return nodes;
    const out: StructureNode[] = [];
    for (const node of nodes) {
      const selfMatches =
        node.label.toLowerCase().includes(q) ||
        node.type.toLowerCase().includes(q);
      const filteredChildren = node.children ? filterTree(node.children, q) : [];
      if (selfMatches || filteredChildren.length > 0) {
        out.push({ ...node, children: filteredChildren.length > 0 ? filteredChildren : node.children });
      }
    }
    return out;
  }, []);

  const filterFlat = useCallback((nodes: StructureNode[], q: string): StructureNode[] => {
    if (!q) return nodes;
    return nodes.filter(
      n => n.label.toLowerCase().includes(q) || n.type.toLowerCase().includes(q)
    );
  }, []);

  const filteredAll = useMemo(() => filterTree(allNodes, searchLower), [allNodes, searchLower, filterTree]);
  const filteredFunctions = useMemo(() => filterTree(functions, searchLower), [functions, searchLower, filterTree]);
  const filteredEvents = useMemo(() => filterTree(events, searchLower), [events, searchLower, filterTree]);
  const filteredDoBlocks = useMemo(() => filterFlat(doBlocks, searchLower), [doBlocks, searchLower, filterFlat]);
  const filteredTogetherBlocks = useMemo(() => filterFlat(togetherBlocks, searchLower), [togetherBlocks, searchLower, filterFlat]);
  const filteredConditionals = useMemo(() => filterFlat(conditionals, searchLower), [conditionals, searchLower, filterFlat]);

  const handleNodeClick = useCallback((nodeKey: string, nodeType?: string, isChildOfBlock?: boolean, forceOpenTab?: boolean) => {
    setDevToolSelectedNodeKey(nodeKey);
    onNodeSelect?.(nodeKey);

    // Skip for "all" which isn't a real node
    if (nodeKey === 'all') return;

    const isBlockNode = nodeType && BLOCK_TYPES.includes(nodeType);

    // Determine if we should open a tab:
    // - forceOpenTab: YES (used for Functions/Events/Do/Together/Conditionals sections)
    // - Children of blocks: YES (open the parent block's tab)
    // - Block nodes themselves in "All" section: NO (just pan to it)
    // - Regular nodes: YES (normal behavior)
    const shouldOpenTab = forceOpenTab || isChildOfBlock || !isBlockNode;

    onPanToNode?.(nodeKey, { openTab: shouldOpenTab });
  }, [setDevToolSelectedNodeKey, onNodeSelect, onPanToNode]);

  const toggleTreeNode = useCallback((e: React.MouseEvent, nodeKey: string) => {
    e.stopPropagation();
    setSidebarExpandedNodes(prev => {
      const newSet = new Set(prev);
      if (newSet.has(nodeKey)) {
        newSet.delete(nodeKey);
      } else {
        newSet.add(nodeKey);
      }
      return newSet;
    });
  }, [setSidebarExpandedNodes]);

  // Render a tree node with children
  // isChildOfBlock indicates if this node is inside a block (def/do/for/if/together)
  // forceOpenTab forces opening a tab when clicking (used for Functions/Events sections)
  const renderTreeNode = useCallback((node: StructureNode, depth: number = 0, isChildOfBlock: boolean = false, forceOpenTab: boolean = false) => {
    const hasChildren = node.children && node.children.length > 0;
    const isSelected = devToolSelectedNodeKey === node.key;
    const isExpanded = sidebarExpandedNodes.has(node.key);
    const isBlockNode = BLOCK_TYPES.includes(node.type);

    return (
      <div key={node.key} className="comp-rp-nav-tree__node-wrapper" data-key={node.key}>
        <button
          className={`comp-rp-nav-tree__node ${isSelected ? 'active' : ''}`}
          style={{ paddingLeft: `${depth * 12 + (hasChildren ? 4 : 20)}px` }}
          onClick={() => handleNodeClick(node.key, node.type, isChildOfBlock, forceOpenTab)}
          data-key={node.key}
        >
          {hasChildren && (
            <span
              className="comp-rp-nav-tree__expand"
              onClick={(e) => toggleTreeNode(e, node.key)}
            >
              {isExpanded ? <VscChevronDown size={12} /> : <VscChevronRight size={12} />}
            </span>
          )}
          <span className="comp-rp-nav-tree__label">{node.label}</span>
          <span className="comp-rp-nav-tree__type">{node.type}</span>
          {flowState.size > 0 && (() => {
            const state = flowState.get(node.key);
            if (!state) return null;
            if (state.status === 'running') return <span className="comp-rp-nav__flow-badge nav-flow-running" title="Running">◌</span>;
            if (state.status === 'done') return <span className="comp-rp-nav__flow-badge nav-flow-done" title={state.durationMs != null ? `${state.durationMs}ms` : 'Done'}>✓</span>;
            if (state.status === 'error') return <span className="comp-rp-nav__flow-badge nav-flow-error" title={state.error || 'Error'}>✗</span>;
            if (state.status === 'skipped') return <span className="comp-rp-nav__flow-badge nav-flow-skipped" title="Skipped">—</span>;
            return null;
          })()}
        </button>
        {hasChildren && isExpanded && (
          <div className="comp-rp-nav-tree__children">
            {/* Children always use isChildOfBlock to determine tab behavior, not forceOpenTab */}
            {node.children!.map(child => renderTreeNode(child, depth + 1, isBlockNode || isChildOfBlock, false))}
          </div>
        )}
      </div>
    );
  }, [devToolSelectedNodeKey, sidebarExpandedNodes, handleNodeClick, toggleTreeNode]);

  // Render a simple list item (for non-tree sections like Do, Together, Conditionals)
  // forceOpenTab=true means clicking opens the block's tab
  const renderListItem = useCallback((node: StructureNode, forceOpenTab: boolean = true) => {
    const isSelected = devToolSelectedNodeKey === node.key;

    return (
      <button
        key={node.key}
        className={`comp-rp-nav-list__item ${isSelected ? 'active' : ''}`}
        onClick={() => handleNodeClick(node.key, node.type, false, forceOpenTab)}
      >
        <span className="comp-rp-nav-list__label">{node.label}</span>
        {flowState.size > 0 && (() => {
          const state = flowState.get(node.key);
          if (!state) return null;
          if (state.status === 'running') return <span className="comp-rp-nav__flow-badge nav-flow-running">◌</span>;
          if (state.status === 'done') return <span className="comp-rp-nav__flow-badge nav-flow-done">✓</span>;
          if (state.status === 'error') return <span className="comp-rp-nav__flow-badge nav-flow-error">✗</span>;
          if (state.status === 'skipped') return <span className="comp-rp-nav__flow-badge nav-flow-skipped">—</span>;
          return null;
        })()}
      </button>
    );
  }, [devToolSelectedNodeKey, handleNodeClick]);

  const hasContent = allNodes.length > 0 || functions.length > 0;
  const visibleSections: Array<{
    id: string;
    label: string;
    count: number;
    render: () => React.ReactNode;
  }> = [
    {
      id: 'all',
      label: 'All',
      count: filteredAll.length,
      render: () => (
        <div className="comp-rp-nav-tree">
          {filteredAll.map(node => renderTreeNode(node, 0, false))}
        </div>
      ),
    },
    {
      id: 'functions',
      label: 'Functions',
      count: filteredFunctions.length,
      render: () => (
        <div className="comp-rp-nav-tree">
          {filteredFunctions.map(node => renderTreeNode(node, 0, false, true))}
        </div>
      ),
    },
    {
      id: 'events',
      label: 'Events',
      count: filteredEvents.length,
      render: () => (
        <div className="comp-rp-nav-tree">
          {filteredEvents.map(node => renderTreeNode(node, 0, false, true))}
        </div>
      ),
    },
    {
      id: 'do',
      label: 'Do',
      count: filteredDoBlocks.length,
      render: () => (
        <div className="comp-rp-nav-list">
          {filteredDoBlocks.map(node => renderListItem(node))}
        </div>
      ),
    },
    {
      id: 'together',
      label: 'Together',
      count: filteredTogetherBlocks.length,
      render: () => (
        <div className="comp-rp-nav-list">
          {filteredTogetherBlocks.map(node => renderListItem(node))}
        </div>
      ),
    },
    {
      id: 'conditionals',
      label: 'Conditionals',
      count: filteredConditionals.length,
      render: () => (
        <div className="comp-rp-nav-list">
          {filteredConditionals.map(node => renderListItem(node))}
        </div>
      ),
    },
  ];

  return (
    <div className={`pane-rp-ast-navigator__panel ${className}`}>
      <div className="pane-rp-ast-navigator__header">
        <div className="pane-rp-ast-navigator__search">
          <VscSearch size={11} className="pane-rp-ast-navigator__search-icon" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
            className="pane-rp-ast-navigator__search-input"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          {search && (
            <button
              type="button"
              className="pane-rp-ast-navigator__search-clear"
              onClick={() => setSearch('')}
              aria-label="Clear search"
            >
              <VscClose size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="pane-rp-ast-navigator__content">
        {RUN_AVAILABLE && <div className="pane-rp-ast-navigator__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'nodes'}
            className={`pane-rp-ast-navigator__tab ${activeTab === 'nodes' ? 'active' : ''}`}
            onClick={() => setActiveTab('nodes')}
          >
            Nodes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'variables'}
            className={`pane-rp-ast-navigator__tab ${activeTab === 'variables' ? 'active' : ''}`}
            onClick={() => setActiveTab('variables')}
          >
            Variables
          </button>
        </div>}

        {activeTab === 'nodes' ? (
          !hasContent ? (
            <div className="pane-rp-ast-navigator__empty">
              No script to navigate
            </div>
          ) : (
            <>
              {visibleSections
                .filter(s => s.count > 0)
                .map(s => (
                  <Accordion
                    key={s.id}
                    label={
                      <span className="comp-rp-nav__section-label">
                        {s.label}
                        <span className="comp-rp-nav__count">{s.count}</span>
                      </span>
                    }
                    isExpanded={isSearching ? true : expandedSections.has(s.id)}
                    onToggle={() => toggleSection(s.id)}
                    content={s.render()}
                  />
                ))}
            </>
          )
        ) : (
          (() => {
            // Form-builder declared variables — shown as draggable
            // pills the user can drop onto a node input. MIME type is
            // already accepted by NodeForm + AssignmentNodeForm.
            const formEntries = formVariables.filter(
              (v) => !searchLower || v.name.toLowerCase().includes(searchLower)
            );
            // Runtime values — populated during/after a script run.
            const allEntries = Object.entries(variables).filter(([k]) =>
              !searchLower || k.toLowerCase().includes(searchLower)
            );

            // Resolve the currently-selected node + the runtime variables
            // it touches (set or referred anywhere within the selected
            // subtree). Surfaced as a "Selected" accordion above All.
            const selectedKey = devToolSelectedNodeKey;
            const selectedNode = selectedKey && selectedKey !== 'all'
              ? findNodeInAST(selectedKey, editorAst)
              : null;

            let selectedTitle: string | null = null;
            let selectedVarNames: Set<string> | null = null;
            if (selectedNode && selectedKey) {
              selectedTitle = getNodeLabel(selectedNode);
              const usages = findVariableUsages(editorAst);
              const inScope = (k: string) => k === selectedKey || k.startsWith(selectedKey + '-');
              selectedVarNames = new Set();
              usages.forEach((u, varName) => {
                const hit = u.set.some(s => inScope(s.nodeKey)) || u.referred.some(r => inScope(r.nodeKey));
                if (hit) selectedVarNames!.add(varName);
              });
            }

            const selectedEntries = selectedVarNames
              ? allEntries.filter(([k]) => selectedVarNames!.has(k))
              : [];

            if (formEntries.length === 0 && allEntries.length === 0) {
              return (
                <div className="pane-rp-ast-navigator__empty">
                  No variables yet
                </div>
              );
            }

            // Drag-out: emits the bare variable name on the same MIME
            // (`application/robinpath-variable`) NodeForm + AssignmentNodeForm
            // already accept. Stop propagation so the parent accordion
            // doesn't toggle while the user starts a drag.
            const handleFormDragStart = (
              e: React.DragEvent<HTMLDivElement>,
              name: string,
            ) => {
              e.stopPropagation();
              e.dataTransfer.setData('application/robinpath-variable', name);
              e.dataTransfer.effectAllowed = 'copy';
            };

            // Form-builder pills — shown as a flat row group above the
            // accordions so they're always discoverable + draggable.
            // Skipping accordion-wrap here keeps the drag affordance one
            // click away.
            const formGroup = formEntries.length > 0 ? (
              <div className="comp-rp-nav-list">
                <div className="comp-rp-nav-list__group-header">Form</div>
                {formEntries.map((entry) => (
                  <div
                    key={`form-${entry.name}`}
                    className="comp-rp-nav-list__item comp-rp-nav-list__item--value comp-rp-nav-list__item--draggable"
                    draggable
                    onDragStart={(e) => handleFormDragStart(e, entry.name)}
                    title={entry.label ? `${entry.label} — drag onto a node input` : 'Drag onto a node input'}
                  >
                    <span className="comp-rp-nav-list__label">${entry.name}</span>
                    <span className="comp-rp-nav-list__value">
                      {entry.value === undefined || entry.value === ''
                        ? <em style={{ opacity: 0.5 }}>{entry.label ?? entry.kind}</em>
                        : typeof entry.value === 'string'
                          ? entry.value
                          : JSON.stringify(entry.value)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null;

            const renderList = (entries: Array<[string, unknown]>) => (
              entries.length === 0 ? (
                <div className="comp-rp-nav__empty">No variables</div>
              ) : (
                <div className="comp-rp-nav-list">
                  {entries.map(([name, value]) => (
                    <VariableRow key={name} name={name} value={value} />
                  ))}
                </div>
              )
            );

            return (
              <>
                {formGroup}
                {selectedTitle && (
                  <Accordion
                    label={
                      <span className="comp-rp-nav__section-label">
                        {selectedTitle}
                        <span className="comp-rp-nav__count">{selectedEntries.length}</span>
                      </span>
                    }
                    isExpanded={isSearching ? true : expandedSections.has('variables-selected')}
                    onToggle={() => toggleSection('variables-selected')}
                    content={renderList(selectedEntries)}
                  />
                )}
                <Accordion
                  label={
                    <span className="comp-rp-nav__section-label">
                      All
                      <span className="comp-rp-nav__count">{allEntries.length}</span>
                    </span>
                  }
                  isExpanded={isSearching ? true : expandedSections.has('variables-all')}
                  onToggle={() => toggleSection('variables-all')}
                  content={renderList(allEntries)}
                />
              </>
            );
          })()
        )}
      </div>
    </div>
  );
}
