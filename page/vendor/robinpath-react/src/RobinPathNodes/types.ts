import type React from "react";
import type { EditMode, RobinPathSettings } from "./atoms/settings";
import type { TemplatesProvider } from "./components/NodeEditor/components/templates";

/**
 * Represents a value argument in AST nodes (used in args arrays)
 */
interface ArgValue {
  type?: string;
  value?: unknown;
  name?: string;
  code?: string;
  elements?: ArgValue[];
  properties?: Record<string, ArgValue>;
  args?: ArgValue[];
  [key: string]: unknown;
}

interface RunLog {
  message: string;
  nodeKey?: string;
  /** Parent block key for log attribution */
  blockKey?: string;
  timestamp: number;
  source?: 'log' | 'say' | string;
}

interface ExecutionStep {
  nodeKey: string;
  variables: Record<string, any>;
  result: any;
  timestamp: number;
}

interface ASTNode {
  type: string;
  nodeKey?: string;
  lastValue?: unknown;

  // Common properties (optional to maintain flexibility)
  name?: string;
  body?: ASTNode[];
  parameters?: string[]; // For define nodes
  paramNames?: string[]; // Alias for parameters (used in some places)
  params?: string[]; // Another alias for parameters

  // Command/Assignment properties
  module?: string;
  args?: ArgValue[];
  rawArgs?: string;
  targetName?: string;
  targetPath?: Array<{ type: string; name?: string; index?: number }>;
  value?: unknown;
  command?: ASTNode;
  commandExpr?: ASTNode;
  exprValue?: unknown;
  literalValue?: unknown;
  literalValueType?: string;
  isLastValue?: boolean;
  isSet?: boolean;
  hasAs?: boolean;
  isImplicit?: boolean;
  into?: {
    targetName: string;
    targetPath?: Array<{ type: string; name?: string; index?: number }>;
  };

  // IfBlock properties
  condition?: unknown;
  conditionCommand?: ASTNode;
  conditionExpr?: unknown; // Parsed expression for display
  thenBranch?: ASTNode[];
  elseBranch?: ASTNode[];
  elseifBranches?: Array<{
    condition?: unknown;
    conditionCommand?: ASTNode;
    body: ASTNode[];
  }>;

  // ForLoop properties
  variable?: string;
  varName?: string; // Alias for variable (used in some places)
  iterator?: string; // Another alias for the loop variable
  iterable?: unknown;
  iterableCommand?: ASTNode;
  iterableExpr?: unknown; // Parsed expression for display

  // Together block properties
  blocks?: Array<{
    body: ASTNode[];
    title?: string;
  }>;

  // OnBlock properties
  eventName?: string;

  // Comment properties
  text?: string;
  isBlock?: boolean;

  // Prompt block / Think block properties
  rawText?: string;

  // Think block properties
  model?: string;
  outputType?: string;
  outputSchema?: string;
  stream?: boolean;
  tools?: string[];
  guard?: { type: string; values?: string[]; min?: number; max?: number; pattern?: string };
  observe?: string;
  fallback?: string;
  memory?: string;

  /** Code position — always present on nodes from core's getAST(), absent on UI-constructed nodes */
  codePos?: {
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  };
  // fullCodePos extends codePos to include preceding attached comments
  fullCodePos?: {
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  };
  lineNumber?: number;
  trailingBlankLines?: number;
  bodyPos?: { startRow: number; startCol: number; endRow: number; endCol: number };

  // Decorators
  decorators?: Array<{
    type: string;
    name: string;
    value?: string;
  }>;
  comments?: string[];
  inlineComment?: string;

  // Allow additional properties for flexibility
  [key: string]: unknown;
}

interface ZoomPanState {
  scale: number;
  positionX: number;
  positionY: number;
}

interface TabInfo {
  id: string;
  label: string;
  nodeKey: string;
  /**
   * Live AST reference. Optional because the persisted form (see
   * `tabsAtom`'s custom storage) drops it before serializing — the
   * AST-sync effect in `useTabManager` re-binds `node` on the next
   * render once the script's AST is available.
   */
  node?: ASTNode;
}

/**
 * Single payload for host-managed UI persistence. Aggregates the
 * UI-only state worth restoring across reloads (settings, tabs,
 * active tab, theme id). Data state (script source, AST, etc.) is
 * NOT included — the host already owns that.
 */
interface RobinPathUiState {
  settings: RobinPathSettings;
  tabs: TabInfo[];
  activeTab: string;
  themeId: string;
}

interface ProjectInfo {
  version?: string;
  title?: string;
  description?: string;
}

export interface CanvasView { x: number; y: number; zoom: number }

/** The open tab; "main" has no node. `nth`: which one of its name it is, from 0. */
export type ShownTab = Pick<TabInfo, "id" | "node"> & { nth?: number };

/** `null` forgets the view. */
export interface CanvasViews {
  get(tab: ShownTab): CanvasView | undefined;
  keep(tab: ShownTab, view: CanvasView | null): void;
}

interface RobinPathNodesProps {
  script?: string;
  project?: ProjectInfo;
  onChange?: (script: string, ast: ASTNode[]) => void;
  onNodeSelect?: (node: ASTNode | null) => void;
  selectedNode?: ASTNode | null;
  onScriptChange?: (script: string) => void;
  showEditor?: boolean;
  isLoading?: boolean;

  /**
   * When true, clicking "Run" will automatically switch to the Run View
   * to show execution results immediately.
   * @default false
   */
  showViewWhenRun?: boolean;

  /**
   * When true, the AST Navigator panel collapses into a floating icon
   * in the top-left corner that can be toggled to show/hide the navigator.
   * Useful for maximizing the graph area in embedded contexts.
   * @default false
   */
  floatingNavigator?: boolean;

  /**
   * When true, the Dev Tool panel (Result/Log/Variables tabs) is shown
   * by default when the component first loads.
   * @default false
   */
  showDevToolByDefault?: boolean;

  /**
   * Array of available node editor positions. When empty or not provided,
   * all positions are available: ["left", "bottom", "right", "floating", "mini"].
   * Use this to restrict which editor positions users can select.
   * @default []
   */
  availableNodeEditorPosition?: Array<"left" | "bottom" | "right" | "floating" | "mini">;

  /**
   * Default theme ID to use when no theme has been saved to localStorage
   * (i.e. no "robinpath-current-theme-id" key exists).
   * Must be a valid preset theme ID: "default", "light", "dark-blue", "green", "warm", "natural".
   * If a user has already selected a theme, this prop is ignored.
   * @default "default"
   */
  defaultTheme?: string;

  /**
   * Full theme override as CSS variable key-value pairs.
   * When provided, overrides the internal theme system entirely —
   * defaultTheme is ignored and the ThemeEditor is hidden.
   * Keys must be --robinpath-* CSS variable names.
   */
  theme?: Record<string, string>;

  /**
   * Monaco editor theme override. Accepts either a built-in theme name
   * (e.g. "vs-dark", "vs") or a custom theme definition object
   * ({ base, inherit, rules, colors }) that will be registered and applied.
   * When not provided, defaults to "vs-dark".
   */
  monacoTheme?: string | { base: 'vs' | 'vs-dark' | 'hc-black' | 'hc-light'; inherit: boolean; rules: Array<{ token: string; foreground?: string; background?: string; fontStyle?: string }>; colors: Record<string, string> };

  /**
   * Custom React components to render in specific slots.
   * Allows the consumer to inject UI into predefined locations.
   *
   * Available slots:
   * - `headerLeft`: Rendered at the left edge of the tab bar, before the run controls.
   * - `fullCodeEditor`: Replaces the entire graph/editor area when code mode is active.
   */
  customComponents?: {
    headerLeft?: React.ReactNode;
    fullCodeEditor?: React.ReactNode;
    /**
     * Content for the dev tool panel's `Form` tab. Supplying anything
     * truthy makes the Form tab visible alongside Result / Log /
     * Variables; supplying nothing keeps it hidden. Typically a
     * `<ScriptForm>` that the host wires up against
     * `rp.extractScriptManifest(script)`.
     */
    devToolFormTab?: React.ReactNode;
    /**
     * Extra controls rendered inline with the Edit | Result toggle in
     * the tab bar's right-hand chrome group. Hosts use this to add
     * additional view-toggle buttons (e.g. "Inputs") that sit visually
     * adjacent to Edit | Result without the library having to know
     * about them. Renders BEFORE the Edit | Result toggle so the new
     * surface reads left-to-right next to the existing options.
     *
     * @deprecated Prefer `viewModeExtraOption` so the extra button
     * lives INSIDE the same SegmentedToggle as Edit | Result and
     * shares its sliding-thumb chrome instead of rendering as a
     * sibling pill.
     */
    viewModeExtras?: React.ReactNode;
    [key: string]: React.ReactNode | undefined;
  };

  /**
   * When true, the `customComponents.headerRight` slot is not rendered
   * in the tab bar's right-hand chrome group. Hosts use `headerRight`
   * for an assistant trigger (e.g. RightPlace's "Robin AI" button); set
   * this to hide that button without tearing down the rest of the
   * host's header wiring. Default false (slot shown).
   */
  hideHeaderRight?: boolean;

  /**
   * Optional extra option injected at the start of the Edit | Result
   * SegmentedToggle in the chrome row. The option lives INSIDE the
   * existing toggle (same container, same sliding thumb) so the host's
   * button reads as a peer of Edit and Result, not a separate pill.
   *
   * Decoupled from `customComponents.viewModeExtras` (which renders a
   * sibling node) because most hosts that add an extra view button
   * want it visually integrated with Edit | Result, not adjacent.
   */
  /**
   * Script-level form manifest for the side panel's "Form" tab. When
   * the manifest contains any `@type` inputs, a Form tab is added to
   * the node editor's tab strip; clicking it renders the same
   * `<ScriptForm>` the host uses elsewhere. Hosts that don't pass a
   * manifest (or pass an empty one) won't see the tab.
   *
   * Pair with `formValues` + `onFormChange` so the host owns
   * persistence — typing in the side-panel Form tab feeds back
   * through the same values map used by the in-page Form view and
   * RunAutomationModal, keeping all three views consistent.
   */
  formManifest?: import("@robinpath/core").ScriptManifest | null;
  formValues?: Record<string, unknown>;
  onFormChange?: (values: Record<string, unknown>) => void;
  /** Opens host's "+ Create credential" UI. The pre-existing
   *  `listCredentials` prop (defined further below) is reused for the
   *  picker list — keeps a single source of truth for credential I/O. */
  onCreateCredential?: (typeFilter?: string) => Promise<{ slug: string; type: string; label?: string } | null>;

  viewModeExtraOption?: {
    /** Stable value used as the SegmentedToggle option key. */
    value: string;
    /** Visible label — string or icon + text. */
    label: React.ReactNode;
    /** Whether the host is currently showing this view. When true,
     *  the option renders as the active segment (sliding thumb) AND
     *  the library replaces its own canvas / dev-panel area with
     *  `content` below — same content well as Edit / Result, no
     *  overlay. The result-mode tabs strip in the chrome row is
     *  hidden in this state too, so the host's view doesn't read as
     *  "rendered on top of" Result/Log/Variables. */
    active: boolean;
    /** Click handler. The library does NOT manage state here — the
     *  host owns whether its view is showing. */
    onSelect: () => void;
    /** Fired when the user picks Edit / Result while this option
     *  was active. Without it the host's `active` flag stays `true`
     *  and the library would keep rendering the host's content even
     *  after the user "switched away." */
    onDeselect?: () => void;
    /** Tooltip + aria-label override. */
    title?: string;
    /** Body to render in place of the canvas / dev panel while this
     *  option is `active`. Required for the layout swap — without it
     *  the library leaves the canvas in place and just routes the
     *  toggle event so the host can react however it likes. */
    content?: React.ReactNode;
  };

  /**
   * When provided, the library mounts its own form-builder
   * (`<FormBuilder>`) in the Configure slot — replacing the manual
   * `viewModeExtraOption.content` wiring most hosts use today. The
   * host stays responsible for the storage layer (REST / file /
   * IndexedDB / …) by supplying `onSaveSource`; everything else
   * (parsing the `#<config:start>` JSON block, the side-by-side
   * sidebar + preview UI, dirty tracking, the General/Form section
   * nav) is owned by the library so every host gets the same
   * experience without re-implementing it.
   *
   * `formBuilder` and `viewModeExtraOption.content` are mutually
   * exclusive — when both are set, `formBuilder` wins. The slot is
   * kept around for hosts that inject something other than a
   * form-builder there (custom panels, debug overlays, …).
   */
  formBuilder?: {
    /**
     * Save the regenerated source to the host's storage layer. The
     * library calls this with the new source string; the host writes
     * it (REST PUT, fs.writeFile, etc.) and resolves on success or
     * rejects with an Error whose `.message` the user will see.
     */
    onSaveSource: (newSource: string) => Promise<void>;
    /**
     * Optional context — used for orphan-reference warnings only. A
     * negative id signals a file-backed automation (read-only).
     * Hosts can omit this for ad-hoc / unsaved scripts.
     */
    automationId?: number | null;
    /**
     * Force read-only regardless of `automationId`. Useful for
     * locked workspaces or plan-gated features.
     */
    isReadOnly?: boolean;
    /**
     * Optional controlled-active flag. When provided, the host owns
     * the "Configure tab is open" state — typically because the host
     * mirrors it into URL state (`?tab=configure`) for deep-linking.
     * When omitted, the library tracks the active state internally
     * via `useState` so the toggle just works in zero-config hosts.
     */
    active?: boolean;
    /**
     * Notification fired every time the user clicks the Configure
     * pill (or Edit / Result while Configure is active). Hosts wire
     * this to URL state. When the prop is provided without `active`,
     * it becomes notify-only — the library still owns state but lets
     * the host observe.
     */
    onActiveChange?: (active: boolean) => void;
  };

  /**
   * Callback that receives footer status info on every render.
   * When provided, the built-in footer bar is hidden and the consumer
   * is responsible for rendering the info externally.
   */
  onFooterInfo?: (info: FooterInfo) => void;

  /**
   * Hides the built-in footer bar entirely.
   * @default false
   */
  hideFooter?: boolean;

  /**
   * When provided, the footer content is portalled into this DOM element
   * instead of rendering inline. Useful for showing footer info in the
   * host app's global footer bar.
   */
  footerPortalTarget?: HTMLElement | null;

  /**
   * Controls whether the AST navigator panel is collapsed.
   * @deprecated Use `navigatorMode` instead.
   */
  navigatorCollapsed?: boolean;

  /**
   * @deprecated Use `onNavigatorModeChange` instead.
   */
  onNavigatorCollapsedChange?: (collapsed: boolean) => void;

  /**
   * Controls the navigator panel visibility: "show", "collapse" (strip), or "hide" (gone).
   * When provided, the mode is externally controlled (e.g. persisted in the host app's UI cache).
   */
  navigatorMode?: "show" | "collapse" | "hide";

  /**
   * Called when the user changes the navigator mode.
   * The host app should persist and feed back via `navigatorMode`.
   */
  onNavigatorModeChange?: (mode: "show" | "collapse" | "hide") => void;

  /**
   * Position and size of the floating node editor modal.
   * When provided, externally controlled (e.g. persisted in the host app's UI cache).
   */
  floatingEditorRect?: { x: number; y: number; width: number; height: number };

  /**
   * Called when the user drags or resizes the floating node editor modal.
   */
  onFloatingEditorRectChange?: (rect: { x: number; y: number; width: number; height: number }) => void;

  /**
   * Show a code-mode toggle button in the tab bar (left of the menu button).
   * @default false
   */
  showCodeToggle?: boolean;

  /**
   * Controls code mode. When true, `customComponents.fullCodeEditor` replaces
   * the entire graph area (navigator, node editor, dev tool panel).
   */
  codeMode?: boolean;

  /**
   * Called when the user clicks the code-mode toggle.
   */
  onCodeModeChange?: (codeMode: boolean) => void;

  /**
   * Initial edit mode seeded into the internal `editModeAtom` at mount.
   * Lets a host deep-link into the Result view (`"result"`) or any
   * other layout via URL params without needing full controlled state.
   * After mount, the user's tab-bar clicks become the source of truth
   * — the host should observe via `onEditModeChange`.
   */
  initialEditMode?: EditMode;

  /**
   * Called whenever the internal `editModeAtom` flips — typically from
   * the Edit / Result segmented toggle in the tab bar, or programmatic
   * flips after a Run completes. Hosts wire this to their URL state
   * (e.g. `?tab=result`) so the active tab is shareable / reload-safe.
   */
  onEditModeChange?: (mode: EditMode) => void;

  /**
   * Optional AI panel toggle button rendered next to the Code/Node toggle.
   * When provided, core-react renders the button so every host (WP, Tauri, …)
   * gets the same look; the host controls connection + visibility state and
   * reacts to clicks by showing/hiding its own `RobinPathChatHost`.
   */
  aiPanel?: {
    /** True when the host is connected to an AI backend. Governs label + color. */
    connected: boolean;
    /** True when the chat panel is currently visible (pressed state). */
    visible: boolean;
    /** Click handler — host toggles the chat panel. */
    onToggle: () => void;
    /** Label shown when connected. @default "Ask AI" */
    labelConnected?: string;
    /** Label shown when not connected. @default "Connect AI" */
    labelDisconnected?: string;
    /** Tooltip. @default "Ask AI to write RobinPath code" */
    title?: string;
  };

  /**
   * When this number changes (and is > 0), triggers a run.
   * Increment to trigger subsequent runs.
   */
  triggerRun?: number;

  /**
   * Initial settings to seed the internal Jotai store on mount.
   * Use this to restore previously persisted settings.
   */
  initialSettings?: Partial<RobinPathSettings>;

  /**
   * Called when any internal setting changes (editor placement, layout mode, etc.).
   * The host app should persist the settings and feed them back via `initialSettings`.
   */
  onSettingsChange?: (settings: RobinPathSettings) => void;

  /**
   * Called when the tab list changes — order, additions, or closures.
   * Host can persist this to restore the tab strip across reloads.
   * The full TabInfo array (including the bound `node` reference) is
   * passed; hosts that only need order should serialize `id`, `label`,
   * and `nodeKey` since `node` is a live AST reference.
   * @deprecated Prefer `onUiStateChange`, which delivers tabs +
   *             settings + theme + active tab in a single payload.
   */
  onTabsChange?: (tabs: TabInfo[]) => void;

  /**
   * The host shows the tabs: the strip is not drawn, and this names the open
   * one ("main" or a block's nodeKey, opened when it has no tab yet). The host
   * follows `onUiStateChange` for the tabs and for a change made in here.
   */
  activeTab?: string;
  /** Where the host keeps the panning and zoom of each tab's canvas. */
  canvasViews?: CanvasViews;
  /** "Fix in Code" beside a script that cannot be read; without it the code is shown. */
  onFixInCode?: () => void;
  /** What the host can ask for besides the open tab. */
  controls?: import("react").Ref<{ closeTab(id: string): void; showCode(): void }>;

  /**
   * Snapshot of the host-restorable UI state. When this prop is
   * provided, RobinPathNodes seeds its internal atoms from it on
   * mount — replacing the inner `atomWithStorage` rehydration so
   * the host has authoritative ownership of persistence.
   */
  initialUiState?: Partial<RobinPathUiState>;

  /**
   * Called whenever any host-restorable UI state changes (settings,
   * tabs, active tab, theme id, …). One callback covers everything;
   * hosts can persist a single blob keyed however they want and
   * feed it back through `initialUiState` on the next mount.
   *
   * Centralizing the channel removes the scatter of separate
   * `onSettingsChange` / `onTabsChange` writes that previously each
   * had their own localStorage key.
   */
  onUiStateChange?: (state: RobinPathUiState) => void;

  // ── Remote execution & module search ─────────────────────────────────

  /**
   * Called when the user triggers a search for RobinPath modules
   * (e.g. from a module picker or autocomplete). The host app should
   * call its backend (e.g. Tauri command) to search and return results.
   */
  onSearchModule?: (query: string) => Promise<SearchedModule[]>;

  /**
   * List of modules previously fetched via `onSearchModule`.
   * Rendered in the module browser / autocomplete panel.
   */
  searchedModules?: SearchedModule[];

  /**
   * Called when the user triggers remote execution of the current script.
   * The host app should call its backend (e.g. Tauri command) and return
   * the execution result.
   */
  onRemoteExecution?: (script: string) => Promise<RemoteExecutionResult>;

  /**
   * Optional resolver that turns a runtime error message into a one-click
   * action surfaced next to the error in the Errors tab. The host knows
   * its own admin URLs (WP `?page=robinpath-wp-settings#ai-providers`,
   * Tauri `app://settings/ai-providers`, …) so it owns the routing —
   * core-react just renders whatever `{ label, href }` is returned.
   * Return `undefined` to fall through with no link.
   */
  resolveErrorAction?: (message: string) => { label: string; href: string } | undefined;

  /**
   * Called when the user stops script execution.
   * The host app should cancel the running backend process.
   */
  onStopExecution?: () => void;

  /**
   * Subscribe to real-time block execution events from the host backend.
   * Called once on mount. Returns a cleanup function to unsubscribe.
   * The handler receives BlockEvent objects for per-node progress visualization.
   */
  onSubscribeBlockEvents?: (handler: (event: BlockEvent) => void) => (() => void);

  /**
   * Locally installed modules (from ~/.robinpath/modules/) with their
   * function metadata. When provided, these are used for autocomplete,
   * the module browser, and the node editor.
   *
   * Typically loaded via `robinpath info --json` on the backend.
   */
  installedModules?: InstalledModuleInfo[];

  // ── Add Node picker customization ────────────────────────────────────
  // All four props are optional. Together they let any host (WP admin,
  // Tauri desktop, headless API frontend, …) fully customize the picker
  // without patching core-react.

  /**
   * Category registry — controls how module categories render in the
   * picker: display title, ordering, default expansion. Modules whose
   * category is not in the registry fall through to the "uncategorized"
   * bucket (labelled via `labels.uncategorized`).
   */
  categoryRegistry?: CategoryRegistry;

  /**
   * Label overrides for every user-visible string in the Add Node
   * picker. Host supplies only the strings it wants to change (i18n,
   * rebranding). Missing strings fall back to English defaults.
   */
  labels?: AddNodeLabels;

  /**
   * Per-method capability check. Called while rendering each method row
   * in the picker. Returning `{ allowed: false, reason }` (or `false`)
   * dims the row and surfaces `reason` on hover. Use this to gate
   * methods by the current user's permissions.
   */
  canUseMethod?: CapabilityCheck;

  /**
   * Fields on a function's metadata included in the fuzzy search.
   * Defaults to `['name', 'description']`. Hosts with rich metadata can
   * extend to `['name', 'title', 'summary', 'description', 'tags',
   * 'keywords']` for broader search coverage.
   */
  searchableFunctionFields?: SearchableFunctionField[];

  /**
   * Host-supplied per-module icon renderer. Called for every module
   * rendered in the picker. Return a React node (icon / emoji / image)
   * or `undefined` to fall back to the built-in default. Lets each host
   * use its native icon system (dashicons on WP, lucide on Tauri, …).
   */
  renderModuleIcon?: RenderModuleIcon;

  /**
   * Whether to show the Debug tab in the node editor. Off by default —
   * production hosts shouldn't expose internal debug state to end
   * users. Set true for dev builds / admin-only surfaces.
   */
  showDebugTab?: boolean;

  // ── CLI-based operations ──────────────────────────────────────────────

  /**
   * Parse a script into AST nodes via the CLI backend.
   * The host app should call its backend (e.g. Tauri `cmd_rp_parse_ast`)
   * and return the parsed AST.
   */
  onParseAST?: (script: string) => Promise<ASTNode[]>;

  /**
   * Format/reconstruct a script via the CLI backend.
   * The host app should call the CLI's /v1/fmt endpoint.
   */
  onFormatScript?: (script: string) => Promise<string>;

  /**
   * Apply an AST back to a script via the host's `ASTToCodeConverter`
   * (`rp.updateCodeFromAST(script, ast)`). Used for canonical decorator
   * writeback (e.g. `@pos` after drag, `@title`/`@desc` from the editor)
   * so we don't reinvent line-splicing in the React layer.
   */
  onAstToCode?: (script: string, ast: ASTNode[]) => Promise<string>;

  /**
   * List credentials available to this user/workspace, for autocomplete
   * hints on node-panel inputs that look like credential slug references
   * (e.g. a `set $SLACK_CRED as "…"` input). The host app should hit its
   * credential vault (e.g. WP `/credentials` backed by the built-in
   * credential module) and return slug + type + label metadata only —
   * never secret values. Filtering is optional; the caller may pass a
   * type slug to narrow results.
   */
  listCredentials?: (typeSlug?: string) => Promise<Array<{ slug: string; type: string; label: string }>>;
  /**
   * Preloaded credential metadata — slug + type + label only (no secrets).
   * When provided, the node editor reads from this array directly and
   * does NOT call `listCredentials`. Preferred: hosts should pass a
   * SWR/TanStack-Query-backed list here so any mutation (create/delete)
   * propagates to the node editor automatically.
   */
  credentialHints?: Array<{ slug: string; type: string; label: string }>;
  /** True while the host is still fetching the initial credential list. */
  credentialHintsLoading?: boolean;

  /**
   * Host-supplied transport for the Add Node "Templates" tab.
   *
   * The host returns a {@link TemplatesProvider} that already knows
   * how to fetch the catalog and provision an automation from a
   * template + collected inputs. Pre-filtering by readiness is the
   * HOST's job — the picker trusts every returned row is installable.
   *
   * Omit this prop to hide the Templates tab entirely (the picker
   * falls back to a single "Modules" view). Useful for hosts like
   * the Tauri desktop app that don't have a template catalog wired
   * up yet.
   */
  templatesProvider?: TemplatesProvider;

  /**
   * Called with the resolved DSL when the user installs a template from
   * inside the Add Node panel.
   *
   * When BOTH this and `templatesProvider.resolve` are supplied, the
   * confirm panel inserts the template's body into the currently-edited
   * script instead of redirecting to a new automation. The host is
   * responsible for whatever splicing semantics it wants (append at end,
   * inject at cursor, etc.) and for triggering its own save flow.
   *
   * Leave undefined to keep today's `use()` + full-page-navigate flow,
   * which is what the standalone Templates page and hosts without an
   * active script buffer want.
   */
  onInsertCode?: (code: string) => void;
}

/** UI input type hint from core's ParameterMetadata.formInputType */
type FormInputType = 'text' | 'number' | 'textarea' | 'select' | 'checkbox' | 'radio' | 'date' | 'datetime' | 'file' | 'json' | 'code' | 'varname';

/** Data type from core's DataType union */
type DataType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null' | 'any';

/** Semantic verb for a function — drives UI colour and iconography */
type FunctionAction = 'read' | 'write' | 'delete' | 'query' | 'upload' | 'stream' | string;

/** Side-effect tags a host can use to warn users (e.g. destructive ops) */
type SideEffectTag = 'reads_db' | 'writes_db' | 'deletes_db' | 'sends_email' | 'makes_http_call' | 'charges_money' | 'modifies_filesystem' | string;

interface FunctionExample {
  title?: string;
  description?: string;
  code: string;
  language?: string;
}

/** Rich per-function metadata. Every field is optional so modules only
 *  declare what they need; the picker renders whatever is present. */
interface RichFunctionMetadata {
  title?: string;
  summary?: string;
  description?: string;
  group?: string;
  action?: FunctionAction;
  icon?: string;
  capability?: string;
  requires?: string[];
  sideEffects?: SideEffectTag[];
  idempotent?: boolean;
  experimental?: boolean;
  deprecated?: boolean;
  replacedBy?: string;
  since?: string;
  tags?: string[];
  keywords?: string[];
  docsUrl?: string;
  parameters?: Array<{
    name: string;
    title?: string;
    type?: string;
    dataType?: DataType;
    description?: string;
    required?: boolean;
    default?: unknown;
    defaultValue?: unknown;
    placeholder?: string;
    group?: string;
    order?: number;
    advanced?: boolean;
    allowExpression?: boolean;
    acceptsTypes?: string[];
    /** UI hint for rendering smart forms in the node editor */
    formInputType?: FormInputType;
    /** Allowed type values (for validation) */
    allowedTypes?: string[];
    /** Enum-style choice list (PHP getFunctionMetadata uses this name) */
    choices?: Array<string | number | { value: unknown; label?: string; description?: string }>;
    options?: Array<{ value: unknown; label?: string; description?: string }>;
    multiple?: boolean;
    resource?: { type: string; listFn?: string; modes?: string[]; searchable?: boolean };
    validation?: { minLength?: number; maxLength?: number; min?: number; max?: number; pattern?: string };
    showWhen?: Record<string, unknown>;
    language?: string;
    rows?: number;
    /** Child parameter definition (for variadic arguments) */
    children?: {
      name: string;
      type?: string;
      dataType?: DataType;
      description?: string;
    };
    [key: string]: unknown;
  }>;
  returnType?: string;
  returnDescription?: string;
  returnSchema?: Record<string, unknown>;
  errors?: Record<string, string>;
  example?: string;
  examples?: FunctionExample[];
  [key: string]: unknown;
}

interface OperationGroup {
  title?: string;
  description?: string;
  order?: number;
}

/** Rich module-level metadata. Hosts provide whichever fields they have. */
interface RichModuleMetadata {
  slug?: string;
  title?: string;
  summary?: string;
  description?: string;
  category?: string;
  icon?: string;
  color?: string;
  version?: string;
  docsUrl?: string;
  status?: 'stable' | 'beta' | 'experimental' | string;
  requires?: string[];
  requiresAny?: boolean;
  minWpVersion?: string;
  minPhpVersion?: string;
  credentialsType?: string | null;
  operationGroups?: Record<string, OperationGroup>;
  [key: string]: unknown;
}

interface InstalledModuleInfo {
  /** Full package name, e.g. "@robinpath/csv" */
  name: string;
  /** Short module name used in scripts, e.g. "csv" */
  shortName: string;
  version: string;
  description?: string;
  /** Function names (without module prefix), e.g. ["parse", "stringify"] */
  functions: string[];
  /** Module-level metadata from core */
  author?: string;
  category?: string;
  docUrl?: string;
  /** Optional rich module metadata — used by the picker for icon, color,
   *  operationGroups, status, etc. Hosts that have it should pass it
   *  through; hosts without it still work (fields default gracefully). */
  moduleMetadata?: RichModuleMetadata;
  /** Keyed by "module.function" or by bare function name, e.g. "csv.parse". */
  functionMetadata?: Record<string, RichFunctionMetadata>;
}

/** Describes how a category should render in the Add Node picker. */
interface CategoryDescriptor {
  /** Human-readable title (defaults to the category key capitalized). */
  title?: string;
  /** Sort order within the picker (lower = higher up). */
  order?: number;
  /** Whether the category is expanded by default. */
  defaultExpanded?: boolean;
  /** Optional short description shown under the title. */
  description?: string;
  /** Optional icon (lucide name or URL) shown next to the title. */
  icon?: string;
  /** Optional accent colour for headers / module chips. */
  color?: string;
}

/** Map from a module's `category` string to its presentation descriptor. */
type CategoryRegistry = Record<string, CategoryDescriptor>;

/** Every user-visible string in the Add Node picker. All optional — when
 *  omitted, the picker falls back to its default English strings. Hosts
 *  pass only the strings they want to override (i18n, rebranding). */
interface AddNodeLabels {
  title?: string;
  searchPlaceholder?: string;
  recentlyUsed?: string;
  backToModules?: string;
  backToMethods?: string;
  addButton?: string;
  noResults?: string;
  uncategorized?: string;
  loadingMetadata?: string;
  matchedMethods?: string;
  matchedModules?: string;
  selectMethodTitle?: (moduleName: string) => string;
  addMethodTitle?: (methodName: string) => string;
}

/** Outcome of a host-supplied capability check for a (module, method) pair. */
interface CapabilityResult {
  allowed: boolean;
  /** Human-readable reason shown on hover when `allowed` is false. */
  reason?: string;
}

type CapabilityCheck = (args: {
  moduleName: string;
  methodName: string;
  metadata?: RichFunctionMetadata;
}) => boolean | CapabilityResult;

/** Which fields on a function's metadata are included in fuzzy search. */
type SearchableFunctionField = 'name' | 'title' | 'summary' | 'description' | 'tags' | 'keywords';

/** Slim descriptor of a module for the icon callback. Deliberately
 *  narrow — hosts only need to know which module they're rendering for. */
interface ModuleIconContext {
  shortName: string;
  name: string;
  category?: string;
  icon?: string;
  color?: string;
}

/** Host-supplied icon renderer. Returning `undefined`/`null` falls back
 *  to the built-in default (a neutral package glyph). Lets hosts map
 *  module names to their own icon set (dashicons, lucide, custom svgs). */
type RenderModuleIcon = (context: ModuleIconContext) => React.ReactNode | null | undefined;

interface FooterInfo {
  version: string;
  layoutMode: string;
  panX: number;
  panY: number;
  scale: number;
  isEditorFocused: boolean;
  isRunning: boolean;
  hoveredConnection: { from: string; to: string } | null;
  projectTitle?: string;
}

interface SearchedModule {
  name: string;
  version?: string;
  description?: string;
  functions?: string[];
}

interface RemoteExecutionResult {
  ok: boolean;
  output?: string;
  error?: string;
  duration?: number;
}

/** Block lifecycle event from the engine's stepped execution */
interface BlockEvent {
  nodeKey: string;
  type: 'block' | 'branch' | 'loop' | 'parallel' | 'call' | 'event';
  index: number;
  total: number;
  description: string | null;
  status: 'start' | 'complete' | 'error' | 'iteration' | 'branch_taken' | 'branch_skipped' | 'paused' | 'cancelled' | 'progress';
  timestamp: number;
  durationMs?: number;
  result?: unknown;
  error?: string;
  logs?: string[];
  steps?: Array<{ nodeKey: string; result: unknown }>;
  variables?: Record<string, unknown>;
  branch?: string;
  iteration?: number;
  iterationTotal?: number;
  progressCurrent?: number;
  progressTotal?: number;
  progressMessage?: string;
  parallelCount?: number;
  parallelIndex?: number;
  functionName?: string;
  eventName?: string;
  executionId?: string;
  blockKey?: string;
}

export type {
  ASTNode,
  ArgValue,
  ZoomPanState,
  TabInfo,
  RobinPathUiState,
  RobinPathNodesProps,
  ProjectInfo,
  RunLog,
  ExecutionStep,
  FooterInfo,
  SearchedModule,
  RemoteExecutionResult,
  InstalledModuleInfo,
  BlockEvent,
  RichFunctionMetadata,
  RichModuleMetadata,
  OperationGroup,
  FunctionExample,
  FunctionAction,
  SideEffectTag,
  CategoryDescriptor,
  CategoryRegistry,
  AddNodeLabels,
  CapabilityCheck,
  CapabilityResult,
  SearchableFunctionField,
  ModuleIconContext,
  RenderModuleIcon,
};
