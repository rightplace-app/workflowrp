/**
 * Custom React Flow node components.
 * These wrap the existing node card rendering in React Flow's node system.
 */

import React, { useMemo, useCallback } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { useAtomValue } from 'jotai';
import { selectAtom } from '../../../../shims/jotai-utils';
import { nodeFlowStateAtom, contextMenuAtom, layoutModeAtom, tabsAtom } from '../../atoms';

function useHandlePositions() {
  const layoutMode = useAtomValue(layoutModeAtom);
  const isHorizontal = layoutMode === 'horizontal';
  return {
    target: isHorizontal ? Position.Left : Position.Top,
    source: isHorizontal ? Position.Right : Position.Bottom,
  };
}
import type { ASTNode } from '../../types';
import {
  getNodeIcon,
  getNodeTypeLabel,
  getNodeLabel,
  getNodeDetails,
  formatExpr,
  getDecoratorValue,
} from '../../utils/nodeUtils';
import { VscSymbolVariable } from 'react-icons/vsc';
import { LuExternalLink } from 'react-icons/lu';

/**
 * Node types that own a child body and can be opened in a dedicated
 * tab (`def`, `for`, `on`, `do`, named `node` blocks). The top-right
 * overhang icon and the "Edit children" context-menu item key off this
 * predicate so the two surfaces stay in sync.
 */
const PARENT_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'define',
  'forLoop',
  'forBlock',
  'onBlock',
  'do',
  'doBlock',
  'node',
]);
export function isParentBlockType(type: string): boolean {
  return PARENT_BLOCK_TYPES.has(type);
}
export const PARENT_BLOCK_ICON = LuExternalLink;

/**
 * Shared formatter for a single set/assign row. Used by both the single
 * SET node and the SET MULTIPLE bundle so they read identically.
 */
function formatSetValue(v: { type?: string; name?: string; value?: unknown; code?: string } | undefined): string {
  if (!v) return "—";
  if (v.type === "lastValue") return "$";
  if (v.type === "string") return `"${String(v.value ?? "")}"`;
  if (v.type === "number") return String(v.value ?? "");
  if (v.type === "literal") return String(v.value ?? "");
  if (v.type === "var") return `$${v.name ?? ""}`;
  if (v.type === "subexpr") return `$(${v.code ?? ""})`;
  return String(v.value ?? v.type ?? "");
}

function formatSetRow(n: ASTNode): { target: string; valueLabel: string } {
  let target = "?";
  let valueLabel = "—";

  if (n.type === "command" && (n.name === "set" || n.name === "assign")) {
    const args = (n.args || []) as Array<{ type?: string; name?: string; value?: unknown; code?: string }>;
    target = args[0]?.name ? `$${args[0].name}` : "?";
    valueLabel = formatSetValue(args[1]);
  } else if (n.type === "assignment" || n.type === "shorthand") {
    const a = n as any;
    target = a.targetName ? `$${a.targetName}` : (a.variable ? `$${a.variable}` : "?");
    if (a.isLastValue) {
      valueLabel = "$";
    } else if (a.literalValue !== undefined) {
      const lv = a.literalValue;
      valueLabel = typeof lv === "string" ? `"${lv}"` : String(lv);
    } else if (a.value) {
      valueLabel = formatSetValue(a.value);
    } else if (a.command) {
      const cmd = a.command;
      if (cmd.type === "command" && cmd.name === "_subexpr" && cmd.args?.[0]?.code) {
        valueLabel = `$(${cmd.args[0].code})`;
      } else if (cmd.type === "command" && cmd.name === "_var" && cmd.args?.[0]?.name) {
        valueLabel = `$${cmd.args[0].name}`;
      } else {
        valueLabel = `$(${cmd.name ?? "?"})`;
      }
    }
  }

  if (valueLabel.length > 32) valueLabel = valueLabel.slice(0, 31) + "…";
  return { target, valueLabel };
}
import { useRobinPathOpsSafe } from '../../contexts/RobinPathOpsContext';

/** Stringify a single command argument for display. Mirrors the
 *  primitive-handling that used to live inline in the args render but
 *  factored out so both the inline table and the expand modal share
 *  one source of truth. */
function formatArgValue(arg: any): string {
  if (arg == null) return "";
  if (typeof arg !== "object") return String(arg);
  if (arg.type === "string") return `"${arg.value}"`;
  if (arg.type === "number") return String(arg.value);
  if (arg.type === "var") return `$${arg.name}`;
  if (Array.isArray(arg.value)) return JSON.stringify(arg.value);
  if (arg.type === "literal" && arg.value !== undefined) {
    if (typeof arg.value === "object") return JSON.stringify(arg.value);
    return String(arg.value);
  }
  return String(arg.value ?? arg.type ?? "");
}

/** Pull a label for an arg. Three layers, in priority order:
 *   1. Method metadata: positional index → declared parameter name
 *      (e.g. fetch's first arg is `URL`). This is what the form uses.
 *   2. Arg-local label fields baked in by the parser (`key`, `label`,
 *      or `name` for non-var args).
 *   3. Bare index — column header already implies it's an argument.
 */
// Generic placeholder names (variadic catch-alls etc.) that carry no
// information — rendering "args / arguments / values" against every
// row is just noise, fall through to the bracketed index instead.
const GENERIC_PARAM_NAMES = new Set(["args", "arguments", "values", "params"]);

function argLabel(arg: any, i: number, paramNames?: string[]): string {
  const fromMeta = paramNames?.[i];
  if (
    typeof fromMeta === "string" &&
    fromMeta &&
    !GENERIC_PARAM_NAMES.has(fromMeta.toLowerCase())
  ) {
    return fromMeta;
  }
  if (arg && typeof arg === "object") {
    const localName =
      (typeof arg.key === "string" && arg.key) ||
      (typeof arg.label === "string" && arg.label) ||
      (arg.type !== "var" && typeof arg.name === "string" && arg.name) ||
      "";
    if (localName && !GENERIC_PARAM_NAMES.has(localName.toLowerCase())) {
      return localName;
    }
  }
  return `[${i}]`;
}

/**
 * One-line summary of a runtime value for the node card output preview.
 * Longer / structured values get a size-stamped placeholder like `{3 keys}`
 * so the card stays compact; the full value is still available if the user
 * expands the preview.
 */
/**
 * Aggregate flow state across the bundled children of a synthetic
 * cluster node (e.g. SET MULTIPLE). Mirrors how a single setter would
 * read: running wins (any child mid-execution), then error, then the
 * last child's terminal state ("take on the status of its last setter")
 * — so the badge tracks the bundle's overall progress.
 */
function useBundleFlowState(childKeys: string[]) {
  const keysSig = childKeys.join('|');
  const selector = useMemo(
    () => selectAtom(nodeFlowStateAtom, (map) => {
      if (!childKeys.length || map.size === 0) return undefined;
      let anyRunning = false;
      let anyError: any = null;
      let last: any = undefined;
      for (const key of childKeys) {
        const s = map.get(key);
        if (!s) continue;
        if (s.status === 'running') anyRunning = true;
        else if (s.status === 'error') anyError = s;
        last = s;
      }
      if (anyRunning) return { status: 'running' as const };
      if (anyError) return anyError;
      return last;
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keysSig]
  );
  return useAtomValue(selector);
}

/**
 * Resolve flow state with inheritance (same logic as NodeRenderer)
 */
function useResolvedFlowState(nodeKey: string) {
  const selector = useMemo(
    () => selectAtom(nodeFlowStateAtom, (map) => {
      if (map.size === 0) return undefined;
      const direct = map.get(nodeKey);
      if (direct) return direct;
      // Inherit ONLY terminal states from ancestors (`done`/`error`/`skipped`).
      // Inheriting `running` from a parent makes every unstarted
      // child of a still-executing block flash a spinner — which is
      // exactly wrong: while a do/together parent is mid-run, only
      // the currently executing child should show running. Children
      // that already finished or haven't started yet must NOT inherit
      // the parent's running flag.
      const parts = nodeKey.split('-');
      for (let i = parts.length - 1; i >= 1; i--) {
        const parentKey = parts.slice(0, i).join('-');
        const parentState = map.get(parentKey);
        if (parentState && parentState.status !== 'running') return parentState;
      }
      // Sibling inheritance for sequential nodes (only fire on done).
      if (parts.length === 2) {
        const prefix = parts[0];
        const idx = parseInt(parts[1], 10);
        if (!isNaN(idx)) {
          for (const [key, state] of map) {
            if (!key.startsWith(`${prefix}-`)) continue;
            const sp = key.split('-');
            if (sp.length >= 2) {
              const si = parseInt(sp[1], 10);
              if (!isNaN(si) && si > idx && state.status === 'done') {
                return { status: 'done' as const };
              }
            }
          }
        }
      }
      return undefined;
    }),
    [nodeKey]
  );
  return useAtomValue(selector);
}

/**
 * Standard AST node (command, assignment, do, forLoop, etc.)
 */
export function ASTNodeComponent({ data }: NodeProps) {
  const { node, nodeKey, onRunNode, onDeleteNode, onAddNode, onOpenInTab, isLastTopLevel } = data as {
    node: ASTNode; nodeKey: string;
    onRunNode?: (nodeKey: string) => void;
    onDeleteNode?: (node: ASTNode) => void;
    onAddNode?: (context?: { fromKey?: string; toKey?: string }) => void;
    onOpenInTab?: (node: ASTNode, nodeKey: string) => void;
    isLastTopLevel?: boolean;
  };
  const flowState = useResolvedFlowState(nodeKey);
  const ctxMenu = useAtomValue(contextMenuAtom);
  const isContextTarget = ctxMenu.isOpen && (ctxMenu.nodeKey === nodeKey || ctxMenu.nodeKeys.includes(nodeKey));
  const hp = useHandlePositions();

  // Lift parameter names off the function metadata so the arg table
  // can label positional args the same way the node editor form does
  // (e.g. fetch's `0` becomes `URL`).
  const ops = useRobinPathOpsSafe();
  const paramNames = useMemo<string[] | undefined>(() => {
    if (node.type !== "command") return undefined;
    const lookup = ops?.moduleLookup;
    if (!lookup) return undefined;
    const fnName = (node as any).name as string | undefined;
    if (!fnName) return undefined;
    const moduleName =
      (typeof (node as any).module === "string" && (node as any).module) ||
      ((node as any).module as { name?: string } | undefined)?.name ||
      (fnName.includes(".") ? fnName.split(".")[0] : undefined);
    const qualified = moduleName && !fnName.includes(".") ? `${moduleName}.${fnName}` : fnName;
    const meta =
      (lookup.getFunctionMetadata(qualified) as any) ??
      (qualified !== fnName ? (lookup.getFunctionMetadata(fnName) as any) : null);
    const params = meta?.parameters;
    if (!Array.isArray(params)) return undefined;
    return params.map((p: any) => (typeof p === "string" ? p : p?.name ?? ""));
  }, [node, ops]);

  const handleRun = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onRunNode?.(nodeKey);
  }, [onRunNode, nodeKey]);

  const isParentBlock = isParentBlockType(node.type);
  const tabs = useAtomValue(tabsAtom);
  const hasOpenTab = isParentBlock && tabs.some((t: any) => t.nodeKey === nodeKey);
  const handleOpenInTab = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onOpenInTab?.(node, nodeKey);
  }, [onOpenInTab, node, nodeKey]);

  const handleDelete = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onDeleteNode?.(node);
  }, [onDeleteNode, node]);

  const borderClass = flowState?.status === 'done' ? 'rf-node-done'
    : flowState?.status === 'running' ? 'rf-node-running'
    : flowState?.status === 'error' ? 'rf-node-error'
    : '';

  const typeClass = `rf-type-${node.type}`;
  const isTabAnchor = (node as any)?._isTabAnchor === true;
  const anchorClass = isTabAnchor ? ' rf-ast-node--anchor' : '';
  // `@when false` flips the node to a "disabled" presentation: dimmed
  // + monotonic + a circle-slash badge anchored outside the top-right
  // corner so the user spots it without reading decorators.
  const isDisabled = Array.isArray((node as any)?.decorators) &&
    (node as any).decorators.some(
      (d: any) => d?.name === "when" && d?.args?.[0]?.value === false
    );
  const disabledClass = isDisabled ? " rf-ast-node--disabled" : "";

  return (
    <div className={`rf-ast-node ${typeClass} ${borderClass}${isContextTarget ? ' rf-node-context-active' : ''}${anchorClass}${disabledClass}`}>
      {/* Parent-block "open in tab" handle. Sits in the top-right
          overhang so it reads as something pinned ON the node, not
          inside it. Same icon as the "Edit children" context-menu
          item. Hidden on tab-anchors — opening their own tab is a
          no-op. */}
      {isParentBlock && !isTabAnchor && onOpenInTab && (
        <button
          type="button"
          className={`rf-node-open-tab-btn nodrag${hasOpenTab ? ' rf-node-open-tab-btn--has-tab' : ''}`}
          onClick={handleOpenInTab}
          onMouseDown={(e) => e.stopPropagation()}
          title={hasOpenTab ? "Tab open" : "Edit children"}
          aria-label="Edit children"
        >
          <PARENT_BLOCK_ICON />
        </button>
      )}
      {isDisabled && (
        <span
          className="rf-node-disabled-badge"
          title="Disabled (@when false)"
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <circle cx="8" cy="8" r="6" />
            <line x1="3.5" y1="12.5" x2="12.5" y2="3.5" />
          </svg>
          <span>Disabled</span>
        </span>
      )}
      {!isTabAnchor && (
        <Handle type="target" position={hp.target} className="rf-handle" />
      )}

      {/* Title bar */}
      <div className={`rf-node-title node-type-${node.type}`}>
        <div className="rf-node-title-left">
          <span className="rf-node-icon">{getNodeIcon(node.type, node)}</span>
          <span className="rf-node-label">{getNodeLabel(node)}</span>
        </div>
        {/* Badge shown by default, actions shown on hover */}
        <span className="rf-node-type-badge">{getNodeTypeLabel(node.type)}</span>
        <div className="rf-node-quick-actions nodrag">
          {onRunNode && <button
            className="rf-quick-action nodrag"
            title="Run this node"
            onClick={handleRun}
            onMouseDown={(e) => e.stopPropagation()}
            type="button"
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2l10 6-10 6V2z"/></svg>
          </button>}
          <button
            className="rf-quick-action rf-quick-action-danger nodrag"
            title="Delete"
            onClick={handleDelete}
            onMouseDown={(e) => e.stopPropagation()}
            type="button"
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 4l8 8M12 4l-8 8"/></svg>
          </button>
        </div>
      </div>

      {/* Execution status pill — pinned in the top-left overhang,
          fully outside the card so it reads as a tag attached to the
          node. Glyph (spinner / ✓ / ✕) plus the elapsed time when
          available. The "Done" / "Failed" / log-count detail moved to
          the title attribute so the pill stays compact. */}
      {flowState && flowState.status !== 'idle' && (
        <span
          className={`rf-node-exec-status rf-node-exec-status--${flowState.status}`}
          title={
            flowState.status === 'running'
              ? 'Executing'
              : flowState.status === 'done'
                ? `Done${flowState.durationMs != null ? ` (${flowState.durationMs < 1000 ? `${flowState.durationMs}ms` : `${(flowState.durationMs / 1000).toFixed(1)}s`})` : ''}`
                : flowState.status === 'error'
                  ? `Failed${flowState.error ? ` — ${flowState.error}` : ''}`
                  : ''
          }
          aria-label={`Status: ${flowState.status}`}
        >
          <span className="rf-node-exec-status__glyph" aria-hidden>
            {flowState.status === 'running' && <span className="rf-spinner" />}
            {flowState.status === 'done' && '✓'}
            {flowState.status === 'error' && '✕'}
          </span>
          {flowState.durationMs != null && flowState.status !== 'running' && (
            <span className="rf-node-exec-status__time">
              {flowState.durationMs < 1000
                ? `${flowState.durationMs}ms`
                : `${(flowState.durationMs / 1000).toFixed(1)}s`}
            </span>
          )}
          {flowState.status === 'running' && flowState.progressTotal != null && (
            <span className="rf-node-exec-status__time">
              {flowState.progressCurrent ?? 0}/{flowState.progressTotal}
            </span>
          )}
        </span>
      )}

      {/* Content */}
      <div className="rf-node-content">
        {/* For-loop: description decorator on top, then a key/value
            table mirroring the command arg-table. Children are hidden
            in the main canvas — double-click opens them in a tab. */}
        {(node.type === 'forLoop' || node.type === 'forBlock') && (() => {
          const n: any = node;
          const desc = getDecoratorValue(node, "desc") || getDecoratorValue(node, "description");
          const truncated = desc && desc.length > 300 ? desc.slice(0, 299) + "…" : desc;
          const rows: Array<[string, string]> = [];
          const v = n.variable ?? n.varName;
          if (v) rows.push(['variable', `$${v}`]);
          if (n.isRange) {
            if (n.from != null) rows.push(['from', formatExpr(n.from)]);
            if (n.to != null) rows.push(['to', formatExpr(n.to)]);
            if (n.step != null) rows.push(['step', formatExpr(n.step)]);
          } else {
            const it = n.iterable ?? n.iterableExpr;
            if (it) rows.push(['in', formatExpr(it)]);
          }
          if (n.keyVariable) rows.push(['key', `$${n.keyVariable}`]);
          return (
            <>
              {truncated && (
                <div className="rf-node-desc">{truncated}</div>
              )}
              {rows.length > 0 && (
                <div className="rf-node-args">
                  <table className="rf-arg-table">
                    <tbody>
                      {rows.map(([k, val], i) => (
                        <tr key={i}>
                          <td className="rf-arg-key">{k}</td>
                          <td className="rf-arg-val">{val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          );
        })()}
        {node.type === 'command' && node.args && node.args.length > 0 && (() => {
          const visibleArgs = (node.args as any[]).filter((a: any) => a != null);
          return (
            <div className="rf-node-args">
              <table className="rf-arg-table">
                <tbody>
                  {visibleArgs.map((arg, i) => {
                    const k = argLabel(arg, i, paramNames);
                    const v = formatArgValue(arg);
                    return (
                      <tr key={i}>
                        <td className="rf-arg-key" title={k}>{k}</td>
                        <td className="rf-arg-val">{v}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })()}
        {/* Single SET — render as a one-row mirror of SET MULTIPLE so
            both nodes read identically. */}
        {node.type === 'assignment' && (() => {
          const { target, valueLabel } = formatSetRow(node);
          return (
            <div className="rf-set-multiple-rows">
              <div className="rf-set-multiple-row">
                <span className="rf-set-multiple-row-target">{target}</span>
                <span className="rf-set-multiple-row-arrow">{(node as any).hasAs ? 'as' : '='}</span>
                <span className="rf-set-multiple-row-value">{valueLabel}</span>
              </div>
            </div>
          );
        })()}
        {/* Show details only for non-command, non-assignment, non-forLoop
            nodes (forLoop renders its own desc + table above). */}
        {node.type !== 'command' &&
         node.type !== 'assignment' &&
         node.type !== 'forLoop' &&
         node.type !== 'forBlock' &&
         getNodeDetails(node) && (
          <div className="rf-node-details">{getNodeDetails(node)}</div>
        )}
      </div>

      {/* Output preview */}
      {flowState?.status === 'done' && flowState.logs && flowState.logs.length > 0 && (
        <div className="rf-node-output">
          {flowState.logs.slice(0, 3).map((line: string, i: number) => (
            <div key={i} className="rf-output-line">{line.length > 60 ? line.slice(0, 57) + '...' : line}</div>
          ))}
          {flowState.logs.length > 3 && (
            <div className="rf-output-more">+{flowState.logs.length - 3} more</div>
          )}
        </div>
      )}

      <Handle type="source" position={hp.source} className="rf-handle" />

      {/* Add node button — only on the last top-level node */}
      {isLastTopLevel && onAddNode && (
        <button className={`rf-add-node-inline${hp.source === Position.Right ? ' rf-add-node-inline-horizontal' : ''}`} onClick={(e) => { e.stopPropagation(); onAddNode({ fromKey: nodeKey }); }} title="Add node">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14" /><path d="M12 5v14" />
          </svg>
        </button>
      )}
    </div>
  );
}

/**
 * If-block cluster node
 */
export function IfBlockNodeComponent({ data }: NodeProps) {
  const { node, nodeKey, label } = data as { node: ASTNode; nodeKey: string; label: string };
  const flowState = useResolvedFlowState(nodeKey);
  const hp = useHandlePositions();

  return (
    <div
      className={`rf-branch-label rf-branch-if ${flowState?.status === 'done' ? 'rf-node-done' : ''}`}
    >
      <Handle type="target" position={hp.target} className="rf-handle" />
      <span className="rf-branch-label-icon">
        {getNodeIcon(node.type, node)}
      </span>
      <span>{label}</span>
      <Handle type="source" position={hp.source} className="rf-handle" />
    </div>
  );
}

/**
 * Together cluster node
 */
export function TogetherNodeComponent({ data }: NodeProps) {
  const { nodeKey, blockCount } = data as { nodeKey: string; blockCount: number };
  const flowState = useResolvedFlowState(nodeKey);
  const hp = useHandlePositions();

  return (
    <div className={`rf-cluster-node rf-together-cluster ${flowState?.status === 'done' ? 'rf-node-done' : ''}`}>
      <Handle type="target" position={hp.target} className="rf-handle" />
      {flowState?.status === 'done' && (
        <div className="rf-cluster-status rf-cluster-status-done">
          {blockCount} parallel tasks completed
        </div>
      )}
      <Handle type="source" position={hp.source} className="rf-handle" />
    </div>
  );
}

/**
 * Branch label node (if/elseif/else)
 */
export function BranchLabelNodeComponent({ data }: NodeProps) {
  const { label, branchKey, isEmpty, onAddNode } = data as {
    label: string;
    branchKey: string;
    isEmpty?: boolean;
    onAddNode?: (context?: { fromKey?: string; toKey?: string }) => void;
  };
  const hp = useHandlePositions();

  const isThen = branchKey.includes('-then');
  const isElseif = branchKey.includes('-elseif');
  const isElse = branchKey.includes('-else') && !isElseif;

  const colorClass = isThen ? 'rf-branch-then' : isElse ? 'rf-branch-else' : 'rf-branch-elseif';

  const labelId = `${branchKey}-label`;

  // Outer host reserves the column's width (matches the astNode
  // min-width) so empty branches don't get squashed against their
  // siblings — elk reads the host's bounding box as the node size.
  return (
    <div className="rf-branch-label-host">
      <Handle type="target" position={hp.target} className="rf-handle" />
      <div className={`rf-branch-label ${colorClass}`}>
        <span>{label}</span>
      </div>
      <Handle type="source" position={hp.source} className="rf-handle" />
      {isEmpty && onAddNode && (
        <button
          className={`rf-add-node-inline${hp.source === Position.Right ? ' rf-add-node-inline-horizontal' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            // Build the `parentId-label-X` fromKey shape that
            // NodeEditor.handleAddNode parses for branch insertion:
            //   `cluster-label-if`     → push to thenBranch
            //   `cluster-label-elseif-N` → push to elseifBranches[N].body
            //   `cluster-label-else`   → push to elseBranch
            let labelToken = '';
            const elseifMatch = branchKey.match(/-elseif-(\d+)$/);
            if (branchKey.endsWith('-then')) labelToken = 'if';
            else if (elseifMatch) labelToken = `elseif-${elseifMatch[1]}`;
            else if (branchKey.endsWith('-else')) labelToken = 'else';
            const parentId = branchKey
              .replace(/-then$/, '')
              .replace(/-else$/, '')
              .replace(/-elseif-\d+$/, '');
            onAddNode({ fromKey: `${parentId}-label-${labelToken}` });
          }}
          title="Add node to this branch"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14" /><path d="M12 5v14" />
          </svg>
        </button>
      )}
    </div>
  );
}

/**
 * DO label node (together block)
 */
export function DoLabelNodeComponent({ data }: NodeProps) {
  const { label } = data as { label: string; doKey: string };
  const hp = useHandlePositions();

  return (
    <div className="rf-do-label">
      <Handle type="target" position={hp.target} className="rf-handle" />
      <span>{label}</span>
      <Handle type="source" position={hp.source} className="rf-handle" />
    </div>
  );
}

/**
 * Set Multiple — bundles consecutive `set`/`assign` commands into a
 * single visual node. Shows a header with the count and a stack of
 * compact rows (one per assignment). Comments between bundled sets
 * are tolerated by the bundler and don't appear here.
 */
export function SetMultipleNodeComponent({ data }: NodeProps) {
  const { nodes: bundledNodes, nodeKeys: bundledKeys, nodeKey, onAddNode, isLastTopLevel } = data as {
    nodes: ASTNode[];
    nodeKeys: string[];
    nodeKey: string;
    count: number;
    onAddNode?: (context?: { fromKey?: string; toKey?: string }) => void;
    isLastTopLevel?: boolean;
  };
  const hp = useHandlePositions();
  // Mirror the last bundled setter's add-button behavior: anchor the
  // insertion at the last child key so the new node lands after the
  // bundle, matching what a standalone trailing setter would do.
  const fromKey = bundledKeys?.[bundledKeys.length - 1] ?? nodeKey;
  const flowState = useBundleFlowState(bundledKeys ?? []);
  const borderClass = flowState?.status === 'done' ? 'rf-node-done'
    : flowState?.status === 'running' ? 'rf-node-running'
    : flowState?.status === 'error' ? 'rf-node-error'
    : '';

  return (
    <div className={`rf-ast-node rf-type-assignment rf-set-multiple-node ${borderClass}`}>
      <Handle type="target" position={hp.target} className="rf-handle" />

      {flowState && flowState.status !== 'idle' && (
        <span
          className={`rf-node-exec-status rf-node-exec-status--${flowState.status}`}
          title={
            flowState.status === 'running'
              ? 'Executing'
              : flowState.status === 'done'
                ? `Done${flowState.durationMs != null ? ` (${flowState.durationMs < 1000 ? `${flowState.durationMs}ms` : `${(flowState.durationMs / 1000).toFixed(1)}s`})` : ''}`
                : flowState.status === 'error'
                  ? `Failed${flowState.error ? ` — ${flowState.error}` : ''}`
                  : ''
          }
          aria-label={`Status: ${flowState.status}`}
        >
          <span className="rf-node-exec-status__glyph" aria-hidden>
            {flowState.status === 'running' && <span className="rf-spinner" />}
            {flowState.status === 'done' && '✓'}
            {flowState.status === 'error' && '✕'}
          </span>
          {flowState.durationMs != null && flowState.status !== 'running' && (
            <span className="rf-node-exec-status__time">
              {flowState.durationMs < 1000
                ? `${flowState.durationMs}ms`
                : `${(flowState.durationMs / 1000).toFixed(1)}s`}
            </span>
          )}
        </span>
      )}
      <div className="rf-node-title rf-set-multiple-title">
        <div className="rf-node-title-left">
          <span className="rf-node-icon"><VscSymbolVariable /></span>
          <span className="rf-node-label">Set Multiple</span>
        </div>
        <span className="rf-node-type-badge">SET MULTIPLE</span>
      </div>
      <div className="rf-set-multiple-rows">
        {bundledNodes.map((n, i) => {
          const { target, valueLabel } = formatSetRow(n);
          return (
            <div key={i} className="rf-set-multiple-row">
              <span className="rf-set-multiple-row-target">{target}</span>
              <span className="rf-set-multiple-row-arrow">=</span>
              <span className="rf-set-multiple-row-value">{valueLabel}</span>
            </div>
          );
        })}
      </div>
      <Handle type="source" position={hp.source} className="rf-handle" />

      {isLastTopLevel && onAddNode && (
        <button
          className={`rf-add-node-inline${hp.source === Position.Right ? ' rf-add-node-inline-horizontal' : ''}`}
          onClick={(e) => { e.stopPropagation(); onAddNode({ fromKey }); }}
          title="Add node"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14" /><path d="M12 5v14" />
          </svg>
        </button>
      )}
    </div>
  );
}

/**
 * Add Node button — rendered after the last node in the flow.
 */
export function AddNodeButtonComponent({ data }: NodeProps) {
  const { onAddNode } = data as { onAddNode?: () => void };
  const hp = useHandlePositions();

  return (
    <div className="rf-add-node-btn" onClick={onAddNode}>
      <Handle type="target" position={hp.target} className="rf-handle" />
      <div className="rf-add-node-content">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14" /><path d="M12 5v14" />
        </svg>
        <span>Add node</span>
      </div>
    </div>
  );
}

/**
 * Phantom node — invisible spacer pushed under empty ifBlock branches
 * so elk reserves a full astNode-sized column for the branch. Renders
 * as a transparent box; the edge connecting it to the branch label is
 * filtered out at render time.
 */
function BranchPhantomNodeComponent() {
  const hp = useHandlePositions();
  return (
    <div className="rf-branch-phantom">
      <Handle type="target" position={hp.target} className="rf-handle" />
      <Handle type="source" position={hp.source} className="rf-handle" />
    </div>
  );
}

/**
 * Background container for an if-cluster. Rendered behind the rest of
 * the if/branch/endif nodes so the whole block reads as one grouped
 * region. Position + size are computed post-layout from the cluster
 * members' bounding box (see `useLayoutNodes`). No handles — never
 * connected by edges.
 */
export function IfClusterBgComponent({ data }: NodeProps) {
  // The cluster background is intentionally non-interactive — it sits
  // behind the real cluster nodes only to provide the bordered region.
  // No content, no handles.
  void data;
  return <div className="rf-if-cluster-bg" />;
}

/**
 * `endif` closing-marker node. Every if/elseif/else branch tail flows
 * into this chip; it then feeds the next sibling. Makes the block
 * boundary explicit instead of letting the merge happen "in thin air"
 * on the next statement.
 *
 * When endif is the last top-level leaf (no statement follows the
 * if-block) we render the same inline `+` button the regular astNode
 * uses on the last leaf — `fromKey` is the parent ifBlock's nodeKey
 * so the AddMode handler appends at the parent scope, not inside any
 * branch.
 */
export function IfEndNodeComponent({ data }: NodeProps) {
  const { nodeKey, parentKey, onAddNode, isLastTopLevel } = data as {
    nodeKey: string;
    parentKey: string;
    onAddNode?: (context?: { fromKey?: string; toKey?: string }) => void;
    isLastTopLevel?: boolean;
  };
  const flowState = useResolvedFlowState(nodeKey);
  const hp = useHandlePositions();

  return (
    <div
      className={`rf-branch-label rf-branch-endif ${flowState?.status === 'done' ? 'rf-node-done' : ''}`}
    >
      <Handle type="target" position={hp.target} className="rf-handle" />
      <span>endif</span>
      <Handle type="source" position={hp.source} className="rf-handle" />
      {isLastTopLevel && onAddNode && (
        <button
          className={`rf-add-node-inline${hp.source === Position.Right ? ' rf-add-node-inline-horizontal' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onAddNode({ fromKey: parentKey });
          }}
          title="Add node after if-block"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14" /><path d="M12 5v14" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** Node types registry for React Flow */
export const nodeTypes = {
  astNode: ASTNodeComponent,
  ifBlockNode: IfBlockNodeComponent,
  togetherNode: TogetherNodeComponent,
  branchLabelNode: BranchLabelNodeComponent,
  doLabelNode: DoLabelNodeComponent,
  setMultipleNode: SetMultipleNodeComponent,
  branchPhantomNode: BranchPhantomNodeComponent,
  ifEndNode: IfEndNodeComponent,
  ifClusterBg: IfClusterBgComponent,
};
