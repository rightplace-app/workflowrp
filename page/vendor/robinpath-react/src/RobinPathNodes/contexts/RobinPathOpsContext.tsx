import { createContext, useContext } from 'react';
import type { ASTNode, CanvasViews, CategoryRegistry, AddNodeLabels, CapabilityCheck, SearchableFunctionField, RenderModuleIcon } from '../types';
import type { ModuleLookup } from '../utils/codeExtraction';
import type { TemplatesProvider } from '../components/NodeEditor/components/templates';

export interface RobinPathOps {
  /** Parse a script into AST nodes via the CLI */
  onParseAST: (script: string) => Promise<ASTNode[]>;
  /** Format a script via the CLI */
  onFormatScript?: (script: string) => Promise<string>;
  /** Apply an AST back to a script via the host's converter. */
  onAstToCode?: (script: string, ast: ASTNode[]) => Promise<string>;
  /** Module metadata lookup built from installedModules */
  moduleLookup: ModuleLookup;

  // ── Add Node picker customization (flows from RobinPathNodesProps) ──
  /** Host-supplied category registry — controls picker titles, ordering
   *  and default expansion for module categories. */
  categoryRegistry?: CategoryRegistry;
  /** Host-supplied string overrides for picker UI. */
  labels?: AddNodeLabels;
  /** Host-supplied per-method capability gate. */
  canUseMethod?: CapabilityCheck;
  /** Which metadata fields are searchable. */
  searchableFunctionFields?: SearchableFunctionField[];
  /** Host-supplied per-module icon renderer. */
  renderModuleIcon?: RenderModuleIcon;
  /** Show Debug tab in the node editor. */
  showDebugTab?: boolean;

  /** Host-supplied credential lister for node-panel autocomplete hints.
   *  Returns slug + type + label metadata only (no secrets).
   *  Optional — omit to render inputs without autocomplete. */
  listCredentials?: (typeSlug?: string) => Promise<Array<{ slug: string; type: string; label: string }>>;
  /** Preloaded, shared credential hints (slug + type + label only).
   *  Resolved once at the RobinPathNodes level so that opening a node
   *  panel never has to wait for a round-trip to populate the dropdown
   *  — the hints are already there. */
  credentialHints?: Array<{ slug: string; type: string; label: string }>;
  /** True while the initial credential-hints fetch is in flight.
   *  Consumers can suppress "not in vault" affordances during this
   *  window to avoid the flash-of-wrong-state. */
  credentialHintsLoading?: boolean;

  /** Host-supplied templates transport for the Templates tab in the
   *  Add Node panel. Optional — when omitted the Templates tab is
   *  hidden entirely so hosts that don't ship templates aren't forced
   *  to render an empty pane. */
  templatesProvider?: TemplatesProvider;

  /** Called with resolved template DSL when the user installs a template
   *  from inside the Add Node panel. Hosts that wire this AND
   *  templatesProvider.resolve get the in-editor "splice into current
   *  script" flow; otherwise the panel falls back to templatesProvider.use
   *  + navigateUrl (the create-new-automation flow used by the standalone
   *  Templates page). */
  onInsertCode?: (code: string) => void;

  /** The host's store of each tab's panning and zoom. */
  canvasViews?: CanvasViews;
}

const RobinPathOpsContext = createContext<RobinPathOps | null>(null);

export const RobinPathOpsProvider = RobinPathOpsContext.Provider;

export function useRobinPathOps(): RobinPathOps {
  const ctx = useContext(RobinPathOpsContext);
  if (!ctx) {
    throw new Error('useRobinPathOps must be used within RobinPathOpsProvider');
  }
  return ctx;
}

/** Safe variant — returns null instead of throwing when outside provider */
export function useRobinPathOpsSafe(): RobinPathOps | null {
  return useContext(RobinPathOpsContext);
}
