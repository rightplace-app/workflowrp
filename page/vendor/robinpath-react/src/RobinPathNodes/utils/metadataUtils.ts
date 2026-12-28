import type { ASTNode } from '../types';
import type { ModuleLookup } from './codeExtraction';

export type MetadataSource = 'hardcoded' | 'decorator' | 'runtime';

export interface DecoratorInfo {
  name: string;
  value: any;
  source: MetadataSource;
  // Position info for editing decorator-sourced metadata
  decoratorIndex?: number; // Index in the node's decorators array
  argIndex?: number; // Index of the argument in the decorator
}

export interface NodeMetadata {
  functionMetadata?: any;
  moduleMetadata?: any;
  moduleName?: string;
  metaCommandData?: Record<string, any>; // Metadata from "meta" command
  // Track individual metadata fields with their sources
  decoratorMetadata?: DecoratorInfo[];
  // Allow additional properties
  [key: string]: unknown;
}

/**
 * Get basic metadata for a node SYNCHRONOUSLY (fast, no script execution)
 * Use this for UI rendering to avoid delays.
 * Uses the ModuleLookup (built from installedModules) instead of the RobinPath SDK.
 */
export function getNodeMetadataSync(node: ASTNode, moduleLookup?: ModuleLookup | null): NodeMetadata | null {
  try {
    const metadata: NodeMetadata = {};

    // Get function metadata for command nodes. `commandCall` is the
    // parser's preferred shape for module-method calls (`log`, `say`,
    // `module.fn`) — semantically identical to `command` here, so we
    // route both through the same lookup path. Without this branch,
    // every commandCall opens an empty Configure tab because no
    // function metadata is ever resolved.
    if ((node.type === 'command' || node.type === 'commandCall') && node.name) {
      const functionName = node.name;

      // Get module name
      let moduleName: string | undefined;
      if (node.module) {
        moduleName = typeof node.module === 'string' ? node.module : (node.module as { name?: string })?.name;
      } else if (functionName.includes('.')) {
        [moduleName] = functionName.split('.');
      }

      if (moduleName) {
        metadata.moduleName = moduleName;
      }

      if (moduleLookup) {
        // Get function metadata. Prefer the qualified form
        // (`module.function`) first so we always hit the right module's
        // metadata — calling with a bare name could match a different
        // module that happens to have a same-named function.
        const qualifiedName =
          moduleName && !functionName.includes('.')
            ? `${moduleName}.${functionName}`
            : functionName;
        let funcMeta = moduleLookup.getFunctionMetadata(qualifiedName);
        if (!funcMeta && qualifiedName !== functionName) {
          funcMeta = moduleLookup.getFunctionMetadata(functionName);
        }

        if (funcMeta) {
          metadata.functionMetadata = funcMeta;
        }

        // Get module metadata
        if (moduleName) {
          const moduleMeta = moduleLookup.getModuleInfo(moduleName);
          if (moduleMeta) {
            metadata.moduleMetadata = moduleMeta;
          }
        }
      }
    }

    // Get function metadata for assignment nodes
    if ((node.type === 'assignment' || node.type === 'shorthand') && node.targetName) {
      // Basic metadata for assignments - no script execution needed
    }

    // Get function metadata for define nodes
    if (node.type === 'define' && node.name) {
      metadata.functionMetadata = {
        description: `User-defined function: ${node.name}`,
        parameters: node.params?.map((p: any) => ({
          name: typeof p === 'string' ? p : p.name,
          dataType: 'any',
          description: '',
          formInputType: 'textarea',
          required: true,
        })) || [],
      };
    }

    return metadata;
  } catch (err) {
    console.error('Error getting node metadata sync:', err);
    return null;
  }
}

/**
 * Set / replace a decorator that takes multiple positional args (e.g.
 * `@pos x y`). Mirrors `updateDecoratorValue` for the single-arg case
 * but builds an args array instead. If the decorator already exists
 * its args are overwritten; otherwise the decorator is appended.
 */
export function setDecoratorMultiArg(
  node: ASTNode,
  decoratorName: string,
  values: Array<string | number>
): ASTNode {
  const updatedNode = JSON.parse(JSON.stringify(node));
  const args = values.map((v) => ({
    type: typeof v === "number" ? "number" : "string",
    value: v,
  }));
  // Strip every existing decorator of this name before pushing a fresh
  // one. Using `find` + in-place arg mutation left duplicates intact and
  // is the source of the historical `@pos` accumulation bug — if the AST
  // ever ended up with two `@pos` decorators (parser quirk, partial
  // write, etc.) only the first got updated and the rest carried over
  // through the host's serializer, producing multiple `@pos` lines.
  const others = Array.isArray(updatedNode.decorators)
    ? updatedNode.decorators.filter((d: any) => d?.name !== decoratorName)
    : [];
  others.push({ name: decoratorName, args });
  updatedNode.decorators = others;
  return updatedNode;
}

/**
 * Remove every decorator with the given name from a node. Returns a
 * fresh node so callers can swap the decorators array without mutating
 * the original AST in place. Used by the "Reset Position" context-menu
 * action to strip a `@pos` decorator.
 */
export function removeDecoratorByName(
  node: ASTNode,
  decoratorName: string
): ASTNode {
  const updatedNode = JSON.parse(JSON.stringify(node));
  if (!Array.isArray(updatedNode.decorators)) return updatedNode;
  updatedNode.decorators = updatedNode.decorators.filter(
    (d: any) => d?.name !== decoratorName
  );
  return updatedNode;
}

/**
 * Update a decorator value in an AST node
 * Returns a new node with the updated decorator
 */
export function updateDecoratorValue(
  node: ASTNode,
  decoratorName: string,
  newValue: any,
  decoratorIndex?: number
): ASTNode {
  const updatedNode = JSON.parse(JSON.stringify(node));

  if (!updatedNode.decorators || !Array.isArray(updatedNode.decorators)) {
    // No decorators exist, create a new one
    updatedNode.decorators = [
      {
        name: decoratorName,
        args: [{ type: typeof newValue === 'number' ? 'number' : 'string', value: newValue }]
      }
    ];
    return updatedNode;
  }

  const decorators = updatedNode.decorators;

  // If decoratorIndex is provided, update that specific decorator
  if (decoratorIndex !== undefined && decoratorIndex >= 0 && decoratorIndex < decorators.length) {
    const decorator = decorators[decoratorIndex];
    if (decorator.args && decorator.args.length > 0) {
      decorator.args[0].value = newValue;
      // Update type if needed
      if (typeof newValue === 'number') {
        decorator.args[0].type = 'number';
      } else if (typeof newValue === 'string') {
        decorator.args[0].type = 'string';
      }
    } else {
      decorator.args = [{ type: typeof newValue === 'number' ? 'number' : 'string', value: newValue }];
    }
    return updatedNode;
  }

  // Find and update decorator by name
  const existingDecorator = decorators.find((d: any) => d.name === decoratorName);
  if (existingDecorator) {
    if (existingDecorator.args && existingDecorator.args.length > 0) {
      existingDecorator.args[0].value = newValue;
      if (typeof newValue === 'number') {
        existingDecorator.args[0].type = 'number';
      } else if (typeof newValue === 'string') {
        existingDecorator.args[0].type = 'string';
      }
    } else {
      existingDecorator.args = [{ type: typeof newValue === 'number' ? 'number' : 'string', value: newValue }];
    }
  } else {
    // Add new decorator
    decorators.push({
      name: decoratorName,
      args: [{ type: typeof newValue === 'number' ? 'number' : 'string', value: newValue }]
    });
  }

  return updatedNode;
}
