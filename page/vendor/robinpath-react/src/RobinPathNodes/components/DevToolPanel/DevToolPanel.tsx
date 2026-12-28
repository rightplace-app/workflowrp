import React from "react";
import { useAtomValue } from "jotai";
import {
  VscClearAll,
  VscJson,
  VscTable,
  VscCode,
  VscWarning,
} from "react-icons/vsc";
import { VariableTable } from "../VariableTable";
import { appErrorsAtom } from "../../atoms";
import type { DevToolTabType, ResultViewMode, EditorPlacementType } from "../../atoms";
import type { VariableUsage } from "../../utils/astUtils";

interface LogEntry {
  message: string;
  nodeKey?: string;
  timestamp: number;
  source?: string;
}

interface ExecutionStep {
  nodeKey: string;
  timestamp: number;
  result: any;
  variables?: Record<string, any>;
}

interface DisplayedVariable {
  name: string;
  description?: string;
  initialValue?: any;
  lastValue?: any;
  usages: VariableUsage;
}

interface DevToolPanelProps {
  // Tab state
  devToolTab: DevToolTabType;
  setDevToolTab: (tab: DevToolTabType) => void;

  // Filter state
  devToolSelectedNodeKey: string;
  setDevToolSelectedNodeKey: (key: string) => void;
  selectedNodeKey: string | null;

  // Result view mode
  resultViewMode: ResultViewMode;
  setResultViewMode: (mode: ResultViewMode) => void;

  // Log data
  filteredLogs: LogEntry[];
  setRunLogs: (logs: LogEntry[]) => void;

  // Variable data
  displayedVariables: DisplayedVariable[];

  // Execution data
  executionSteps: ExecutionStep[];

  // Actions
  panToNode: (nodeKey: string) => void;

  // Editor placement
  editorPlacement: EditorPlacementType;
  onSettingChange: (settings: { editorPlacement?: EditorPlacementType }) => void;

  /** Switch host into code-editor mode (Errors tab "Fix in Code" button). */
  onSwitchToCodeMode?: () => void;

  /**
   * Host-supplied content for the optional `Form` tab. When truthy,
   * a `Form` tab appears in the tab strip and renders this node when
   * active; when falsy, the tab is hidden and the persisted dev-tool
   * tab is auto-recovered to `log` (so a stale localStorage value of
   * `form` doesn't strand the user on an empty viewport).
   */
  formTabContent?: React.ReactNode;
}

const TAB_LABELS: Record<DevToolTabType, string> = {
  errors: "Errors",
  result: "Result",
  log: "Log",
  variable: "Variables",
  form: "Form",
};

/**
 * DevToolPanel - Renders the dev tool tabs, filters, and content.
 * This component handles the inner content of the dev tool panel.
 * The parent is responsible for the outer container and resize handles.
 */
export function DevToolPanel({
  devToolTab,
  setDevToolTab,
  devToolSelectedNodeKey,
  setDevToolSelectedNodeKey: _setDevToolSelectedNodeKey,
  selectedNodeKey: _selectedNodeKey,
  resultViewMode,
  setResultViewMode,
  filteredLogs,
  setRunLogs,
  displayedVariables,
  executionSteps,
  panToNode,
  editorPlacement,
  onSettingChange,
  onSwitchToCodeMode,
  formTabContent,
}: DevToolPanelProps) {
  void _setDevToolSelectedNodeKey;
  void _selectedNodeKey;
  const appErrors = useAtomValue(appErrorsAtom);
  // Post-drawer migration: the chrome no longer mirrors the dev-tool
  // tab strip (the "Configure | Edit | Result" group dropped its
  // Result option), so the panel always renders its own tabs now.
  // `hideOwnTabs` stays as a local const at `false` rather than
  // ripping out every `!hideOwnTabs && ...` gate inline — keeps the
  // diff small and easy to revert if the migration is rolled back.
  const hideOwnTabs = false;

  // Recover the user from a stale `form` tab when the host stops
  // providing content (e.g. they switched to a script with no `@type`
  // inputs). Without this, the panel would freeze on an empty Form
  // viewport with no way back except clicking another tab.
  React.useEffect(() => {
    if (devToolTab === "form" && !formTabContent) {
      setDevToolTab("log");
    }
    // `variable` is no longer a tab. Users who had it persisted in
    // localStorage before the removal would otherwise be stranded.
    if (devToolTab === "variable") {
      setDevToolTab("result");
    }
  }, [devToolTab, formTabContent, setDevToolTab]);

  return (
    <>
      <div className="comp-rp-dev-tool__main">
        {!hideOwnTabs && (
        <div className="comp-rp-dev-tool__tabs-container">
          <div className="comp-rp-dev-tool__tabs">
            {(["errors", "result", "log", "form"] as DevToolTabType[]).map((tab) => {
              // Hide Errors tab when there are no errors — keeps the bar
              // tight in the happy path; appears the moment something
              // surfaces (orphan decorator, parse failure, runtime error).
              if (tab === "errors" && appErrors.length === 0) return null;
              // Hide Form tab unless the host supplies content for it.
              if (tab === "form" && !formTabContent) return null;
              const isActive = devToolTab === tab;
              return (
                <button
                  key={tab}
                  className={`comp-rp-dev-tool__tab ${isActive ? "active" : ""} ${
                    tab === "errors" ? "comp-rp-dev-tool__tab--errors" : ""
                  }`}
                  onClick={() => setDevToolTab(tab)}
                >
                  {TAB_LABELS[tab]}
                  {tab === "errors" && appErrors.length > 0 && (
                    <span className="comp-rp-dev-tool__tab-badge">{appErrors.length}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="comp-rp-dev-tool__actions">
            {devToolTab === "log" && (
              <button
                className="comp-rp-dev-tool__tab comp-rp-dev-tool__clear-button"
                onClick={() => setRunLogs([])}
                title="Clear Logs"
              >
                <VscClearAll />
              </button>
            )}
            {/* Close button removed post-drawer migration: the panel
                is now always wrapped in a ResultDrawer whose own
                header has the close affordance. Keeping a second ×
                here was redundant + confusing (two close buttons in
                two stacked rows). */}
          </div>
        </div>
        )}

        {/* Result Utility Toolbar - only visible when result tab is selected */}
        {devToolTab === "result" && (
          <div className="comp-rp-dev-tool__result-toolbar">
            <div className="comp-rp-dev-tool__result-toolbar-left">
              <button
                className={`comp-rp-dev-tool__result-toolbar-btn ${resultViewMode === "raw" ? "active" : ""}`}
                onClick={() => setResultViewMode("raw")}
              >
                <VscCode /> Raw
              </button>
              <button
                className={`comp-rp-dev-tool__result-toolbar-btn ${resultViewMode === "json" ? "active" : ""}`}
                onClick={() => setResultViewMode("json")}
              >
                <VscJson /> JSON
              </button>
              <button
                className={`comp-rp-dev-tool__result-toolbar-btn ${resultViewMode === "table" ? "active" : ""}`}
                onClick={() => setResultViewMode("table")}
              >
                <VscTable /> Table
              </button>
            </div>
          </div>
        )}

        <div className="comp-rp-dev-tool__content">
          {/* Viewport - full width now that navigation is in ASTNavigator */}
          <div className="comp-rp-dev-tool__viewport comp-rp-dev-tool__viewport-full">
            {devToolTab === "errors" && (
              <div className="comp-rp-dev-tool__errors">
                {appErrors.length === 0 ? (
                  <div className="comp-rp-dev-tool__empty">No errors.</div>
                ) : (
                  appErrors.map((err) => (
                    <div key={err.id} className={`comp-rp-dev-tool__error-item comp-rp-dev-tool__error-item--${err.type}`}>
                      <VscWarning className="comp-rp-dev-tool__error-icon" />
                      <div className="comp-rp-dev-tool__error-body">
                        <div className="comp-rp-dev-tool__error-message">{err.message}</div>
                        {err.hint && (
                          <div className="comp-rp-dev-tool__error-hint">{err.hint}</div>
                        )}
                      </div>
                      {/* Host-supplied one-click remediation, e.g. "Open AI
                          Providers" for the no_ai_provider case. Rendered
                          before "Fix in Code" because it usually solves the
                          root cause, while code-jump is the fallback. */}
                      {err.action && (
                        <a
                          href={err.action.href}
                          className="comp-rp-dev-tool__error-action-btn"
                        >
                          {err.action.label}
                        </a>
                      )}
                      {onSwitchToCodeMode && (
                        <button
                          type="button"
                          className="comp-rp-dev-tool__error-fix-btn"
                          onClick={onSwitchToCodeMode}
                          title={err.line ? `Open line ${err.line} in code editor` : "Open code editor"}
                        >
                          Fix in Code
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {devToolTab === "log" && (
              <div className="comp-rp-dev-tool__log">
                {filteredLogs.length === 0 ? (
                  <div className="comp-rp-dev-tool__empty">No logs available for this selection.</div>
                ) : (
                  filteredLogs.map((log, i) => (
                    <div
                      key={i}
                      className={`comp-rp-dev-tool__log-item${log.source === "log" ? " comp-rp-log--source-log" : ""}`}
                    >
                      {log.source === "log" && (
                        <span className="comp-rp-log__timestamp">
                          {new Date(log.timestamp).toLocaleTimeString()}
                        </span>
                      )}
                      <span className="comp-rp-log__message">{log.message}</span>
                      {log.nodeKey && (
                        <button
                          className="comp-rp-log__nodekey"
                          onClick={() => panToNode(log.nodeKey!)}
                          title="Click to focus on this node"
                        >
                          {log.nodeKey}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {devToolTab === "variable" && (
              <div className="comp-rp-dev-tool__variables">
                {displayedVariables.length === 0 ? (
                  <div className="comp-rp-dev-tool__empty">No variables found.</div>
                ) : (
                  <VariableTable variables={displayedVariables} onPanToNode={panToNode} />
                )}
              </div>
            )}

            {devToolTab === "form" && formTabContent && (
              <div className="comp-rp-dev-tool__form" style={{ padding: 12, overflow: "auto" }}>
                {formTabContent}
              </div>
            )}

            {devToolTab === "result" && (
              <div className="comp-rp-dev-tool__result-tab">
                {(() => {
                  const filteredSteps =
                    devToolSelectedNodeKey === "all"
                      ? executionSteps
                      : executionSteps.filter((step) => step.nodeKey === devToolSelectedNodeKey);

                  if (filteredSteps.length === 0) {
                    return (
                      <div className="comp-rp-dev-tool__empty">
                        {executionSteps.length === 0
                          ? "No execution results yet. Run the script to see results."
                          : `No results for node "${devToolSelectedNodeKey}".`}
                      </div>
                    );
                  }

                  if (resultViewMode === "json") {
                    return (
                      <div className="comp-rp-dev-tool__result-json-list">
                        {filteredSteps.map((step, i) => (
                          <div key={i} className="comp-rp-dev-tool__result-json-item">
                            <div className="comp-rp-dev-tool__result-json-header">
                              <button
                                className="comp-rp-result__nodekey"
                                onClick={() => panToNode(step.nodeKey)}
                              >
                                {step.nodeKey}
                              </button>
                              <span className="comp-rp-result__timestamp">
                                {new Date(step.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                            <pre className="comp-rp-dev-tool__result-json-content">
                              {step.result === undefined
                                ? "—"
                                : typeof step.result === "object"
                                ? JSON.stringify(step.result, null, 2)
                                : String(step.result)}
                            </pre>
                          </div>
                        ))}
                      </div>
                    );
                  }

                  if (resultViewMode === "raw") {
                    return (
                      <div className="comp-rp-dev-tool__result-raw-list">
                        {filteredSteps.map((step, i) => (
                          <div key={i} className="comp-rp-dev-tool__result-raw-item">
                            {step.result === undefined
                              ? "—"
                              : typeof step.result === "object"
                              ? JSON.stringify(step.result)
                              : String(step.result)}
                          </div>
                        ))}
                      </div>
                    );
                  }

                  // Default: table view
                  return (
                    <table className="comp-rp-dev-tool__table">
                      <thead>
                        <tr>
                          <th>Node</th>
                          <th>Time</th>
                          <th>Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSteps.map((step, i) => (
                          <tr key={i}>
                            <td>
                              <button
                                className="comp-rp-result__nodekey"
                                onClick={() => panToNode(step.nodeKey)}
                              >
                                {step.nodeKey}
                              </button>
                            </td>
                            <td className="comp-rp-result__timestamp">
                              {new Date(step.timestamp).toLocaleTimeString()}
                            </td>
                            <td>
                              <pre>
                                {typeof step.result === "object"
                                  ? JSON.stringify(step.result, null, 2)
                                  : String(step.result)}
                              </pre>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      </div>

    </>
  );
}
