/**
 * AST Node Type Guards and Specific Interfaces
 *
 * This file provides type-safe access to AST node properties by:
 * 1. Defining specific interfaces for each node type
 * 2. Providing type guard functions for narrowing
 */

import type { ASTNode, ArgValue } from '../types';

// ============================================================================
// Specific Node Interfaces
// ============================================================================

/** Define/function node */
export interface DefineNode extends ASTNode {
  type: 'define';
  name: string;
  body: ASTNode[];
  parameters?: string[];
  paramNames?: string[];
}

/** For loop node */
export interface ForLoopNode extends ASTNode {
  type: 'forLoop';
  body: ASTNode[];
  variable?: string;
  varName?: string;
  iterable?: unknown;
  iterableExpr?: unknown;
}

/** Do block node */
export interface DoNode extends ASTNode {
  type: 'do';
  body: ASTNode[];
}

/** Node block node */
export interface NodeBlockNode extends ASTNode {
  type: 'node';
  body: ASTNode[];
  label?: string;
  icon?: string;
}

/** If block node */
export interface IfBlockNode extends ASTNode {
  type: 'ifBlock';
  condition?: unknown;
  conditionExpr?: unknown;
  thenBranch?: ASTNode[];
  elseBranch?: ASTNode[];
  elseifBranches?: ElseIfBranch[];
}

/** Elseif branch structure */
export interface ElseIfBranch {
  condition?: unknown;
  conditionCommand?: ASTNode;
  body: ASTNode[];
}

/** Together block node */
export interface TogetherNode extends ASTNode {
  type: 'together';
  blocks: TogetherBlock[];
}

/** Together block structure */
export interface TogetherBlock {
  body: ASTNode[];
  title?: string;
}

/** OnBlock (event handler) node */
export interface OnBlockNode extends ASTNode {
  type: 'onBlock';
  eventName?: string;
  body: ASTNode[];
}

/** Command node */
export interface CommandNode extends ASTNode {
  type: 'command';
  name: string;
  module?: string;
  args?: ArgValue[];
}

/** Assignment node */
export interface AssignmentNode extends ASTNode {
  type: 'assignment';
  targetName: string;
  command?: ASTNode;
  literalValue?: unknown;
  literalValueType?: string;
  isLastValue?: boolean;
}

/** Comment node */
export interface CommentNode extends ASTNode {
  type: 'comment';
  text?: string;
  isBlock?: boolean;
}

/** Prompt block node */
export interface PromptBlockNode extends ASTNode {
  type: 'prompt_block';
  rawText?: string;
}

/** Inline if node */
export interface InlineIfNode extends ASTNode {
  type: 'inlineIf';
  condition?: unknown;
  conditionExpr?: unknown;
  command?: ASTNode;
}

// ============================================================================
// Type Guards (internal - not exported, use for future as-any elimination)
// ============================================================================

/** Check if node is a define/function node */
function isDefineNode(node: ASTNode | null | undefined): node is DefineNode {
  return node?.type === 'define';
}

/** Check if node is a for loop node */
function isForLoopNode(node: ASTNode | null | undefined): node is ForLoopNode {
  return node?.type === 'forLoop';
}

/** Check if node is a do block node */
export function isDoNode(node: ASTNode | null | undefined): node is DoNode {
  return node?.type === 'do';
}

/** Check if node is a node block node */
export function isNodeBlockNode(node: ASTNode | null | undefined): node is NodeBlockNode {
  return node?.type === 'node';
}

/** Check if node is an if block node */
function isIfBlockNode(node: ASTNode | null | undefined): node is IfBlockNode {
  return node?.type === 'ifBlock';
}

/** Check if node is a together block node */
function isTogetherNode(node: ASTNode | null | undefined): node is TogetherNode {
  return node?.type === 'together';
}

/** Check if node is an onBlock (event handler) node */
function isOnBlockNode(node: ASTNode | null | undefined): node is OnBlockNode {
  return node?.type === 'onBlock';
}

/** Check if node is a command node */
function isCommandNode(node: ASTNode | null | undefined): node is CommandNode {
  return node?.type === 'command';
}

/** Check if node is an assignment node */
function isAssignmentNode(node: ASTNode | null | undefined): node is AssignmentNode {
  return node?.type === 'assignment';
}

/** Check if node is a comment node */
function isCommentNode(node: ASTNode | null | undefined): node is CommentNode {
  return node?.type === 'comment';
}

/** Check if node is a prompt block node */
function isPromptBlockNode(node: ASTNode | null | undefined): node is PromptBlockNode {
  return node?.type === 'prompt_block';
}

/** Check if node is an inline if node */
function isInlineIfNode(node: ASTNode | null | undefined): node is InlineIfNode {
  return node?.type === 'inlineIf';
}

// ============================================================================
// Composite Type Guards (internal)
// ============================================================================

/** Check if node has a body property (define, forLoop, do, onBlock) */
function hasBody(node: ASTNode | null | undefined): node is ASTNode & { body: ASTNode[] } {
  if (!node) return false;
  return (
    node.type === 'define' ||
    node.type === 'forLoop' ||
    node.type === 'do' ||
    node.type === 'node' ||
    node.type === 'onBlock'
  ) && Array.isArray(node.body);
}

/** Check if node is expandable (can be opened in a tab) */
function isExpandableNode(node: ASTNode | null | undefined): boolean {
  if (!node) return false;
  return (
    node.type === 'define' ||
    node.type === 'forLoop' ||
    node.type === 'do' ||
    node.type === 'node' ||
    node.type === 'ifBlock' ||
    node.type === 'together'
  );
}

/** Check if node is a block type (has children) */
function isBlockNode(node: ASTNode | null | undefined): boolean {
  if (!node) return false;
  return (
    node.type === 'define' ||
    node.type === 'forLoop' ||
    node.type === 'do' ||
    node.type === 'node' ||
    node.type === 'ifBlock' ||
    node.type === 'together' ||
    node.type === 'onBlock'
  );
}

// ============================================================================
// Helper Functions (internal)
// ============================================================================

/** Get all child nodes from a node (handles all node types) */
function getChildNodes(node: ASTNode): ASTNode[] {
  if (!node) return [];

  const children: ASTNode[] = [];

  // Nodes with body
  if (isDefineNode(node) || isForLoopNode(node) || isDoNode(node) || isNodeBlockNode(node) || isOnBlockNode(node)) {
    if (node.body) {
      children.push(...node.body);
    }
  }

  // If block branches
  if (isIfBlockNode(node)) {
    if (node.thenBranch) {
      children.push(...node.thenBranch);
    }
    if (node.elseifBranches) {
      for (const branch of node.elseifBranches) {
        if (branch.body) {
          children.push(...branch.body);
        }
      }
    }
    if (node.elseBranch) {
      children.push(...node.elseBranch);
    }
  }

  // Together blocks
  if (isTogetherNode(node)) {
    if (node.blocks) {
      for (const block of node.blocks) {
        if (block.body) {
          children.push(...block.body);
        }
      }
    }
  }

  // Nested command in assignment or inlineIf
  if ((isAssignmentNode(node) || isInlineIfNode(node)) && node.command) {
    children.push(node.command);
  }

  return children;
}

/** Get the body of a node if it has one */
function getNodeBody(node: ASTNode): ASTNode[] | undefined {
  if (isDefineNode(node) || isForLoopNode(node) || isDoNode(node) || isNodeBlockNode(node) || isOnBlockNode(node)) {
    return node.body;
  }
  if (isIfBlockNode(node)) {
    return node.thenBranch;
  }
  if (isTogetherNode(node) && node.blocks?.[0]) {
    return node.blocks[0].body;
  }
  return undefined;
}

// Suppress unused function warnings - these are kept for future use
void isDefineNode;
void isForLoopNode;
void isIfBlockNode;
void isTogetherNode;
void isNodeBlockNode;
void isOnBlockNode;
void isCommandNode;
void isAssignmentNode;
void isCommentNode;
void isPromptBlockNode;
void isInlineIfNode;
void hasBody;
void isExpandableNode;
void isBlockNode;
void getChildNodes;
void getNodeBody;
