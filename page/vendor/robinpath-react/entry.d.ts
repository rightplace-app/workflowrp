import type { ComponentType, ReactNode, Ref } from "react";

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

/** A step opened on its own. `id` is its place in the script, as `root-2`. */
export interface EditorTab {
  id: string;
  label: string;
  node?: TabStep | null;
}

/** The tab a canvas shows. `nth`: which one of its name it is, from 0; two events can have one name. */
export type ShownTab = Pick<EditorTab, "id" | "node"> & { nth?: number };

/** The panning and zoom of a canvas. */
export interface CanvasView { x: number; y: number; zoom: number }

/** The step a tab shows, as far as the page names it. */
export interface TabStep { type: string; name?: string; eventName?: string }

export interface EditorControls {
  closeTab(id: string): void;
  /** Leaves the nodes for the code; does nothing when code is already shown. */
  showCode(): void;
}

/** The part of a Monaco editor the page uses. */
export interface CodeView {
  getPosition(): { lineNumber: number; column: number } | null;
  setPosition(position: { lineNumber: number; column: number }): void;
  revealLineInCenter(line: number): void;
  onDidChangeCursorPosition(listener: (event: { position: { lineNumber: number; column: number } }) => void): unknown;
  onDidDispose(listener: () => void): unknown;
}

export interface InstalledModule {
  name: string;
  shortName: string;
  version: string;
  description: string;
  functions: string[];
  /** The heading it stands under in Add Node. */
  category?: string;
  moduleMetadata?: { title?: string; summary?: string };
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
  /** `headerLeft` and `headerRight` stand in the editor's own header row. */
  customComponents: { fullCodeEditor: ReactNode; headerLeft?: ReactNode; headerRight?: ReactNode };
  /** The open tab: "main" or a step's key. With it the editor draws no tab strip. */
  activeTab: string;
  onUiStateChange(state: { tabs: EditorTab[]; activeTab: string }): void;
  controls?: Ref<EditorControls>;
  /** Where the page keeps each tab's view; `null` forgets it. */
  canvasViews?: { get(tab: ShownTab): CanvasView | undefined; keep(tab: ShownTab, view: CanvasView | null): void };
  /** The tabs that are open from the start. */
  initialUiState?: { tabs: (EditorTab & { nodeKey: string })[] };
  onFixInCode?(): void;
  initialSettings?: Partial<EditorSettings>;
  onSettingsChange(settings: EditorSettings): void;
  initialEditMode?: EditMode;
  onEditModeChange(mode: EditMode): void;
  installedModules: InstalledModule[];
  labels?: Record<string, string>;
  showDebugTab: boolean;
  hideFooter: boolean;
}>;

export const RobinPathEditor: ComponentType<{ value: string; onChange(value: string): void; onReady?(editor: CodeView): void; height?: string; readOnly?: boolean }>;
