import React from 'react';
import { useAtomValue } from 'jotai';
import { LuBrainCircuit } from 'react-icons/lu';
import type { ASTNode } from '../types';
import { selectedNodeKeyAtom, selectedNodeKeysAtom, onNodeClickAtom, onNodeDoubleClickAtom } from '../atoms';

interface ThinkBlockNodeProps {
  node: ASTNode;
  nodeKey: string;
  connectedTo?: string[];
  renderNode: (node: ASTNode, index: number, depth: number, parentKey: string, parentCollection?: ASTNode[]) => React.ReactNode;
  depth?: number;
}

export const ThinkBlockNode: React.FC<ThinkBlockNodeProps> = ({ node, nodeKey, connectedTo = [], renderNode, depth = 0 }) => {
  const selectedNodeKey = useAtomValue(selectedNodeKeyAtom);
  const selectedNodeKeys = useAtomValue(selectedNodeKeysAtom);
  const onNodeClick = useAtomValue(onNodeClickAtom);
  const onNodeDoubleClick = useAtomValue(onNodeDoubleClickAtom);
  const isSelected = selectedNodeKey === nodeKey;
  const isMultiSelected = selectedNodeKeys.includes(nodeKey);

  // Build header label
  const headerParts: string[] = [];
  if (node.model) headerParts.push(`"${node.model}"`);
  if (node.into) headerParts.push(`into $${node.into.targetName}`);
  if (node.outputType) headerParts.push(`as ${node.outputType}`);
  if (node.stream) headerParts.push('stream');
  const headerLabel = headerParts.length > 0 ? headerParts.join(' ') : '';

  // Build options tags
  const tags: string[] = [];
  if (node.guard) {
    const g = node.guard as { type: string; values?: string[]; min?: number; max?: number; pattern?: string };
    if (g.type === 'values' && g.values) tags.push(`guard [${g.values.join(', ')}]`);
    else if (g.type === 'range') tags.push(`guard ${g.min}-${g.max}`);
    else if (g.type === 'match') tags.push(`guard match "${g.pattern}"`);
  }
  if (node.tools && Array.isArray(node.tools)) tags.push(`tools [${node.tools.join(', ')}]`);
  // Field names diverge between the PHP parser (memoryKey/fallbackModel/
  // observeVar/prompt) and astUtils' code emitter (memory/fallback/
  // observe/rawText). Read either — keeps node cards populated after a
  // parse round-trip without forcing the emitter to know both names.
  const memory = node.memory ?? node.memoryKey;
  const fallback = node.fallback ?? node.fallbackModel;
  const observe = node.observe ?? node.observeVar;
  if (memory) tags.push(`memory "${memory}"`);
  if (fallback) tags.push(`fallback "${fallback}"`);
  if (observe) tags.push(`observe $${observe}`);

  // Raw text body (prompt) — accept either parser or emitter shape.
  const rawText = node.rawText ?? node.prompt ?? '';
  const promptLines = rawText.split('\n').filter((l: string) => l.trim());
  const maxLines = 4;
  const displayLines = promptLines.slice(0, maxLines);
  const hasMore = promptLines.length > maxLines;

  // Track mouse down position to detect panning vs clicking
  const mouseDownRef = React.useRef<{ x: number; y: number; time: number } | null>(null);
  const MOUSE_MOVE_THRESHOLD = 5;
  const CLICK_TIME_THRESHOLD = 300;

  const handleMouseDown = (e: React.MouseEvent) => {
    mouseDownRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
  };

  const handleMouseUp = (e: React.MouseEvent, handler: (e: React.MouseEvent) => void) => {
    if (!mouseDownRef.current) { handler(e); return; }
    const dx = Math.abs(e.clientX - mouseDownRef.current.x);
    const dy = Math.abs(e.clientY - mouseDownRef.current.y);
    const dt = Date.now() - mouseDownRef.current.time;
    if (Math.sqrt(dx * dx + dy * dy) < MOUSE_MOVE_THRESHOLD && dt < CLICK_TIME_THRESHOLD) {
      handler(e);
    }
    mouseDownRef.current = null;
  };

  const handleClick = (e: React.MouseEvent) => {
    if (onNodeClick) onNodeClick(node, nodeKey, e);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (onNodeDoubleClick) onNodeDoubleClick(node, nodeKey);
  };

  const handleBoxMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    handleMouseDown(e);
  };

  const handleBoxMouseUp = (e: React.MouseEvent) => {
    if (e.button !== 0) { mouseDownRef.current = null; return; }
    if ((e.target as HTMLElement).closest('button')) { mouseDownRef.current = null; return; }
    const clickedNode = (e.target as HTMLElement).closest('[data-node-key]');
    if (clickedNode && clickedNode !== e.currentTarget && e.currentTarget.contains(clickedNode)) {
      mouseDownRef.current = null;
      return;
    }
    handleMouseUp(e, handleClick);
  };

  const connectedToAttr = connectedTo.length > 0 ? connectedTo.join(',') : '';
  return (
    <div
      key={nodeKey}
      data-node-key={nodeKey}
      data-connected-to={connectedToAttr}
      className={`comp-rp-ast-node comp-rp-ast-think ${isSelected ? 'comp-rp-ast-node--selected' : ''} ${isMultiSelected ? 'comp-rp-ast-node--multi-selected' : ''}`}
    >
      <div className="comp-rp-ast-think-wrapper">
        <div
          className={`comp-rp-ast-node__box comp-rp-ast-think-label ${isSelected ? 'comp-rp-ast-node__box--selected' : ''}`}
          onMouseDown={handleBoxMouseDown}
          onMouseUp={handleBoxMouseUp}
          onDoubleClick={handleDoubleClick}
        >
          {/* Title bar */}
          <div className="comp-rp-ast-node__title-bar node-type-think">
            <div className="u-flex-center u-flex-1">
              <span className="comp-rp-ast-node__type-icon"><LuBrainCircuit /></span>
              <span className="comp-rp-ast-node__type-label">THINK</span>
            </div>
            {headerLabel && (
              <span className="comp-rp-ast-node__label comp-rp-ast-think-header">
                {headerLabel}
              </span>
            )}
          </div>

          {/* Prompt body preview */}
          {rawText && (
            <div className="comp-rp-ast-think__body">
              {displayLines.map((line: string, i: number) => (
                <div key={i} className="comp-rp-ast-think__body-line">{line}</div>
              ))}
              {hasMore && <div className="comp-rp-ast-think__body-more">...</div>}
            </div>
          )}

          {/* Option tags */}
          {tags.length > 0 && (
            <div className="comp-rp-ast-think-tags">
              {tags.map((tag, i) => (
                <span key={i} className="comp-rp-ast-think-tag">{tag}</span>
              ))}
            </div>
          )}

          <div className="comp-rp-ast-node__content-padding"></div>
        </div>
      </div>
    </div>
  );
};
