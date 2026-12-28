import type { ASTNode, ArgValue } from '../types';
import { extractCodeFromNode } from './codeExtraction';
import * as think from '../components/NodeEditor/nodeShape/think';
import type { NodeLike } from '../components/NodeEditor/nodeShape/types';

/**
 * The upstream `wiredwp/robinpath-php` parser emits long type names
 * (`doBlock`, `forBlock`, `defineFunction`, `togetherBlock`) but legacy
 * code in this package was written against short shapes (`do`, `forLoop`,
 * `define`, `together`). These predicates accept both so AST traversal
 * stays correct regardless of which shape the parser handed us. Without
 * them, `findNodeInAST` fails to recurse into a real-world `doBlock`,
 * the 50ms fallback in `useNodeSelection` clears `internalSelectedNode`
 * to null, and the docked editor flickers off ~80ms after every click
 * inside a drilled-in block tab.
 */
const isDoBlock = (t: string | undefined) => t === 'do' || t === 'doBlock';
const isForBlock = (t: string | undefined) => t === 'forLoop' || t === 'forBlock';
const isDefineBlock = (t: string | undefined) => t === 'define' || t === 'defineFunction';
const isTogetherBlock = (t: string | undefined) => t === 'together' || t === 'togetherBlock';
const isNodeBlock = (t: string | undefined) => t === 'node';
const isOnBlock = (t: string | undefined) => t === 'onBlock';

/**
 * Reconstruct code string from an AST node.
 * Uses the node's codePos to extract from the script.
 * Pass the current script as the second argument.
 */
export function reconstructCodeFromASTNode(node: ASTNode | null, script: string = ''): string {
  if (!node) return '';
  return extractCodeFromNode(node, script);
}

/**
 * Convert an argument value to RobinPath code text.
 */
function argToCode(arg: ArgValue): string {
  if (!arg) return '';
  switch (arg.type) {
    case 'string':
      return `"${String(arg.value ?? '').replace(/"/g, '\\"')}"`;
    case 'number':
      return String(arg.value ?? 0);
    case 'var':
      return `$${arg.name || ''}`;
    case 'literal':
      if (arg.value === null || arg.value === undefined) return 'null';
      if (typeof arg.value === 'boolean') return String(arg.value);
      return String(arg.value);
    default:
      if (arg.value !== undefined) return String(arg.value);
      return '';
  }
}

/**
 * Generate RobinPath code text from a newly created AST node.
 * Used when adding nodes via the visual editor — new nodes have no codePos,
 * so we need to synthesize the code string.
 */
export function astNodeToCode(node: ASTNode): string {
  if (node.type === 'command') {
    const name = node.name || '';
    const args = (node.args || []).map(argToCode).filter(Boolean);
    return args.length > 0 ? `${name} ${args.join(' ')}` : name;
  }

  if (node.type === 'assignment') {
    const varName = node.targetName || 'x';
    if (node.isLastValue) {
      return `set $${varName}`;
    }
    if (node.command) {
      const cmdCode = astNodeToCode(node.command);
      return `set $${varName} as ${cmdCode}`;
    }
    const val = node.literalValue;
    if (val === undefined || val === null) {
      return `set $${varName} as null`;
    }
    if (node.literalValueType === 'string') {
      return `set $${varName} as "${String(val).replace(/"/g, '\\"')}"`;
    }
    return `set $${varName} as ${val}`;
  }

  if (node.type === 'think' || node.type === 'thinkBlock') {
    // RobinPath think syntax:
    //   think ["model"] [into $var] [as outputType] [tools:[...]] [guard ...] ...
    //     prompt body line 1
    //     prompt body line 2
    //   endthink
    // Field reads route through the nodeShape/think funnel — both the
    // parser shape (`prompt`/`fallbackModel`/`observeVar`/`memoryKey`)
    // and the emitter shape (`rawText`/`fallback`/`observe`/`memory`)
    // are accepted there, so this emitter doesn't have to know the
    // divergence.
    const n = node as unknown as NodeLike & {
      outputSchema?: string;
      tools?: string[];
      guard?: { type: string; values?: string[]; min?: number; max?: number; pattern?: string };
    };
    let header = 'think';
    const model = think.getModel(n);
    if (model) header += ` "${model.replace(/"/g, '\\"')}"`;
    const intoName = think.getInto(n);
    if (intoName) header += ` into $${intoName}`;
    const outputType = think.getOutputType(n);
    if (outputType) {
      header += ` as ${outputType}`;
      if (n.outputSchema) header += ` ${n.outputSchema}`;
    }
    if (Array.isArray(n.tools) && n.tools.length > 0) header += ` tools:[${n.tools.join(', ')}]`;
    if (n.guard) {
      const g = n.guard;
      if (g.type === 'values' && g.values) header += ` guard [${g.values.map((v) => `"${v}"`).join(', ')}]`;
      else if (g.type === 'range') header += ` guard range ${g.min} ${g.max}`;
      else if (g.type === 'match') header += ` guard match "${g.pattern}"`;
    }
    const fb = think.getFallback(n);
    if (fb) header += ` fallback "${fb.replace(/"/g, '\\"')}"`;
    const obs = think.getObserve(n);
    if (obs) header += ` observe $${obs}`;
    const mem = think.getMemory(n);
    if (mem) header += ` memory "${mem.replace(/"/g, '\\"')}"`;
    if (think.getStream(n)) header += ' stream';

    const promptBody = think.getPrompt(n);
    const bodyLines = promptBody.split('\n').map((l) => `  ${l}`);
    const body = bodyLines.length > 0 && bodyLines.some((l) => l.trim() !== '') ? bodyLines.join('\n') + '\n' : '';
    return `${header}\n${body}endthink`;
  }

  // Fallback: use the node name or type
  return node.name || node.type || '';
}

export const findNodeInAST = (
  nodeKey: string,
  nodes: ASTNode[],
  parentKey: string = 'root',
  depth: number = 0
): ASTNode | null => {
  for (let i = 0; i < nodes.length; i++) {
    const currentKey = `${parentKey}-${i}`;
    if (currentKey === nodeKey) {
      return nodes[i];
    }
    
    // Check children
    const node = nodes[i];
    if (!node || !node.type) {
      continue;
    }
    
    if (isDefineBlock(node.type) && node.body) {
      const found = findNodeInAST(nodeKey, node.body, currentKey, depth + 1);
      if (found) return found;
    }
    if (isForBlock(node.type) && node.body) {
      const found = findNodeInAST(nodeKey, node.body, currentKey, depth + 1);
      if (found) return found;
    }
    if (node.type === 'ifBlock') {
      if (node.thenBranch) {
        const found = findNodeInAST(nodeKey, node.thenBranch, `${currentKey}-then`, depth + 1);
        if (found) return found;
      }
      if (node.elseifBranches) {
        for (let j = 0; j < node.elseifBranches.length; j++) {
          const branch = node.elseifBranches[j];
          if (branch && branch.body) {
            const found = findNodeInAST(nodeKey, branch.body, `${currentKey}-elseif-${j}`, depth + 1);
            if (found) return found;
          }
        }
      }
      if (node.elseBranch) {
        const found = findNodeInAST(nodeKey, node.elseBranch, `${currentKey}-else`, depth + 1);
        if (found) return found;
      }
    }
    if (isDoBlock(node.type) && node.body) {
      const found = findNodeInAST(nodeKey, node.body, currentKey, depth + 1);
      if (found) return found;
    }
    if (isNodeBlock(node.type) && node.body) {
      const found = findNodeInAST(nodeKey, node.body, currentKey, depth + 1);
      if (found) return found;
    }
    if (isOnBlock(node.type) && node.body) {
      const found = findNodeInAST(nodeKey, node.body, currentKey, depth + 1);
      if (found) return found;
    }
    if (node.type === 'whileBlock' && node.body) {
      const found = findNodeInAST(nodeKey, node.body, currentKey, depth + 1);
      if (found) return found;
    }
    if (isTogetherBlock(node.type) && node.blocks) {
      for (let j = 0; j < node.blocks.length; j++) {
        const doBlock = node.blocks[j];
        if (doBlock && doBlock.body) {
          const found = findNodeInAST(nodeKey, doBlock.body, `${currentKey}-do-${j}`, depth + 1);
          if (found) return found;
        }
      }
    }
  }
  return null;
};

/**
 * Build a map of node keys to nodes for the entire AST
 * This allows O(1) lookup of nodes by key without re-traversing
 */
export const buildNodeMap = (
  nodes: ASTNode[],
  parentKey: string = 'root',
  map: Map<string, { node: ASTNode; key: string }> = new Map()
): Map<string, { node: ASTNode; key: string }> => {
  if (!nodes) return map;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node || !node.type) continue;

    const nodeKey = `${parentKey}-${i}`;
    map.set(nodeKey, { node, key: nodeKey });

    // Recursively process children
    if (isDefineBlock(node.type) && node.body) {
      buildNodeMap(node.body, nodeKey, map);
    } else if (isForBlock(node.type) && node.body) {
      buildNodeMap(node.body, nodeKey, map);
    } else if (isDoBlock(node.type) && node.body) {
      buildNodeMap(node.body, nodeKey, map);
    } else if (isNodeBlock(node.type) && node.body) {
      buildNodeMap(node.body, nodeKey, map);
    } else if (node.type === 'whileBlock' && node.body) {
      buildNodeMap(node.body, nodeKey, map);
    } else if (node.type === 'ifBlock') {
      const ifNode = node;
      if (ifNode.thenBranch) {
        buildNodeMap(ifNode.thenBranch, `${nodeKey}-then`, map);
      }
      if (ifNode.elseifBranches) {
        for (let j = 0; j < ifNode.elseifBranches.length; j++) {
          const branch = ifNode.elseifBranches[j];
          if (branch && branch.body) {
            buildNodeMap(branch.body, `${nodeKey}-elseif-${j}`, map);
          }
        }
      }
      if (ifNode.elseBranch) {
        buildNodeMap(ifNode.elseBranch, `${nodeKey}-else`, map);
      }
    } else if (isTogetherBlock(node.type) && node.blocks) {
      for (let j = 0; j < node.blocks.length; j++) {
        const doBlock = node.blocks[j];
        if (doBlock && doBlock.body) {
          buildNodeMap(doBlock.body, `${nodeKey}-do-${j}`, map);
        }
      }
    } else if (isOnBlock(node.type) && node.body) {
      buildNodeMap(node.body, nodeKey, map);
    }
    
    // Check nested command in assignment or inlineIf
    if (node.type === 'assignment' && node.command) {
      // Simple var assignment doesn't render command as child, but we map it anyway for consistency
      const cmdNode = node.command;
      const cmdKey = `${nodeKey}-0`;
      map.set(cmdKey, { node: cmdNode, key: cmdKey });
    } else if (node.type === 'inlineIf' && node.command) {
      const cmdNode = node.command;
      const cmdKey = `${nodeKey}-0`;
      map.set(cmdKey, { node: cmdNode, key: cmdKey });
    }
  }

  return map;
};

/**
 * Find a node in the AST that contains the given row and column position
 * Returns the most specific (smallest) node that contains the position
 */
export const findNodeByPosition = (
  nodes: ASTNode[],
  row: number,
  col: number,
  parentKey: string = 'root',
  depth: number = 0
): { node: ASTNode; key: string } | null => {
  let bestMatch: { node: ASTNode; key: string; size: number } | null = null;

  const checkNode = (node: ASTNode, nodeKey: string) => {
    // Skip comment nodes - they don't have meaningful codePos for selection
    if (node.type === 'comment') {
      return;
    }

    const codePos = node.codePos;
    if (!codePos) {
      return;
    }

    const { startRow, startCol, endRow, endCol } = codePos;

    // Check if position is within this node's range
    if (
      row >= startRow &&
      row <= endRow &&
      (row > startRow || col >= startCol) &&
      (row < endRow || col <= endCol)
    ) {
      // Calculate node size (smaller is more specific)
      const nodeSize = (endRow - startRow) * 1000 + (endCol - startCol);
      
      // If no match yet, or this node is smaller (more specific), use it
      if (!bestMatch || nodeSize < bestMatch.size) {
        bestMatch = { node, key: nodeKey, size: nodeSize };
      }
    }
  };

  // Check all nodes recursively
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node || !node.type) {
      continue;
    }
    
    const nodeKey = `${parentKey}-${i}`;
    
    checkNode(node, nodeKey);

    // Recursively check children
    if (isDefineBlock(node.type) && node.body) {
      const found = findNodeByPosition(node.body, row, col, nodeKey, depth + 1);
      if (found) {
        const foundCodePos = found.node.codePos;
        if (foundCodePos) {
          const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 +
                           (foundCodePos.endCol - foundCodePos.startCol);
          if (!bestMatch || foundSize < bestMatch.size) {
            bestMatch = { node: found.node, key: found.key, size: foundSize };
          }
        }
      }
    }
    if (isForBlock(node.type) && node.body) {
      const found = findNodeByPosition(node.body, row, col, nodeKey, depth + 1);
      if (found) {
        const foundCodePos = found.node.codePos;
        if (foundCodePos) {
          const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 + 
                           (foundCodePos.endCol - foundCodePos.startCol);
          if (!bestMatch || foundSize < bestMatch.size) {
            bestMatch = { node: found.node, key: found.key, size: foundSize };
          }
        }
      }
    }
    if (node.type === 'ifBlock') {
      if (node.thenBranch) {
        const found = findNodeByPosition(node.thenBranch, row, col, `${nodeKey}-then`, depth + 1);
        if (found) {
          const foundCodePos = found.node.codePos;
          if (foundCodePos) {
            const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 + 
                             (foundCodePos.endCol - foundCodePos.startCol);
            if (!bestMatch || foundSize < bestMatch.size) {
              bestMatch = { node: found.node, key: found.key, size: foundSize };
            }
          }
        }
      }
      if (node.elseifBranches) {
        for (let j = 0; j < node.elseifBranches.length; j++) {
          const branch = node.elseifBranches[j];
          if (branch && branch.body) {
            const found = findNodeByPosition(branch.body, row, col, `${nodeKey}-elseif-${j}`, depth + 1);
            if (found) {
              const foundCodePos = found.node.codePos;
              if (foundCodePos) {
                const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 + 
                                 (foundCodePos.endCol - foundCodePos.startCol);
                if (!bestMatch || foundSize < bestMatch.size) {
                  bestMatch = { node: found.node, key: found.key, size: foundSize };
                }
              }
            }
          }
        }
      }
      if (node.elseBranch) {
        const found = findNodeByPosition(node.elseBranch, row, col, `${nodeKey}-else`, depth + 1);
        if (found) {
          const foundCodePos = found.node.codePos;
          if (foundCodePos) {
            const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 + 
                             (foundCodePos.endCol - foundCodePos.startCol);
            if (!bestMatch || foundSize < bestMatch.size) {
              bestMatch = { node: found.node, key: found.key, size: foundSize };
            }
          }
        }
      }
    }
    if (isDoBlock(node.type) && node.body) {
      const found = findNodeByPosition(node.body, row, col, nodeKey, depth + 1);
      if (found) {
        const foundCodePos = found.node.codePos;
        if (foundCodePos) {
          const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 +
                           (foundCodePos.endCol - foundCodePos.startCol);
          if (!bestMatch || foundSize < bestMatch.size) {
            bestMatch = { node: found.node, key: found.key, size: foundSize };
          }
        }
      }
    }
    if (isNodeBlock(node.type) && node.body) {
      const found = findNodeByPosition(node.body, row, col, nodeKey, depth + 1);
      if (found) {
        const foundCodePos = found.node.codePos;
        if (foundCodePos) {
          const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 +
                           (foundCodePos.endCol - foundCodePos.startCol);
          if (!bestMatch || foundSize < bestMatch.size) {
            bestMatch = { node: found.node, key: found.key, size: foundSize };
          }
        }
      }
    }
    if (isTogetherBlock(node.type) && node.blocks) {
      for (let j = 0; j < node.blocks.length; j++) {
        const doBlock = node.blocks[j];
        if (doBlock && doBlock.body) {
          const found = findNodeByPosition(doBlock.body, row, col, `${nodeKey}-do-${j}`, depth + 1);
          if (found) {
            const foundCodePos = found.node.codePos;
            if (foundCodePos) {
              const foundSize = (foundCodePos.endRow - foundCodePos.startRow) * 1000 + 
                               (foundCodePos.endCol - foundCodePos.startCol);
              if (!bestMatch || foundSize < bestMatch.size) {
                bestMatch = { node: found.node, key: found.key, size: foundSize };
              }
            }
          }
        }
      }
    }
    // Check nested command in assignment or inlineIf
    if (node.type === 'assignment' && node.command) {
      const cmdNode = node.command;
      checkNode(cmdNode, `${nodeKey}-0`);
    }
    if (node.type === 'inlineIf' && node.command) {
      const cmdNode = node.command;
      checkNode(cmdNode, `${nodeKey}-0`);
    }
  }

  return bestMatch ? { node: bestMatch.node, key: bestMatch.key } : null;
};

/**
 * Find the parent def, do, or forLoop block that contains a given node
 * Returns the parent block node and its key, or null if not found
 * Checks if the target node's codePos is within the block's body
 */
export const findParentBlock = (
  nodes: ASTNode[],
  targetNode: ASTNode,
  parentKey: string = 'root',
  depth: number = 0
): { node: ASTNode; key: string } | null => {
  const targetCodePos = targetNode.codePos;
  if (!targetCodePos) {
    return null;
  }
  
  const targetRow = targetCodePos.startRow;
  const targetCol = targetCodePos.startCol;
  
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node || !node.type) {
      continue;
    }
    
    const nodeKey = `${parentKey}-${i}`;
    const nodeCodePos = node.codePos;
    
    // Check if this is a block type (def, do, forLoop, node) with a body
    if ((isDefineBlock(node.type) || isDoBlock(node.type) || isNodeBlock(node.type) || isForBlock(node.type)) && node.body) {
      // Check if target node is within this block's codePos range
      if (nodeCodePos) {
        const { startRow, startCol, endRow, endCol } = nodeCodePos;
        
        // Check if target is within the block's range
        if (
          targetRow >= startRow &&
          targetRow <= endRow &&
          (targetRow > startRow || targetCol >= startCol) &&
          (targetRow < endRow || targetCol <= endCol)
        ) {
          // Target is within this block's range
          // Now check if it's actually in the body (not the block header itself)
          const body = node.body;
          if (body && body.length > 0) {
            // Check if any node in the body contains the target position
            for (const bodyNode of body) {
              const bodyCodePos = bodyNode.codePos;
              if (bodyCodePos) {
                const { startRow: bodyStartRow, startCol: bodyStartCol, endRow: bodyEndRow, endCol: bodyEndCol } = bodyCodePos;
                if (
                  targetRow >= bodyStartRow &&
                  targetRow <= bodyEndRow &&
                  (targetRow > bodyStartRow || targetCol >= bodyStartCol) &&
                  (targetRow < bodyEndRow || targetCol <= bodyEndCol)
                ) {
                  // Found target in this block's body - return this block
                  // But also check for nested blocks first
                  const nested = findParentBlock(body, targetNode, nodeKey, depth + 1);
                  if (nested) {
                    return nested; // Return the more nested block
                  }
                  return { node, key: nodeKey };
                }
              }
            }
          }
        }
      }
    }
    
    // Recursively check children
    if (isDefineBlock(node.type) && node.body) {
      const found = findParentBlock(node.body, targetNode, nodeKey, depth + 1);
      if (found) return found;
    }
    if (isForBlock(node.type) && node.body) {
      const found = findParentBlock(node.body, targetNode, nodeKey, depth + 1);
      if (found) return found;
    }
    if (isDoBlock(node.type) && node.body) {
      const found = findParentBlock(node.body, targetNode, nodeKey, depth + 1);
      if (found) return found;
    }
    if (isNodeBlock(node.type) && node.body) {
      const found = findParentBlock(node.body, targetNode, nodeKey, depth + 1);
      if (found) return found;
    }
    if (node.type === 'whileBlock' && node.body) {
      const found = findParentBlock(node.body, targetNode, nodeKey, depth + 1);
      if (found) return found;
    }
    if (node.type === 'ifBlock') {
      const ifNode = node;
      if (ifNode.thenBranch) {
        const found = findParentBlock(ifNode.thenBranch, targetNode, `${nodeKey}-then`, depth + 1);
        if (found) return found;
      }
      if (ifNode.elseifBranches) {
        for (let j = 0; j < ifNode.elseifBranches.length; j++) {
          const branch = ifNode.elseifBranches[j];
          if (branch && branch.body) {
            const found = findParentBlock(branch.body, targetNode, `${nodeKey}-elseif-${j}`, depth + 1);
            if (found) return found;
          }
        }
      }
      if (ifNode.elseBranch) {
        const found = findParentBlock(ifNode.elseBranch, targetNode, `${nodeKey}-else`, depth + 1);
        if (found) return found;
      }
    }
    if (isTogetherBlock(node.type) && node.blocks) {
      for (let j = 0; j < node.blocks.length; j++) {
        const doBlock = node.blocks[j];
        if (doBlock && doBlock.body) {
          const found = findParentBlock(doBlock.body, targetNode, `${nodeKey}-do-${j}`, depth + 1);
          if (found) return found;
        }
      }
    }
  }
  return null;
};

/**
 * Track where variables are used in the AST
 * Returns locations where variables are set (assigned) and referred (used)
 */
export interface VariableUsage {
  set: Array<{ nodeKey: string; line: number; context: string }>;
  referred: Array<{ nodeKey: string; line: number; context: string }>;
}

export const findVariableUsages = (
  nodes: ASTNode[],
  parentKey: string = 'root'
): Map<string, VariableUsage> => {
  const usages = new Map<string, VariableUsage>();

  const getOrCreate = (varName: string): VariableUsage => {
    if (!usages.has(varName)) {
      usages.set(varName, { set: [], referred: [] });
    }
    return usages.get(varName)!;
  };

  const getLine = (node: any): number => {
    return node?.codePos?.startRow ?? -1;
  };

  // Recursively find variable references in an expression
  const findVarRefsInExpr = (expr: any, nodeKey: string, context: string) => {
    if (!expr) return;

    if (expr.type === 'var') {
      const usage = getOrCreate(expr.name);
      usage.referred.push({ nodeKey, line: getLine(expr), context });
    } else if (expr.type === 'binaryOp' || expr.type === 'comparison') {
      findVarRefsInExpr(expr.left, nodeKey, context);
      findVarRefsInExpr(expr.right, nodeKey, context);
    } else if (expr.type === 'unaryOp') {
      findVarRefsInExpr(expr.operand, nodeKey, context);
    } else if (expr.type === 'methodCall') {
      findVarRefsInExpr(expr.object, nodeKey, context);
      if (expr.args) {
        expr.args.forEach((arg: any) => findVarRefsInExpr(arg, nodeKey, context));
      }
    } else if (expr.type === 'functionCall') {
      if (expr.args) {
        expr.args.forEach((arg: any) => findVarRefsInExpr(arg, nodeKey, context));
      }
    } else if (expr.type === 'propertyAccess') {
      findVarRefsInExpr(expr.object, nodeKey, context);
    } else if (expr.type === 'indexAccess') {
      findVarRefsInExpr(expr.object, nodeKey, context);
      findVarRefsInExpr(expr.index, nodeKey, context);
    } else if (expr.type === 'ternary') {
      findVarRefsInExpr(expr.condition, nodeKey, context);
      findVarRefsInExpr(expr.consequent, nodeKey, context);
      findVarRefsInExpr(expr.alternate, nodeKey, context);
    } else if (expr.type === 'array') {
      if (expr.elements) {
        expr.elements.forEach((el: any) => findVarRefsInExpr(el, nodeKey, context));
      }
    } else if (expr.type === 'object') {
      if (expr.properties) {
        expr.properties.forEach((prop: any) => findVarRefsInExpr(prop.value, nodeKey, context));
      }
    } else if (expr.type === 'templateString') {
      if (expr.parts) {
        expr.parts.forEach((part: any) => {
          if (part.type !== 'string') {
            findVarRefsInExpr(part, nodeKey, context);
          }
        });
      }
    }
  };

  const traverse = (nodeList: ASTNode[], pKey: string) => {
    for (let i = 0; i < nodeList.length; i++) {
      const node = nodeList[i];
      if (!node || !node.type) continue;

      const nodeKey = `${pKey}-${i}`;
      const line = getLine(node);

      // Check for variable assignments (SET)
      if (node.type === 'assignment') {
        // AST uses targetName for the variable being assigned to
        if (node.targetName) {
          const usage = getOrCreate(node.targetName);
          const context = node.targetPath?.length ? 'property assignment' : 'assignment';
          usage.set.push({ nodeKey, line, context });
        }
        // Check for variable references in the value expression
        findVarRefsInExpr(node.exprValue, nodeKey, 'assignment value');
        if (node.commandExpr) {
          // Command result assigned to variable
          if (node.commandExpr.args) {
            node.commandExpr.args.forEach((arg: any) => findVarRefsInExpr(arg, nodeKey, 'command arg'));
          }
        }
      }

      // Variable declarations (SET)
      if (node.type === 'varDeclaration' || node.type === 'constDeclaration') {
        const usage = getOrCreate(node.name);
        usage.set.push({ nodeKey, line, context: node.type === 'constDeclaration' ? 'const declaration' : 'var declaration' });
        findVarRefsInExpr(node.value, nodeKey, 'declaration value');
      }

      // For loop iterator variable (SET)
      if (node.type === 'forLoop') {
        if (node.iterator) {
          const usage = getOrCreate(node.iterator);
          usage.set.push({ nodeKey, line, context: 'for loop iterator' });
        }
        findVarRefsInExpr(node.iterableExpr, nodeKey, 'for loop iterable');
        if (node.body) {
          traverse(node.body, nodeKey);
        }
      }

      // Function definition parameters (SET)
      if (node.type === 'define') {
        if (node.params) {
          node.params.forEach((param: string) => {
            const usage = getOrCreate(param);
            usage.set.push({ nodeKey, line, context: 'function parameter' });
          });
        }
        if (node.body) {
          traverse(node.body, nodeKey);
        }
      }

      // Command arguments (REFERRED)
      if (node.type === 'command') {
        if (node.args) {
          node.args.forEach((arg: any) => findVarRefsInExpr(arg, nodeKey, 'command argument'));
        }
      }

      // If block conditions and branches
      if (node.type === 'ifBlock') {
        findVarRefsInExpr(node.conditionExpr, nodeKey, 'if condition');
        if (node.thenBranch) {
          traverse(node.thenBranch, `${nodeKey}-then`);
        }
        if (node.elseifBranches) {
          node.elseifBranches.forEach((branch: any, j: number) => {
            findVarRefsInExpr(branch.conditionExpr, `${nodeKey}-elseif-${j}`, 'elseif condition');
            if (branch.body) {
              traverse(branch.body, `${nodeKey}-elseif-${j}`);
            }
          });
        }
        if (node.elseBranch) {
          traverse(node.elseBranch, `${nodeKey}-else`);
        }
      }

      // Do block
      if (node.type === 'do' && node.body) {
        traverse(node.body, nodeKey);
      }

      // Node block
      if (node.type === 'node' && node.body) {
        traverse(node.body, nodeKey);
      }

      // Together block
      if (node.type === 'together' && node.blocks) {
        node.blocks.forEach((block: any, j: number) => {
          if (block.body) {
            traverse(block.body, `${nodeKey}-do-${j}`);
          }
        });
      }

      // On block (event handler)
      if (node.type === 'onBlock' && node.body) {
        traverse(node.body, nodeKey);
      }

      // Inline if
      if (node.type === 'inlineIf') {
        findVarRefsInExpr(node.conditionExpr, nodeKey, 'inline if condition');
        if (node.command?.args) {
          node.command.args.forEach((arg: any) => findVarRefsInExpr(arg, nodeKey, 'command argument'));
        }
      }

      // Return statement
      if (node.type === 'return') {
        findVarRefsInExpr(node.value, nodeKey, 'return value');
      }
    }
  };

  traverse(nodes, parentKey);
  return usages;
};

