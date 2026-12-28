import React from "react";
import { PiTreeStructure } from "react-icons/pi";
import { ASTNavigator } from "./ASTNavigator";
import type { NavigatorMode } from "../atoms";

export interface GraphNavigatorPanelProps {
  /** When true, render as floating overlay; otherwise docked or collapsed strip. */
  floatingNavigator: boolean;
  /** Current navigator mode: "show" | "collapse" | "hide". */
  navigatorMode: NavigatorMode;
  /** Setter for navigator mode (e.g. for the expand-strip button). */
  setNavigatorMode: (mode: NavigatorMode) => void;
  /** Convenience setter — hides panel. Equivalent to setNavigatorMode("collapse"). */
  setNavigatorCollapsed: (collapsed: boolean) => void;
  /** Floating-mode local expanded state. */
  isNavigatorExpanded: boolean;
  setIsNavigatorExpanded: (expanded: boolean) => void;
  /** Width from usePanelResize. */
  navigatorWidth: number;
  /** Resize-handle pointer-down handler from usePanelResize. */
  startNavigatorResize: (e: any) => void;
  /** Height of the surrounding graph area (used to size the floating container). */
  graphAreaHeight: number;
  /** Pan-to-node callback (from usePanToNode). */
  panToNode: (nodeKey: string, options?: { select?: boolean; animate?: boolean; panEnabled?: boolean; openTab?: boolean }) => void;
  /** Helper to render the resize handle for a given side. Provided by orchestrator. */
  renderResizeHandle: (side: string, onMouseDown: (e: any) => void) => React.ReactNode;
  /** Helper to compute panel style. Provided by orchestrator. */
  getPanelStyle: (side: string, w: number, h: number) => React.CSSProperties;
}

/**
 * AST-Navigator side panel. Four modes: floating / hidden / collapsed-strip / docked.
 *
 * BEM block: `pane-rp-ast-navigator`.
 */
export function GraphNavigatorPanel({
  floatingNavigator,
  navigatorMode,
  setNavigatorMode,
  setNavigatorCollapsed,
  isNavigatorExpanded,
  setIsNavigatorExpanded,
  navigatorWidth,
  startNavigatorResize,
  graphAreaHeight,
  panToNode,
  renderResizeHandle,
  getPanelStyle,
}: GraphNavigatorPanelProps) {
  const navigatorCollapsed = navigatorMode !== "show";
  const navigatorHidden = navigatorMode === "hide";

  if (floatingNavigator) {
    return (
      <div
        className="pane-rp-ast-navigator__floating-container"
        style={{ height: graphAreaHeight > 0 ? graphAreaHeight * 0.95 : undefined }}
      >
        <button
          className={
            "pane-rp-ast-navigator__floating-toggle" +
            (isNavigatorExpanded ? " pane-rp-ast-navigator__floating-toggle--expanded" : "")
          }
          onClick={() => setIsNavigatorExpanded(!isNavigatorExpanded)}
          title={isNavigatorExpanded ? "Hide Navigator" : "Show Navigator"}
        >
          <PiTreeStructure />
        </button>
        {isNavigatorExpanded && (
          <div
            className="pane-rp-ast-navigator pane-rp-ast-navigator--floating"
            style={{ width: navigatorWidth }}
          >
            {renderResizeHandle("left", startNavigatorResize)}
            <ASTNavigator
              onPanToNode={(nodeKey, options) => panToNode(nodeKey, { openTab: options?.openTab })}
              onCollapse={() => setNavigatorCollapsed(true)}
            />
          </div>
        )}
      </div>
    );
  }

  // Both "hide" and "collapse" now mean "render nothing" — the previous
  // sliver/strip toggle has moved into TabBar so the canvas reclaims the
  // strip's width when the navigator is off. setNavigatorMode is still
  // accepted as a prop for the floating-mode collapse callback below.
  if (navigatorHidden || navigatorCollapsed) return null;
  void setNavigatorMode;

  return (
    <div className="pane-rp-ast-navigator" style={getPanelStyle("left", navigatorWidth, 0)}>
      {renderResizeHandle("left", startNavigatorResize)}
      <ASTNavigator
        onPanToNode={(nodeKey, options) => panToNode(nodeKey, { openTab: options?.openTab })}
        onCollapse={() => setNavigatorCollapsed(true)}
      />
    </div>
  );
}
