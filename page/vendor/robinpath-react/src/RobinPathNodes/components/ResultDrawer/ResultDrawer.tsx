/**
 * ResultDrawer — right-side inset panel for run output.
 *
 * Replaces the previous fullscreen `editMode === "result"` mode. The
 * key UX win over the fullscreen tab is that the canvas stays visible
 * during inspection, so users can correlate "node X" on the diagram
 * with its log line / output on the right.
 *
 * Phase 1 (current): empty shell with header strip + collapse rail,
 * gated by `resultDrawerEnabledAtom`. Phase 2 wires the existing
 * DevToolPanel content into the body slot.
 *
 * See: plan/RESULT_DRAWER_PLAN.md
 */

import React, { useCallback, useEffect, useRef } from "react";
import { useAtom, useAtomValue } from "jotai";
import { FiX } from "react-icons/fi";
import {
  resultDrawerOpenAtom,
  resultDrawerWidthAtom,
  runErrorAtom,
  isRunningAtom,
  hasRunOnceAtom,
} from "../../atoms";

const MIN_WIDTH = 280;
const MAX_WIDTH = 800;
const COLLAPSED_WIDTH = 40;

export interface ResultDrawerProps {
  /**
   * Body content rendered inside the drawer's main viewport. In
   * phase 2 this becomes the existing DevToolPanel tabs (Result /
   * Log / Errors / Form). In phase 1 the parent passes a stub so
   * the shell is verifiable in isolation.
   */
  children?: React.ReactNode;
  /**
   * Title rendered in the header strip. Defaults to "Run Output".
   * The drawer doesn't compute this itself because the host knows
   * about "scoped runs" (Run From Here) and can supply
   * `Run Output — From root-2`.
   */
  title?: string;
  /**
   * Optional toolbar slot rendered on the right side of the header,
   * BEFORE the close button. Phase 2 wires the JSON/Table/Raw view
   * toggle in here.
   */
  toolbar?: React.ReactNode;
}

export function ResultDrawer({ children, title = "Run Output", toolbar }: ResultDrawerProps) {
  const [open, setOpen] = useAtom(resultDrawerOpenAtom);
  const [width, setWidth] = useAtom(resultDrawerWidthAtom);
  const runError = useAtomValue(runErrorAtom);
  const isRunning = useAtomValue(isRunningAtom);
  const hasRunOnce = useAtomValue(hasRunOnceAtom);

  const resizingRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const handleClose = useCallback(() => setOpen(false), [setOpen]);
  const handleOpen = useCallback(() => setOpen(true), [setOpen]);

  // Drag-to-resize from the left edge. The drawer is pinned to the
  // right, so dragging LEFT increases width and dragging RIGHT
  // decreases it. Clamps to [MIN_WIDTH, MAX_WIDTH] and persists via
  // resultDrawerWidthAtom (atomWithStorage).
  const handleResizeStart = useCallback(
    (e: React.MouseEvent | React.PointerEvent) => {
      e.preventDefault();
      resizingRef.current = { startX: (e as React.MouseEvent).clientX, startWidth: width };
      const onMove = (ev: PointerEvent) => {
        if (!resizingRef.current) return;
        const dx = resizingRef.current.startX - ev.clientX;
        const next = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, resizingRef.current.startWidth + dx));
        setWidth(next);
      };
      const onUp = () => {
        resizingRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [width, setWidth]
  );

  // Keep the persisted width sane on first mount in case it was
  // clamped under min in a previous version of the app.
  useEffect(() => {
    if (width < MIN_WIDTH || width > MAX_WIDTH) {
      setWidth(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Status pill text — surfaces inside the drawer header so users
  // see "✓ Run OK / ✕ Run failed / ⏳ Running" without having to
  // glance at the chrome header.
  const statusPill = (() => {
    if (isRunning) return { text: "⏳ Running", className: "rp-result-drawer__pill--running" };
    if (runError) return { text: "✕ Run failed", className: "rp-result-drawer__pill--error" };
    if (hasRunOnce) return { text: "✓ Run OK", className: "rp-result-drawer__pill--ok" };
    return { text: "Not run yet", className: "rp-result-drawer__pill--neutral" };
  })();

  if (!open) {
    // Collapsed rail. One-click re-opens. Vertical "Run Output" label
    // doubles as an affordance so the user knows what the rail does.
    return (
      <button
        type="button"
        className="rp-result-drawer__rail"
        style={{ width: COLLAPSED_WIDTH }}
        onClick={handleOpen}
        title="Open run output drawer"
      >
        <span className="rp-result-drawer__rail-label">{title}</span>
      </button>
    );
  }

  return (
    <div className="rp-result-drawer" style={{ width }}>
      {/* Resize handle on the LEFT edge (drawer is right-anchored). */}
      <div
        className="rp-result-drawer__resize-handle"
        onPointerDown={handleResizeStart}
        title="Drag to resize"
      />

      {/* No header strip. The DevToolPanel inside `children` already
          renders its own Result / Log tab row at the top — that IS
          the drawer's title bar. We just float a close × at the top
          right corner so the user can collapse the drawer. Status
          pill is intentionally omitted: it duplicates the "✓ Run OK"
          pill already shown in the chrome top bar. */}
      <button
        type="button"
        className="rp-result-drawer__close-floating"
        onClick={handleClose}
        title="Close drawer"
        aria-label="Close run output drawer"
      >
        <FiX />
      </button>

      {/* Toolbar slot — reserved for phase-2 enhancements (e.g. JSON /
          Table / Raw view-mode toggle floats here). Render-only when
          host passes one. Status pill from the parent run is now read
          via `runError` / `hasRunOnce` and shown inline next to the
          tabs by future iterations. */}
      {toolbar && <div className="rp-result-drawer__toolbar-floating">{toolbar}</div>}

      <div className="rp-result-drawer__body">{children}</div>

      {/* Hidden content reserved for the status pill — keeps the
          declarations referenced so TS-strict doesn't flag them as
          unused. The pill text + class are still computed in case a
          future iteration wants to surface it inline near the tabs. */}
      <span hidden aria-hidden="true">{statusPill.text}{title}</span>
    </div>
  );
}
