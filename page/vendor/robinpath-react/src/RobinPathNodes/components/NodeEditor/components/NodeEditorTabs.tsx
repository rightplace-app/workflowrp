import React from "react";
import { TabType } from "../types";
import { RUN_AVAILABLE } from "../../../../../shims/run-available";

interface NodeEditorTabsProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  /** Show the Debug tab. Visible to all users by default — every host
   *  needs it for inspecting nodes. Hosts can pass `false` to hide. */
  showDebugTab?: boolean;
  /** When true (Add Node flow), only Configure + Code are shown.
   *  Comment/Info/Debug only make sense once a node exists. */
  addMode?: boolean;
  /** Show the Form tab. The host turns this on when the script declares
   *  any `@type` form inputs (manifest.inputs.length > 0). The tab is
   *  hidden in `addMode` because new-node creation has nothing to do
   *  with the script-level form. */
  showFormTab?: boolean;
  /** Number of form inputs — surfaced as a count badge on the tab so
   *  users see at a glance "this script has 5 form fields". */
  formInputCount?: number;
}

export function NodeEditorTabs({
  activeTab,
  onTabChange,
  showDebugTab = true,
  addMode = false,
  showFormTab = false,
  formInputCount = 0,
}: NodeEditorTabsProps) {
  return (
    <div className="panel-rp-node-editor__tabs">
      <button
        className={`panel-rp-node-editor__tab ${
          activeTab === "configure" ? "active" : ""
        }`}
        onClick={() => onTabChange("configure")}
      >
        Configure
      </button>
      {!addMode && RUN_AVAILABLE && (
        <button
          className={`panel-rp-node-editor__tab ${
            activeTab === "result" ? "active" : ""
          }`}
          onClick={() => onTabChange("result")}
        >
          Result
        </button>
      )}
      {!addMode && (
        <button
          className={`panel-rp-node-editor__tab ${
            activeTab === "info" ? "active" : ""
          }`}
          onClick={() => onTabChange("info")}
        >
          Info
        </button>
      )}
      {!addMode && showDebugTab && (
        <button
          className={`panel-rp-node-editor__tab ${
            activeTab === "debug" ? "active" : ""
          }`}
          onClick={() => onTabChange("debug")}
        >
          Debug
        </button>
      )}
      {!addMode && showFormTab && (
        <button
          className={`panel-rp-node-editor__tab ${
            activeTab === "form" ? "active" : ""
          }`}
          onClick={() => onTabChange("form")}
          title="Form inputs declared by @type decorators"
        >
          Form
          {formInputCount > 0 && (
            <span
              style={{
                marginLeft: 6,
                fontSize: 10,
                fontWeight: 500,
                padding: "1px 5px",
                borderRadius: 8,
                background: "var(--robinpath-bg-muted, #2a2a30)",
                color: "var(--robinpath-text-dim, #a8a8b3)",
              }}
            >
              {formInputCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
