/**
 * Command Palette — Cmd+K / Ctrl+K
 * Enterprise-grade search and command system like VS Code, Notion, Linear.
 *
 * Features:
 * - Search nodes by name/type/content
 * - Run actions (run, format, undo, redo)
 * - Navigate to nodes
 * - Fuzzy matching
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useAtomValue } from 'jotai';
import { astAtom, nodeFlowStateAtom } from '../../atoms';
import type { ASTNode } from '../../types';
import { getNodeLabel, getNodeTypeLabel, getNodeIcon } from '../../utils/nodeUtils';
import './CommandPalette.css';

interface CommandItem {
  id: string;
  type: 'node' | 'action' | 'navigation';
  icon?: React.ReactNode;
  label: string;
  description?: string;
  shortcut?: string;
  nodeKey?: string;
  node?: ASTNode;
  action?: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigateToNode?: (nodeKey: string) => void;
  onRun?: () => void;
  onStop?: () => void;
  onFormat?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  isRunning?: boolean;
}

/**
 * Flatten AST into searchable items
 */
function flattenAST(nodes: ASTNode[], prefix: string = 'root'): CommandItem[] {
  const items: CommandItem[] = [];

  nodes.forEach((node, index) => {
    if (!node || !node.type) return;
    if (node.type === 'comment') return; // skip comments

    const nodeKey = `${prefix}-${index}`;
    const label = getNodeLabel(node);
    const typeLabel = getNodeTypeLabel(node.type);

    items.push({
      id: nodeKey,
      type: 'node',
      icon: getNodeIcon(node.type, node),
      label,
      description: typeLabel,
      nodeKey,
      node,
    });

    // Recurse into children
    if (node.type === 'ifBlock') {
      if (node.thenBranch) items.push(...flattenAST(node.thenBranch, `${nodeKey}-then`));
      if (node.elseifBranches) {
        node.elseifBranches.forEach((b: any, i: number) => {
          items.push(...flattenAST(b.body, `${nodeKey}-elseif-${i}`));
        });
      }
      if (node.elseBranch) items.push(...flattenAST(node.elseBranch, `${nodeKey}-else`));
    } else if (node.type === 'together' && node.blocks) {
      node.blocks.forEach((b: any, i: number) => {
        if (b.body) items.push(...flattenAST(b.body, `${nodeKey}-do-${i}`));
      });
    } else if (node.body) {
      items.push(...flattenAST(node.body, nodeKey));
    }
  });

  return items;
}

/**
 * Simple fuzzy match — checks if all query chars appear in order in target
 */
function fuzzyMatch(query: string, target: string): { match: boolean; score: number } {
  const q = query.toLowerCase();
  const t = target.toLowerCase();

  if (q.length === 0) return { match: true, score: 0 };
  if (t.includes(q)) return { match: true, score: 100 - t.indexOf(q) }; // exact substring

  let qi = 0;
  let score = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      score += (ti === 0 || t[ti - 1] === ' ' || t[ti - 1] === '.') ? 10 : 1; // word start bonus
    }
  }

  return { match: qi === q.length, score };
}

export function CommandPalette({
  open,
  onClose,
  onNavigateToNode,
  onRun,
  onStop,
  onFormat,
  onUndo,
  onRedo,
  isRunning,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const ast = useAtomValue(astAtom);
  const flowState = useAtomValue(nodeFlowStateAtom);

  // Reset on open
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  // Build actions
  const actions = useMemo((): CommandItem[] => {
    const items: CommandItem[] = [];

    if (onRun && !isRunning) {
      items.push({ id: 'action-run', type: 'action', label: 'Run Script', description: 'Execute the current automation', shortcut: '⌘R', action: onRun });
    }
    if (onStop && isRunning) {
      items.push({ id: 'action-stop', type: 'action', label: 'Stop Execution', description: 'Stop the running script', action: onStop });
    }
    if (onFormat) {
      items.push({ id: 'action-format', type: 'action', label: 'Format Script', description: 'Auto-format the code', shortcut: '⌘⇧F', action: onFormat });
    }
    if (onUndo) {
      items.push({ id: 'action-undo', type: 'action', label: 'Undo', description: 'Undo last change', shortcut: '⌘Z', action: onUndo });
    }
    if (onRedo) {
      items.push({ id: 'action-redo', type: 'action', label: 'Redo', description: 'Redo last undone change', shortcut: '⌘⇧Z', action: onRedo });
    }

    return items;
  }, [onRun, onStop, onFormat, onUndo, onRedo, isRunning]);

  // Build node items
  const nodeItems = useMemo(() => {
    if (!ast || ast.length === 0) return [];
    return flattenAST(ast);
  }, [ast]);

  // Filter and sort
  const filteredItems = useMemo(() => {
    const allItems = [...actions, ...nodeItems];

    if (!query.trim()) {
      // Show actions first, then first 10 nodes
      return [...actions, ...nodeItems.slice(0, 10)];
    }

    return allItems
      .map(item => {
        const labelMatch = fuzzyMatch(query, item.label);
        const descMatch = item.description ? fuzzyMatch(query, item.description) : { match: false, score: 0 };
        const bestScore = Math.max(labelMatch.score, descMatch.score);
        const isMatch = labelMatch.match || descMatch.match;
        return { item, isMatch, score: bestScore + (item.type === 'action' ? 50 : 0) };
      })
      .filter(r => r.isMatch)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map(r => r.item);
  }, [query, actions, nodeItems]);

  // Keyboard navigation
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, filteredItems.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const selected = filteredItems[selectedIndex];
      if (selected) {
        if (selected.action) {
          selected.action();
        } else if (selected.nodeKey && onNavigateToNode) {
          onNavigateToNode(selected.nodeKey);
        }
        onClose();
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  }, [filteredItems, selectedIndex, onClose, onNavigateToNode]);

  // Scroll selected into view
  useEffect(() => {
    const el = listRef.current?.children[selectedIndex] as HTMLElement;
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  // Reset selection when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  return (
    <div className="rp-command-overlay" onClick={onClose}>
      <div className="rp-command-palette" onClick={e => e.stopPropagation()}>
        {/* Search input */}
        <div className="rp-command-input-wrapper">
          <svg className="rp-command-search-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M11 11L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            className="rp-command-input"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search nodes, run actions..."
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <kbd className="rp-command-kbd">ESC</kbd>
        </div>

        {/* Results */}
        <div className="rp-command-list" ref={listRef}>
          {filteredItems.length === 0 && (
            <div className="rp-command-empty">No results found</div>
          )}

          {filteredItems.map((item, index) => {
            const isActive = index === selectedIndex;
            const flowNodeState = item.nodeKey ? flowState.get(item.nodeKey) : undefined;

            return (
              <div
                key={item.id}
                className={`rp-command-item ${isActive ? 'rp-command-item-active' : ''} rp-command-item-${item.type}`}
                onMouseEnter={() => setSelectedIndex(index)}
                onClick={() => {
                  if (item.action) item.action();
                  else if (item.nodeKey && onNavigateToNode) onNavigateToNode(item.nodeKey);
                  onClose();
                }}
              >
                <div className="rp-command-item-left">
                  {item.icon && <span className="rp-command-item-icon">{item.icon}</span>}
                  <div className="rp-command-item-text">
                    <span className="rp-command-item-label">{item.label}</span>
                    {item.description && (
                      <span className="rp-command-item-desc">{item.description}</span>
                    )}
                  </div>
                </div>
                <div className="rp-command-item-right">
                  {flowNodeState?.status === 'done' && (
                    <span className="rp-command-item-badge rp-command-badge-done">done</span>
                  )}
                  {flowNodeState?.status === 'error' && (
                    <span className="rp-command-item-badge rp-command-badge-error">error</span>
                  )}
                  {item.shortcut && <kbd className="rp-command-item-shortcut">{item.shortcut}</kbd>}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="rp-command-footer">
          <span><kbd>↑↓</kbd> navigate</span>
          <span><kbd>↵</kbd> select</span>
          <span><kbd>esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
