import React from 'react';
import { useAtomValue } from 'jotai';
import { VscSymbolEvent } from 'react-icons/vsc';
import type { ASTNode } from '../types';
import { NodeConnectionsLayer } from './NodeConnectionsLayer';
import { selectedNodeKeyAtom, selectedNodeKeysAtom, onNodeClickAtom, onNodeDoubleClickAtom } from '../atoms';

interface OnBlockNodeProps {
  node: ASTNode;
  nodeKey: string;
  connectedTo?: string[]; // Array of node keys this node connects to
  renderNode: (node: ASTNode, index: number, depth: number, parentKey: string, parentCollection?: ASTNode[]) => React.ReactNode;
  depth?: number;
}

export const OnBlockNode: React.FC<OnBlockNodeProps> = ({ node, nodeKey, connectedTo = [], renderNode, depth = 0 }) => {
  const contentRef = React.useRef<HTMLDivElement>(null);
  const selectedNodeKey = useAtomValue(selectedNodeKeyAtom);
  const selectedNodeKeys = useAtomValue(selectedNodeKeysAtom);
  const onNodeClick = useAtomValue(onNodeClickAtom);
  const onNodeDoubleClick = useAtomValue(onNodeDoubleClickAtom);
  const eventName = node.eventName || 'event';
  const body = node.body;
  const isSelected = selectedNodeKey === nodeKey;
  const isMultiSelected = selectedNodeKeys.includes(nodeKey);

  // Track mouse down position to detect panning vs clicking
  const mouseDownRef = React.useRef<{ x: number; y: number; time: number } | null>(null);
  const MOUSE_MOVE_THRESHOLD = 5; // pixels
  const CLICK_TIME_THRESHOLD = 300; // milliseconds

  const handleMouseDown = (e: React.MouseEvent) => {
    mouseDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now()
    };
  };

  const handleMouseUp = (e: React.MouseEvent, onClickHandler: (e: React.MouseEvent) => void) => {
    if (!mouseDownRef.current) {
      onClickHandler(e);
      return;
    }

    const deltaX = Math.abs(e.clientX - mouseDownRef.current.x);
    const deltaY = Math.abs(e.clientY - mouseDownRef.current.y);
    const deltaTime = Date.now() - mouseDownRef.current.time;
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

    // Only trigger click if mouse didn't move much and it was a quick click
    if (distance < MOUSE_MOVE_THRESHOLD && deltaTime < CLICK_TIME_THRESHOLD) {
      onClickHandler(e);
    }

    mouseDownRef.current = null;
  };

  const handleOnBlockClick = (e: React.MouseEvent) => {
    if (onNodeClick) {
      onNodeClick(node, nodeKey, e);
    }
  };

  const handleOnBlockDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) {
      return;
    }
    if (onNodeDoubleClick) {
      onNodeDoubleClick(node, nodeKey);
    }
  };

  const handleOnBlockMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) {
      return;
    }
    handleMouseDown(e);
  };

  const handleOnBlockMouseUp = (e: React.MouseEvent) => {
    // Don't trigger for right-clicks (button=2) - let context menu handle those
    if (e.button !== 0) {
      mouseDownRef.current = null;
      return;
    }
    if ((e.target as HTMLElement).closest('button')) {
      mouseDownRef.current = null;
      return;
    }
    const clickedElement = e.target as HTMLElement;
    const clickedNode = clickedElement.closest('[data-node-key]');
    const currentNode = e.currentTarget;
    
    if (clickedNode && clickedNode !== currentNode && currentNode.contains(clickedNode)) {
      mouseDownRef.current = null;
      return;
    }
    
    const blockContent = clickedElement.closest('.comp-rp-ast-onblock__content');
    if (blockContent) {
      const childNodeInBlock = blockContent.querySelector('[data-node-key]');
      if (childNodeInBlock && (childNodeInBlock.contains(clickedElement) || clickedElement === childNodeInBlock)) {
        mouseDownRef.current = null;
        return;
      }
    }
    
    handleMouseUp(e, handleOnBlockClick);
  };


  const connectedToAttr = connectedTo.length > 0 ? connectedTo.join(',') : '';
  return (
    <div 
      key={nodeKey} 
      data-node-key={nodeKey}
      data-connected-to={connectedToAttr}
      className={`comp-rp-ast-node comp-rp-ast-onblock ${isSelected ? 'comp-rp-ast-node--selected' : ''} ${isMultiSelected ? 'comp-rp-ast-node--multi-selected' : ''}`}
    >
      <div className="comp-rp-ast-onblock__wrapper">
        <div
          className={`comp-rp-ast-node__box comp-rp-ast-onblock-label ${isSelected ? 'comp-rp-ast-node__box--selected' : ''}`}
          onMouseDown={handleOnBlockMouseDown}
          onMouseUp={handleOnBlockMouseUp}
          onDoubleClick={handleOnBlockDoubleClick}
        >
          <div className="comp-rp-ast-node__title-bar node-type-onBlock">
            <div className="u-flex-center u-flex-1">
              <span className="comp-rp-ast-node__type-icon"><VscSymbolEvent /></span>
              <span className="comp-rp-ast-node__type-label">EVENT</span>
            </div>
            <span className="comp-rp-ast-node__label comp-rp-ast-onblock__event-name">
              on "{eventName}"
            </span>
          </div>
          <div className="comp-rp-ast-node__content-padding">
          </div>
        </div>
        <div 
          className="comp-rp-ast-onblock__content" 
          ref={contentRef}
        >
          {body && Array.isArray(body) && body.map((child: ASTNode, i: number) =>
            renderNode(child, i, depth + 1, nodeKey, body)
          )}
        </div>
      </div>
    </div>
  );
};
