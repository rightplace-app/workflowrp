import React, { useEffect, useState } from "react";
import { VscPackage, VscSearch, VscClose, VscChevronRight } from "react-icons/vsc";
import { IoIosArrowDown, IoIosArrowForward } from "react-icons/io";
import type { ASTNode, AddNodeLabels, CategoryRegistry, CapabilityCheck } from "../../../types";
import type { PlacementType } from "../../../atoms";
import { NodeEditorHeader } from "./NodeEditorHeader";
import { NodeEditorTabs } from "./NodeEditorTabs";
import { NodeForm } from "../../NodeForm";
import { useRobinPathOpsSafe } from "../../../contexts/RobinPathOpsContext";
import type { TabType } from "../types";
import { TemplatesBrowse } from "./TemplatesBrowse";
import { TemplateConfirmPanel } from "./TemplateConfirmPanel";
import type { Template } from "./templates";

// Local-to-AddNode tab union. Distinct from the broader `TabType` used
// for the docked Configure / Result / Info / Debug strip — Add Node
// only ever toggles between browsing modules and browsing templates.
type AddModeTab = "modules" | "templates";

// ── Module row shape enriched by useNodeEditorAddMode ───────────────
interface ModuleInfo {
  name: string;
  description?: string;
  category?: string;
  icon?: string;
  color?: string;
  title?: string;
  summary?: string;
  status?: string;
}

// ── Method row shape enriched by useNodeEditorAddMode ───────────────
interface MethodInfo {
  name: string;
  params?: string;
  fullName?: string;
  moduleName?: string;
  description?: string;
  summary?: string;
  title?: string;
  action?: string;
  icon?: string;
  sideEffects?: string[];
  capability?: string;
  deprecated?: boolean;
  experimental?: boolean;
}

interface RecentNodeItem {
  nodeType: string;
}

interface SearchResults {
  methods: MethodInfo[];
  modules: ModuleInfo[];
}

interface AddModePanelProps {
  placement: PlacementType;
  onSettingChange: (update: Record<string, unknown>) => void;
  onClose: () => void;

  addModules: ModuleInfo[];
  selectedModule: string | null;
  setSelectedModule: (module: string | null) => void;
  moduleMethods: MethodInfo[];
  selectedMethod: string | null;
  setSelectedMethod: (method: string | null) => void;
  methodMetadata: { functionMetadata?: unknown; [key: string]: unknown } | null;

  addFormValues: Record<string, unknown>;
  setAddFormValues: (values: Record<string, unknown>) => void;

  searchTerm: string;
  setSearchTerm: (term: string) => void;
  searchResults: SearchResults;

  groupedModules: Record<string, ModuleInfo[]>;
  scoredRecentlyUsedNodes: RecentNodeItem[];
  expandedCategories: Record<string, boolean>;
  setExpandedCategories: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;

  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;

  script?: string;
  onScriptChange?: (script: string) => void;
  onNodeSelect?: (selection: { node: ASTNode; key: string }) => void;
  fullAst?: ASTNode[];
  ast?: ASTNode[];

  handleAddNode: () => void;
  /** Why the step could not be added. */
  error?: string | null;

  availableNodeEditorPosition?: Array<"left" | "bottom" | "right" | "floating" | "mini">;

  /** Preview of the node-to-be-added rendered as a single-line code
   *  snippet. Shown in the Code tab so users see what will be inserted
   *  without needing to read the surrounding script. */
  previewNodeCode?: string;
}

// ── Label defaults ──────────────────────────────────────────────────
// Every user-visible string in the picker is routed through this map so
// hosts can translate/rename via the `labels` prop on RobinPathNodes.
function resolveLabels(overrides?: AddNodeLabels) {
  return {
    title: overrides?.title ?? "Add Node",
    searchPlaceholder: overrides?.searchPlaceholder ?? "Search modules & methods...",
    recentlyUsed: overrides?.recentlyUsed ?? "Recently Used",
    backToModules: overrides?.backToModules ?? "Back to modules",
    backToMethods: overrides?.backToMethods ?? "Back to methods",
    addButton: overrides?.addButton ?? "Add Node",
    noResults: overrides?.noResults ?? "No matches",
    uncategorized: overrides?.uncategorized ?? "Other",
    loadingMetadata: overrides?.loadingMetadata ?? "Loading metadata...",
    matchedMethods: overrides?.matchedMethods ?? "Matched Methods",
    matchedModules: overrides?.matchedModules ?? "Matched Modules",
    // Default: use just the module title. Keeps headers short and
    // avoids the debug-looking "Select Method (form)" format.
    selectMethodTitle: overrides?.selectMethodTitle ?? ((m: string) => m),
    addMethodTitle: overrides?.addMethodTitle ?? ((m: string) => `Add ${m}`),
  };
}

// ── Category title resolver (from optional registry) ────────────────
function getCategoryTitle(key: string, registry?: CategoryRegistry): string {
  const desc = registry?.[key];
  if (desc?.title) return desc.title;
  return key;
}

// ── Substring highlight ─────────────────────────────────────────────
// Wraps the matched portion of `text` in a <mark> so users can see
// exactly why a row showed up for their query. Case-insensitive,
// first-match only (good enough for short labels like "getObjectTerms").
function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query || !text) return text;
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rp-add-row__highlight">{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length)}
    </>
  );
}

// ── Capability check helper — normalises the host callback return ──
function evaluateCapability(
  fn: CapabilityCheck | undefined,
  moduleName: string,
  methodName: string,
  metadata: MethodInfo,
): { allowed: boolean; reason?: string } {
  if (!fn) return { allowed: true };
  const result = fn({ moduleName, methodName, metadata: metadata as never });
  if (typeof result === "boolean") return { allowed: result };
  return result;
}

// ── Side-effect iconography ─────────────────────────────────────────
// Compact two-letter glyphs with a humanised `title` so users get a
// real explanation on hover instead of "reads_db".
const SIDE_EFFECT_LABEL: Record<string, string> = {
  reads_db: "DB",
  writes_db: "DB",
  deletes_db: "DB",
  sends_email: "@",
  makes_http_call: "↗",
  charges_money: "$",
  modifies_filesystem: "FS",
};
const SIDE_EFFECT_TOOLTIP: Record<string, string> = {
  reads_db: "Reads from the database",
  writes_db: "Writes to the database",
  deletes_db: "Deletes from the database",
  sends_email: "Sends email",
  makes_http_call: "Makes an outbound HTTP request",
  charges_money: "May charge money",
  modifies_filesystem: "Modifies the filesystem",
};

/** Side effects that are already implied by the action badge.
 *  Filtering these prevents the noisy "READ • DB" duplication. */
const ACTION_IMPLIES_SIDE_EFFECT: Record<string, string[]> = {
  read: ["reads_db"],
  write: ["writes_db"],
  delete: ["deletes_db", "writes_db"],
  query: ["reads_db"],
};

// ── Action badge colors (semantic) ──────────────────────────────────
const ACTION_CLASS: Record<string, string> = {
  read: "comp-rp-add__action comp-rp-add__action--read",
  write: "comp-rp-add__action comp-rp-add__action--write",
  delete: "comp-rp-add__action comp-rp-add__action--delete",
  query: "comp-rp-add__action comp-rp-add__action--query",
  upload: "comp-rp-add__action comp-rp-add__action--upload",
  stream: "comp-rp-add__action comp-rp-add__action--stream",
};

export function AddModePanel({
  placement,
  onSettingChange,
  onClose,
  addModules,
  selectedModule,
  setSelectedModule,
  moduleMethods,
  selectedMethod,
  setSelectedMethod,
  methodMetadata,
  addFormValues,
  setAddFormValues,
  searchTerm,
  setSearchTerm,
  searchResults,
  groupedModules,
  scoredRecentlyUsedNodes,
  expandedCategories,
  setExpandedCategories,
  activeTab,
  setActiveTab,
  script,
  onScriptChange,
  onNodeSelect,
  fullAst,
  ast,
  handleAddNode,
  error,
  availableNodeEditorPosition = [],
  previewNodeCode,
}: AddModePanelProps) {
  // Pull host customization from the RobinPathOps context (seeded by
  // RobinPathNodesProps). `useRobinPathOpsSafe` returns null if the
  // panel is mounted outside the provider — we render with defaults
  // in that edge case.
  const ops = useRobinPathOpsSafe();
  const labels = resolveLabels(ops?.labels);
  const categoryRegistry = ops?.categoryRegistry;
  const canUseMethod = ops?.canUseMethod;
  const hostRenderIcon = ops?.renderModuleIcon;
  const templatesProvider = ops?.templatesProvider;

  // Local tab state — distinct from the editor's TabType. We only flip
  // between browsing modules and browsing templates; the host's TabType
  // is reserved for the docked Configure / Result panel and forced to
  // "configure" while Add Node is open (see effect below).
  const [addModeTab, setAddModeTab] = useState<AddModeTab>("modules");

  // Selected template (when user clicked a card and the confirm panel
  // is being shown). Null when on the list view.
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);

  // Drop back to the module browse view if the host's templates
  // provider becomes unavailable mid-session (e.g. WP plugin downgrade).
  // Without this guard the Templates tab would render an empty pane.
  useEffect(() => {
    if (!templatesProvider && addModeTab === "templates") {
      setAddModeTab("modules");
      setSelectedTemplate(null);
    }
  }, [templatesProvider, addModeTab]);

  // Safety: in Add Node mode only Configure + Code are exposed. If
  // activeTab is on a tab we no longer render (Comment/Info/Debug —
  // user was on one of those before opening Add Node), snap back to
  // Configure so the panel never renders an empty body.
  useEffect(() => {
    if (activeTab !== "configure") {
      setActiveTab("configure");
    }
  }, [activeTab, setActiveTab]);

  const selectedModuleInfo = addModules.find((m) => m.name === selectedModule);

  // Icon resolver — accepts either a full ModuleInfo or a bare
  // shortName. Lets the Recently Used row render the SAME icon as the
  // browse view, even when addModules is briefly empty on first paint.
  const renderModuleIconByName = (shortName: string, mod?: ModuleInfo) => {
    if (hostRenderIcon) {
      const rendered = hostRenderIcon({
        shortName,
        name: mod?.name ?? shortName,
        category: mod?.category,
        icon: mod?.icon,
        color: mod?.color,
      });
      if (rendered) return rendered;
    }
    if (mod?.icon && mod.icon.startsWith("http")) {
      return <img src={mod.icon} alt="" />;
    }
    return <VscPackage />;
  };

  const renderModuleIcon = (mod: ModuleInfo) => renderModuleIconByName(mod.name, mod);

  // Method row — same list anatomy as a module row, but with the
  // module owner / icon suppressed when `moduleName` is non-null
  // (i.e. we're drilled into a single module and context is already
  // in the header). Mixed search results (moduleName === null)
  // keep the module icon + owner tag so users see which module
  // each result belongs to.
  const renderMethodRow = (method: MethodInfo, moduleName: string | null) => {
    const modName = moduleName ?? method.moduleName ?? "";
    const cap = evaluateCapability(canUseMethod, modName, method.name, method);
    const displayTitle = method.title ?? method.name;
    const descText = method.summary ?? method.description;
    const mod = addModules.find((m) => m.name === modName);
    const isDrilldown = moduleName !== null;

    const rowClasses = [
      "rp-add-row",
      "rp-add-row--method",
      isDrilldown && "rp-add-row--no-icon",
      !cap.allowed && "rp-add-row--disabled",
      method.deprecated && "rp-add-row--deprecated",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <button
        key={method.fullName ?? `${modName}.${method.name}`}
        type="button"
        className={rowClasses}
        title={!cap.allowed ? cap.reason : undefined}
        onClick={() => {
          if (!cap.allowed) return;
          if (moduleName === null && method.moduleName) {
            setSelectedModule(method.moduleName);
          }
          setSelectedMethod(method.name);
          setSearchTerm("");
        }}
      >
        {!isDrilldown && (
          <span className="rp-add-row__icon">
            {renderModuleIconByName(modName, mod)}
          </span>
        )}
        <span className="rp-add-row__body">
          <span className="rp-add-row__title">
            <span className="rp-add-row__title-text">
              {highlightMatch(displayTitle, searchTerm)}
            </span>
            {method.action && ACTION_CLASS[method.action] && (
              <span className={ACTION_CLASS[method.action]}>{method.action}</span>
            )}
            {method.experimental && (
              <span className="comp-rp-add-flag comp-rp-add-flag--experimental">beta</span>
            )}
            {method.deprecated && (
              <span className="comp-rp-add-flag comp-rp-add-flag--deprecated">deprecated</span>
            )}
            {!cap.allowed && (
              <span className="comp-rp-add-flag comp-rp-add-flag--locked">locked</span>
            )}
          </span>
          {(descText || (!isDrilldown && method.moduleName) || method.params) && (
            <span className="rp-add-row__desc">
              {!isDrilldown && method.moduleName && method.moduleName !== "core" && (
                <span className="rp-add-row__module-tag">{method.moduleName}</span>
              )}
              {descText ? (
                <span className="rp-add-row__desc-text">
                  {highlightMatch(descText, searchTerm)}
                </span>
              ) : method.params ? (
                // Fallback: show the method signature when no description
                // is available. Still more informative than a bare name.
                <span className="rp-add-row__desc-text rp-add-row__desc-text--params">
                  {method.params}
                </span>
              ) : null}
              {(() => {
                const implied = method.action ? ACTION_IMPLIES_SIDE_EFFECT[method.action] ?? [] : [];
                const visible = (method.sideEffects ?? []).filter((se) => !implied.includes(se));
                if (visible.length === 0) return null;
                return (
                  <span className="comp-rp-add__side-effects">
                    {visible.map((se) => (
                      <span
                        key={se}
                        className="comp-rp-add__side-effect-chip"
                        title={SIDE_EFFECT_TOOLTIP[se] ?? se}
                      >
                        {SIDE_EFFECT_LABEL[se] ?? se}
                      </span>
                    ))}
                  </span>
                );
              })()}
            </span>
          )}
        </span>
        <span className="rp-add-row__chevron">
          <VscChevronRight />
        </span>
      </button>
    );
  };

  // Module row — full-width list item. Icon (left, fixed) → title +
  // optional description (centre, flex 1) → chevron (right). Hover lights
  // the whole row. Identical layout in browse mode and search results so
  // the UX feels coherent across the picker.
  const renderModuleRow = (mod: ModuleInfo) => {
    const displayTitle = mod.title ?? mod.name;
    const descText = mod.summary ?? mod.description;
    return (
      <button
        key={mod.name}
        type="button"
        className="rp-add-row rp-add-row--module"
        onClick={() => {
          setSelectedModule(mod.name);
          setSearchTerm("");
        }}
      >
        <span className="rp-add-row__icon">{renderModuleIcon(mod)}</span>
        <span className="rp-add-row__body">
          <span className="rp-add-row__title">
            <span className="rp-add-row__title-text">
              {highlightMatch(displayTitle, searchTerm)}
            </span>
            {mod.status && mod.status !== "stable" && (
              <span className="comp-rp-add-flag comp-rp-add-flag--experimental">{mod.status}</span>
            )}
          </span>
          {descText && (
            <span className="rp-add-row__desc">
              {highlightMatch(descText, searchTerm)}
            </span>
          )}
        </span>
        <span className="rp-add-row__chevron">
          <VscChevronRight />
        </span>
      </button>
    );
  };

  // The steps of the language itself (`log`, `if`, …) stand in the list by
  // name, not behind a module row.
  const renderModuleRows = (mod: ModuleInfo): React.ReactNode[] => {
    if (mod.name !== "core") return [renderModuleRow(mod)];
    return (ops?.moduleLookup.getModuleInfo("core")?.methods ?? []).map((name) => {
      const meta = ops?.moduleLookup.getFunctionMetadata(`core.${name}`) as { title?: string; summary?: string } | null;
      return renderMethodRow({ name, moduleName: "core", params: "", title: meta?.title, summary: meta?.summary }, null);
    });
  };

  // Recent row — same layout as a module row, but with a method tag
  // shown after the module name (so the user sees "form · getSubmission"
  // at a glance).
  const renderRecentRow = (moduleName: string, methodName: string) => {
    const mod = addModules.find((m) => m.name === moduleName);
    return (
      <button
        key={`${moduleName}.${methodName}`}
        type="button"
        className="rp-add-row rp-add-row--recent"
        onClick={() => {
          setSelectedModule(moduleName);
          setSelectedMethod(methodName);
        }}
      >
        <span className="rp-add-row__icon">
          {renderModuleIconByName(moduleName, mod)}
        </span>
        <span className="rp-add-row__body">
          <span className="rp-add-row__title">{mod?.title ?? moduleName}</span>
          <span className="rp-add-row__recent-method">{methodName}</span>
        </span>
        <span className="rp-add-row__chevron">
          <VscChevronRight />
        </span>
      </button>
    );
  };

  // Header always reads "Add Node" so the user keeps the navigation
  // context. The current module / method is communicated via a
  // breadcrumb in the panel body, NOT by overwriting the title.
  const titleOverride = labels.title;
  const moduleDisplay = selectedModuleInfo?.title ?? selectedModule;
  const selectedMethodInfo = selectedMethod
    ? moduleMethods.find((m) => m.name === selectedMethod)
    : undefined;
  const methodDisplay = selectedMethodInfo?.title ?? selectedMethod;

  // Sticky top region: breadcrumb (when drilled in) above the search
  // input (when not on a method form). Both pin to the top of the
  // scrolling content so users can re-search or navigate up at any
  // scroll depth without having to scroll back.
  const showBreadcrumb = !!selectedModule;
  const showSearch = !(selectedModule && selectedMethod);

  const renderBreadcrumb = () => {
    if (!showBreadcrumb) return null;
    if (selectedMethod) {
      return (
        <div className="rp-add-breadcrumb">
          <button
            type="button"
            className="rp-add-breadcrumb__crumb rp-add-breadcrumb__crumb--link"
            onClick={() => setSelectedModule(null)}
          >
            Modules
          </button>
          <span className="rp-add-breadcrumb__sep">/</span>
          <button
            type="button"
            className="rp-add-breadcrumb__crumb rp-add-breadcrumb__crumb--link"
            onClick={() => setSelectedMethod(null)}
          >
            {moduleDisplay}
          </button>
          <span className="rp-add-breadcrumb__sep">/</span>
          <span className="rp-add-breadcrumb__crumb rp-add-breadcrumb__crumb--current">
            {methodDisplay}
          </span>
        </div>
      );
    }
    return (
      <div className="rp-add-breadcrumb">
        <button
          type="button"
          className="rp-add-breadcrumb__crumb rp-add-breadcrumb__crumb--link"
          onClick={() => setSelectedModule(null)}
        >
          Modules
        </button>
        <span className="rp-add-breadcrumb__sep">/</span>
        <span className="rp-add-breadcrumb__crumb rp-add-breadcrumb__crumb--current">
          {moduleDisplay}
        </span>
      </div>
    );
  };

  return (
    <div
      className={`panel-rp-node-editor placement-${placement}`}
      style={{ height: "100%", width: "100%" }}
    >
      <NodeEditorHeader
        selectedNode={null}
        nodeKey={null}
        metadata={null}
        placement={placement}
        onPlacementChange={onSettingChange}
        onClose={onClose}
        titleOverride={titleOverride}
        availableNodeEditorPosition={availableNodeEditorPosition}
        showPlacementControls={false}
      />

      <div className="panel-rp-node-editor__content">
        {/* Tab strip — only when the host provided a templates provider
            AND we're at the top of the browse tree (not drilled into a
            module/method form). Hidden mid-flow so it doesn't compete
            with the breadcrumb. */}
        {templatesProvider && !selectedModule && (
          <div className="rp-add-tabs">
            <button
              type="button"
              className={
                "rp-add-tabs__tab" +
                (addModeTab === "modules" ? " rp-add-tabs__tab--active" : "")
              }
              onClick={() => setAddModeTab("modules")}
            >
              Modules
            </button>
            <button
              type="button"
              className={
                "rp-add-tabs__tab" +
                (addModeTab === "templates" ? " rp-add-tabs__tab--active" : "")
              }
              onClick={() => {
                setAddModeTab("templates");
                setSelectedTemplate(null);
              }}
            >
              Templates
            </button>
          </div>
        )}

        {/* Module-browse sticky top — hidden when the Templates tab is
            active; templates have their own scoped search inside
            TemplatesBrowse so a global search would just be confusing. */}
        {addModeTab === "modules" && (showBreadcrumb || showSearch) && (
          <div className="panel-rp-node-editor__sticky-top">
            {renderBreadcrumb()}
            {showSearch && (
              <div className="panel-rp-node-editor__search-container">
                <VscSearch className="panel-rp-node-editor__search-icon" />
                <input
                  type="text"
                  placeholder={labels.searchPlaceholder}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="panel-rp-node-editor__search-input"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
                {searchTerm && (
                  <button
                    className="panel-rp-node-editor__search-clear"
                    onClick={() => setSearchTerm("")}
                  >
                    <VscClose />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Templates tab body — either the card list or the confirm
            panel for a selected template. Mounted only when both the
            tab is active and the host wired up a provider. */}
        {addModeTab === "templates" && templatesProvider && (
          selectedTemplate ? (
            <TemplateConfirmPanel
              template={selectedTemplate}
              templatesProvider={templatesProvider}
              onBack={() => setSelectedTemplate(null)}
            />
          ) : (
            <TemplatesBrowse
              templatesProvider={templatesProvider}
              onSelect={(tpl) => setSelectedTemplate(tpl)}
              templatesPageUrl={templatesProvider.templatesPageUrl}
            />
          )
        )}

        {addModeTab === "modules" && (searchTerm ? (
          <div className="panel-rp-node-editor__search-results">
            {searchResults.methods.length > 0 && (
              <div className="panel-rp-node-editor__search-section">
                <div className="panel-rp-node-editor__section-header">
                  {labels.matchedMethods}
                  <span className="panel-rp-node-editor__group-count">
                    {searchResults.methods.length}
                  </span>
                </div>
                <div className="rp-add-list">
                  {searchResults.methods.map((method) => renderMethodRow(method, null))}
                </div>
              </div>
            )}
            {searchResults.modules.length > 0 && (
              <div className="panel-rp-node-editor__search-section">
                <div className="panel-rp-node-editor__section-header">
                  {labels.matchedModules}
                  <span className="panel-rp-node-editor__group-count">
                    {searchResults.modules.length}
                  </span>
                </div>
                <div className="rp-add-list">{searchResults.modules.map(renderModuleRow)}</div>
              </div>
            )}
            {searchResults.methods.length === 0 && searchResults.modules.length === 0 && (
              <div className="panel-rp-node-editor__empty">{labels.noResults}</div>
            )}
          </div>
        ) : (
          <>
            {!selectedModule && (
              <div className="panel-rp-node-editor__groups">
                {/* Recently Used */}
                {scoredRecentlyUsedNodes.length > 0 && (
                  <div className="panel-rp-node-editor__group">
                    <div
                      className="panel-rp-node-editor__group-header"
                      onClick={() =>
                        setExpandedCategories((prev) => ({
                          ...prev,
                          [labels.recentlyUsed]: !prev[labels.recentlyUsed],
                        }))
                      }
                    >
                      <span className="panel-rp-node-editor__group-title">
                        {labels.recentlyUsed}
                        <span className="panel-rp-node-editor__group-count">
                          {scoredRecentlyUsedNodes.length}
                        </span>
                      </span>
                      <span className="panel-rp-node-editor__group-toggle">
                        {expandedCategories[labels.recentlyUsed] !== false ? (
                          <IoIosArrowDown />
                        ) : (
                          <IoIosArrowForward />
                        )}
                      </span>
                    </div>
                    {expandedCategories[labels.recentlyUsed] !== false && (
                      <div className="rp-add-list">
                        {scoredRecentlyUsedNodes.map((item) => {
                          const parts = item.nodeType.includes(".")
                            ? item.nodeType.split(".")
                            : ["core", item.nodeType];
                          const moduleName = parts[0];
                          const methodName = parts.slice(1).join(".");
                          return renderRecentRow(moduleName, methodName);
                        })}
                      </div>
                    )}
                  </div>
                )}
                {/* Registry-ordered module groups */}
                {Object.entries(groupedModules).map(([category, modules]) => {
                  const title = getCategoryTitle(category, categoryRegistry);
                  const description = categoryRegistry?.[category]?.description;
                  const rows = modules.flatMap(renderModuleRows);
                  const accentColor = categoryRegistry?.[category]?.color;
                  return (
                    <div key={category} className="panel-rp-node-editor__group">
                      <div
                        className="panel-rp-node-editor__group-header"
                        style={accentColor ? { borderLeft: `3px solid ${accentColor}` } : undefined}
                        onClick={() =>
                          setExpandedCategories((prev) => ({
                            ...prev,
                            [category]: !prev[category],
                          }))
                        }
                      >
                        <span className="panel-rp-node-editor__group-title">
                          {title}
                          <span className="panel-rp-node-editor__group-count">
                            {rows.length}
                          </span>
                        </span>
                        <span className="panel-rp-node-editor__group-toggle">
                          {expandedCategories[category] ? <IoIosArrowDown /> : <IoIosArrowForward />}
                        </span>
                      </div>
                      {description && expandedCategories[category] && (
                        <div className="comp-rp-add__category-desc">{description}</div>
                      )}
                      {expandedCategories[category] && (
                        <div className="rp-add-list">{rows}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {selectedModule && !selectedMethod && (
              <>
                {/* Breadcrumb is rendered in the sticky-top region above. */}
                <button
                  type="button"
                  className="rp-add-back-button"
                  onClick={() => setSelectedModule(null)}
                >
                  <VscChevronRight className="rp-add-back-button__arrow" />
                  <span>{labels.backToModules}</span>
                </button>
                {selectedModuleInfo?.summary || selectedModuleInfo?.description ? (
                  <p className="rp-add-module-subtitle">
                    {selectedModuleInfo.summary ?? selectedModuleInfo.description}
                  </p>
                ) : null}
                <div className="rp-add-list rp-add-list--methods">
                  {moduleMethods.map((method) => renderMethodRow(method, selectedModule))}
                </div>
              </>
            )}

            {selectedModule && selectedMethod && (
              <>
                {/* Breadcrumb is rendered in the sticky-top region above. */}
                <button
                  type="button"
                  className="rp-add-back-button"
                  onClick={() => setSelectedMethod(null)}
                >
                  <VscChevronRight className="rp-add-back-button__arrow" />
                  <span>{labels.backToMethods}</span>
                </button>
                <NodeEditorTabs
                  activeTab={activeTab}
                  onTabChange={setActiveTab}
                  showDebugTab={ops?.showDebugTab}
                  addMode
                />
                {activeTab === "configure" && (
                  <div
                    className="panel-rp-node-editor__section"
                    /* Extra top padding so the first form field doesn't
                       crowd the Configure tab underline. The shared
                       __section class only sets margin-bottom, which
                       leaves an uncomfortably tight gap between the
                       tab row and the "Condition *" label. */
                    style={{ paddingTop: "1rem" }}
                  >
                    {methodMetadata ? (
                      <NodeForm
                        metadata={methodMetadata}
                        node={null}
                        onChange={setAddFormValues}
                        ast={fullAst || ast}
                        script={script}
                      />
                    ) : (
                      <div className="panel-rp-node-editor__loading">{labels.loadingMetadata}</div>
                    )}
                  </div>
                )}
                {error && <div className="panel-rp-node-editor__error" role="alert">{error}</div>}
                <div className="panel-rp-node-editor__footer">
                  <button className="panel-rp-node-editor__button-primary" onClick={handleAddNode}>
                    {labels.addButton}
                  </button>
                </div>
              </>
            )}
          </>
        ))}
      </div>
    </div>
  );
}
