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

/** The places of all functions, or events, with the name of the one at `key`; none for another kind of step. */
function sameName(ast: ASTNode[], key: string, of: ASTNode[] = ast): string[] {
  const name = (node?: ASTNode) => (node?.type === 'define' || node?.type === 'onBlock' ? `${node.type} ${node.name ?? node.eventName ?? ''}` : null);
  const wanted = name(of[Number(key.replace('root-', ''))]);
  return wanted === null ? [] : ast.flatMap((node, at) => (name(node) === wanted ? [`root-${at}`] : []));
}

/** Two parts can have one name (`on "saved"` twice): which of them stands at `key`, from 0. */
export const nthOfName = (ast: ASTNode[], key: string): number => Math.max(0, sameName(ast, key).indexOf(key));

/** Where the function or event that stood at `key` before stands now. Any other step is known only by its place. */
export function movedKey(key: string, before: ASTNode[], now: ASTNode[]): string {
  const was = sameName(before, key);
  const is = sameName(now, key, before);
  if (is.length !== was.length && now.length === before.length) return key; // only a name changed
  return is[Math.min(was.indexOf(key), is.length - 1)] ?? key;
}
