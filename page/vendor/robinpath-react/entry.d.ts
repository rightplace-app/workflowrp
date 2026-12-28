import type { ComponentType, ReactNode } from "react";

export type EditMode = "node" | "node-code" | "code" | "result";
/** RobinPath's own syntax tree; the page only carries it between the parser and the editor. */
export type Ast = unknown[];

export interface EditorSettings {
  nodeViewStyle: "simplified" | "normal" | "verbose";
  navigatorMode: "show" | "collapse" | "hide";
  navigatorWidth: number;
  nodeEditorWidth: number;
  sideCodePanelWidth: number;
  codeLayoutPreference: "code" | "node-code";
  showMiniMap: boolean;
}

export interface InstalledModule {
  name: string;
  shortName: string;
  version: string;
  description: string;
  functions: string[];
  functionMetadata: Record<string, unknown>;
}

/** What the language itself brings, by module name. */
export const nativeModules: Record<string, { moduleMetadata?: { version?: string; summary?: string; description?: string }; functionMetadata?: Record<string, unknown> }>;

/** The props the page passes; the full list is `RobinPathNodesProps` in src/RobinPathNodes/types.ts. */
export const RobinPathNodes: ComponentType<{
  script: string;
  onChange(script: string, ast: Ast): void;
  onScriptChange(script: string): void;
  onParseAST(script: string): Promise<Ast>;
  onFormatScript(script: string): Promise<string>;
  onAstToCode(script: string, ast: Ast): Promise<string>;
  theme: Record<string, string>;
  monacoTheme: object;
  customComponents: { fullCodeEditor: ReactNode };
  initialSettings?: Partial<EditorSettings>;
  onSettingsChange(settings: EditorSettings): void;
  initialEditMode?: EditMode;
  onEditModeChange(mode: EditMode): void;
  installedModules: InstalledModule[];
  showDebugTab: boolean;
  hideFooter: boolean;
}>;

export const RobinPathEditor: ComponentType<{ value: string; onChange(value: string): void; height?: string; readOnly?: boolean }>;
