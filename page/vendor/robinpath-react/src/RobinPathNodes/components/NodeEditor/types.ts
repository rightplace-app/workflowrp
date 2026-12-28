import type { ASTNode } from "../../types";
import type { ScriptManifest } from "@robinpath/core";
import type { CredentialOption } from "../ScriptForm/registry";

export interface NodeEditorProps {
  selectedNode: ASTNode | null;
  nodeKey: string | null;
  selectedNodeKeys?: string[]; // Array of selected node keys for multi-selection
  addContext?: { fromKey?: string; toKey?: string } | null;
  script?: string; // Script to execute to get "meta" command metadata
  ast?: ASTNode[]; // AST array (full AST for main/regular tabs, function body AST for function tabs)
  fullAst?: ASTNode[]; // Full AST array (always the complete AST, needed for updateCodeFromAST)
  eventAst?: ASTNode[]; // Event AST array (for onBlock event handlers)
  astPrefix?: string; // Prefix used for node keys in the current view (e.g. 'root' or 'func-myFunc')
  onClose: () => void;
  onChange?: (script: string, ast: ASTNode[]) => void; // Callback to update script
  onScriptChange?: (script: string) => void;
  onNodeSelect?: (node: any) => void;
  availableNodeEditorPosition?: Array<"left" | "bottom" | "right" | "floating" | "mini">;
  /**
   * Script-level `@type` form manifest. When present and non-empty, the
   * side panel exposes a "Form" tab rendering the ScriptForm so the user
   * can edit form values without leaving the node-editor context. Pass
   * `null` (or omit) to hide the tab. Same manifest shape used by
   * `<ScriptForm>` and `RunAutomationModal`.
   */
  formManifest?: ScriptManifest | null;
  /** Live form values keyed by input name (without `$`). Host owns persistence. */
  formValues?: Record<string, unknown>;
  /** Notified on any form-field change. Host merges into its values map. */
  onFormChange?: (values: Record<string, unknown>) => void;
  /** Forwarded to the Form tab's ScriptForm — same contract as `<ScriptForm>`. */
  listCredentials?: (typeFilter?: string) => Promise<CredentialOption[]>;
  /** Forwarded to the Form tab — opens the host's "+ Create credential" UI. */
  onCreateCredential?: (typeFilter?: string) => Promise<CredentialOption | null>;
  /**
   * Delete the currently-selected node. When provided, the panel
   * footer's "Delete Node" button routes through this callback (parent
   * wires it to the shared `useNodeDeletion.initiateDelete` source-
   * splice path) instead of the legacy in-component AST splice. The
   * shared path knows how to extend the delete range over the node's
   * decorators and over flat block openers (`node`…`endnode`); the
   * legacy path didn't, which is why some deletions removed only the
   * `@desc` line and left the block behind.
   */
  onDeleteSelected?: (node: ASTNode) => void;
}

export type TabType = "configure" | "result" | "info" | "debug" | "form";
