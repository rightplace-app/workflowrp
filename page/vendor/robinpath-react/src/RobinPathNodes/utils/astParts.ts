// Moved here from hooks/useASTGeneration.ts, so that atoms/ast.ts can use it.
import type { ASTNode } from '../types';

/**
 * Extract function definitions from the AST (replaces getExtractedFunctions).
 * Scans for 'define' nodes at any depth.
 */
export function extractFunctionsFromAST(ast: ASTNode[]): ASTNode[] {
  const functions: ASTNode[] = [];
  const walk = (nodes: ASTNode[]) => {
    for (const node of nodes) {
      if (node.type === 'define') {
        functions.push(node);
      }
      if (node.body) walk(node.body);
      if (node.thenBranch) walk(node.thenBranch);
      if (node.elseBranch) walk(node.elseBranch);
      if (node.elseifBranches) {
        for (const b of node.elseifBranches) {
          if (b.body) walk(b.body);
        }
      }
      if (node.blocks) {
        for (const b of node.blocks) {
          if (b.body) walk(b.body);
        }
      }
    }
  };
  walk(ast);
  return functions;
}

/**
 * Extract event handler AST nodes (replaces getEventAST).
 * Scans for 'onBlock' nodes.
 */
export function extractEventAST(ast: ASTNode[]): ASTNode[] {
  const events: ASTNode[] = [];
  const walk = (nodes: ASTNode[]) => {
    for (const node of nodes) {
      if (node.type === 'onBlock') {
        events.push(node);
      }
      if (node.body) walk(node.body);
      if (node.thenBranch) walk(node.thenBranch);
      if (node.elseBranch) walk(node.elseBranch);
    }
  };
  walk(ast);
  return events;
}
