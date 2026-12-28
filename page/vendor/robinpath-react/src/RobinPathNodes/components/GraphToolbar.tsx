import React from "react";
import { useAtomValue } from "jotai";
import { nodeFlowStateAtom } from "../atoms";

export interface GraphToolbarProps {
  /** Selected node keys for the partial-run target. */
  selectedNodeKeys: string[];
  /** Whether a run is currently in flight. */
  isRunning?: boolean;
  /** Run-all callback. */
  onRun?: () => void;
  /** Stop callback (rendered when isRunning). */
  onStop?: () => void;
  /** Partial-run callback (existence enables the pill). */
  onRunPartial?: (nodeKeys: string[]) => void;
  /**
   * Clear-flow callback. When provided, a "Clear" button appears once
   * a run has decorated the canvas (flow state non-empty) — wipes the
   * per-node status pills and edge colours.
   */
  onClear?: () => void;
}

/**
 * Canvas top-right action cluster: partial-run pill (when selection
 * exists) + Run All / Stop button. Lives on the canvas because it's
 * contextual to the active selection.
 *
 * BEM block: `comp-rp-execution-toolbar`.
 */
export function GraphToolbar({
  selectedNodeKeys,
  isRunning,
  onRun,
  onStop,
  onRunPartial,
  onClear,
}: GraphToolbarProps) {
  const flowState = useAtomValue(nodeFlowStateAtom);
  if (!onRun) return null;

  const showPartial =
    !!onRunPartial && !isRunning && selectedNodeKeys.length > 0;
  const showClear = !!onClear && !isRunning && flowState.size > 0;

  // Buttons retain keyboard focus after a click in most browsers,
  // and a focused button activates on plain `Enter`. In code mode the
  // editor opens right next to these controls — without blur-on-click
  // we'd start running the script every time the user hits Enter to
  // insert a newline. Blur after every action.
  const blurAfter = (cb: (() => void) | undefined) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    cb?.();
  };

  return (
    <div className="comp-rp-execution-toolbar">
      {showClear && (
        <button
          className="comp-rp-execution-toolbar__clear"
          onClick={blurAfter(onClear)}
          title="Clear run decorations"
          type="button"
        >
          <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M3 3l10 10M13 3L3 13" strokeLinecap="round" />
          </svg>
          <span>Clear</span>
        </button>
      )}
      {showPartial && (
        <button
          className="comp-rp-execution-toolbar__partial-run"
          onClick={blurAfter(() => onRunPartial!(selectedNodeKeys))}
          title={`Run ${selectedNodeKeys.length} selected (Ctrl+Shift+Enter)`}
          type="button"
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2L14 8L4 14V2Z" />
            <rect x="1" y="3" width="2" height="10" rx="0.5" />
          </svg>
          <span className="comp-rp-execution-toolbar__count">{selectedNodeKeys.length}</span>
        </button>
      )}
      {!isRunning ? (
        <button
          className="comp-rp-execution-toolbar__run"
          onClick={blurAfter(onRun)}
          title="Run All (Cmd/Ctrl+Enter)"
          type="button"
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2L14 8L4 14V2Z" />
          </svg>
          <span>Run All</span>
        </button>
      ) : (
        <button
          className="comp-rp-execution-toolbar__stop"
          onClick={blurAfter(onStop)}
          title="Stop Execution"
          type="button"
        >
          <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
            <rect x="2" y="2" width="12" height="12" rx="1" />
          </svg>
          <span>Stop</span>
        </button>
      )}
    </div>
  );
}
