import type { ASTNode, InstalledModuleInfo } from '../types';
import nativeModuleMetadata from '../data/nativeModuleMetadata.json';

/**
 * Extract code for an AST node using its codePos and the original script.
 * Pure-local operation — no CLI needed.
 */
export function extractCodeFromNode(node: ASTNode, script: string): string {
  if (!node?.codePos || !script) return '';
  const lines = script.split('\n');
  const { startRow, endRow } = node.codePos;
  // Strip leading indentation from extracted code so it starts at indent 0
  const extracted = lines.slice(startRow, endRow + 1).join('\n');
  const match = extracted.match(/^(\s*)/);
  const baseIndent = match ? match[1] : '';
  if (!baseIndent) return extracted;
  return extracted
    .split('\n')
    .map((line) => (line.startsWith(baseIndent) ? line.slice(baseIndent.length) : line))
    .join('\n');
}

// ── Module Lookup ──────────────────────────────────────────────────────

export interface FunctionMeta {
  description?: string;
  parameters?: Array<Record<string, unknown>>;
  returnType?: string;
  returnDescription?: string;
  example?: string;
  [key: string]: unknown;
}

export interface ModuleEntry {
  name: string;
  shortName: string;
  description?: string;
  functions: string[];
}

export interface ModuleLookup {
  /** Legacy shape — returns just `{name, description}`. Kept for callers
   *  that only need the basics. Prefer `getAllModules()` when you need
   *  category, icon, color, or any moduleMetadata field. */
  getAvailableCommands: () => { modules: Array<{ name: string; description?: string }> };
  /** Module info: methods list + description */
  getModuleInfo: (name: string) => { methods: string[]; description?: string } | null;
  /** Function metadata by qualified name (e.g. "csv.parse") */
  getFunctionMetadata: (qualifiedName: string) => FunctionMeta | null;
  /** Full list of installed modules with all metadata preserved. Used by
   *  the Add Node picker for category grouping, icons, colors, etc. */
  getAllModules: () => InstalledModuleInfo[];
}

// Type for the native metadata JSON
const nativeMeta = nativeModuleMetadata as Record<string, {
  functionMetadata: Record<string, FunctionMeta>;
  moduleMetadata?: { description?: string };
}>;

/**
 * Build a ModuleLookup from the InstalledModuleInfo[] prop data.
 * This replaces the old RobinPath SDK's getAvailableCommands / getModuleInfo / getFunctionMetadata.
 * Falls back to embedded native module metadata from the SDK for functions like math.add, string.length, etc.
 */
export function buildModuleLookup(modules: InstalledModuleInfo[]): ModuleLookup {
  // Index by shortName for O(1) lookup
  const byShortName = new Map<string, InstalledModuleInfo>();
  const byName = new Map<string, InstalledModuleInfo>();
  for (const mod of modules) {
    byShortName.set(mod.shortName, mod);
    byName.set(mod.name, mod);
  }

  return {
    getAllModules() {
      return modules;
    },

    getAvailableCommands() {
      return {
        modules: modules.map((m) => ({
          name: m.shortName,
          description: m.description,
        })),
      };
    },

    getModuleInfo(name: string) {
      const mod = byShortName.get(name) || byName.get(name);
      if (mod) {
        // Most modules expose discoverable methods via `functions` (the
        // runtime callable map keys). Snippet-only modules — e.g. the
        // `core` module that surfaces language constructs as nodes —
        // intentionally have an empty `functions` map; their picker
        // entries live in `functionMetadata` only. Fall back to the
        // metadata keys when `functions` is empty so the picker still
        // renders a list for them.
        const methods = (mod.functions && mod.functions.length > 0)
          ? mod.functions
          : Object.keys(mod.functionMetadata ?? {});
        return {
          methods,
          description: mod.description,
        };
      }
      // Fallback to embedded native metadata
      const native = nativeMeta[name];
      if (native) {
        return {
          methods: Object.keys(native.functionMetadata),
          description: native.moduleMetadata?.description,
        };
      }
      return null;
    },

    getFunctionMetadata(qualifiedName: string) {
      // qualifiedName is e.g. "csv.parse" or just "parse".
      // Hosts that ship enriched metadata key it by the bare function
      // name (`"parse"`, `"getSubmission"`) — so resolve the owning
      // module first, then look up the bare name on it. Fall back to
      // qualified-key lookups across all modules for any host that does
      // it the other way.
      const dotIdx = qualifiedName.indexOf('.');
      const modName = dotIdx > 0 ? qualifiedName.slice(0, dotIdx) : null;
      const bareName = dotIdx > 0 ? qualifiedName.slice(dotIdx + 1) : qualifiedName;

      // 1. Owner-module lookup with rich metadata + parameters.
      if (modName) {
        const mod = byShortName.get(modName) || byName.get(modName);
        if (mod?.functionMetadata) {
          const meta = mod.functionMetadata[bareName] ?? mod.functionMetadata[qualifiedName];
          if (meta && meta.parameters && (meta.parameters as unknown[]).length > 0) {
            return meta as FunctionMeta;
          }
        }
      }
      // 2. Cross-module qualified-key lookup (legacy hosts).
      for (const mod of modules) {
        if (mod.functionMetadata) {
          const meta = mod.functionMetadata[qualifiedName];
          if (meta && meta.parameters && (meta.parameters as unknown[]).length > 0) {
            return meta as FunctionMeta;
          }
        }
      }
      // 3. Embedded native SDK metadata (math.add, string.length, etc.).
      if (modName) {
        const native = nativeMeta[modName];
        if (native?.functionMetadata[bareName]) {
          return native.functionMetadata[bareName] as FunctionMeta;
        }
      }
      for (const native of Object.values(nativeMeta)) {
        if (native.functionMetadata[qualifiedName]) {
          return native.functionMetadata[qualifiedName] as FunctionMeta;
        }
      }
      // 4. Last-resort: return whatever metadata exists (no parameters
      //    required) so descriptions / summaries are still surfaced.
      if (modName) {
        const mod = byShortName.get(modName) || byName.get(modName);
        if (mod?.functionMetadata) {
          const meta = mod.functionMetadata[bareName] ?? mod.functionMetadata[qualifiedName];
          if (meta) return meta as FunctionMeta;
        }
      }
      for (const mod of modules) {
        if (mod.functionMetadata) {
          const meta = mod.functionMetadata[qualifiedName];
          if (meta) return meta as FunctionMeta;
        }
      }
      return null;
    },
  };
}
