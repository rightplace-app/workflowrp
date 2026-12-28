import React, { useEffect } from "react";
import { useSetAtom } from "jotai";
import { toastsAtom, useToastEntries } from "../services/toast";
import type { ToastEntry, ToastLevel } from "../services/toast";

const LEVEL_ICON: Record<ToastLevel, string> = {
  info: "ℹ",
  success: "✓",
  warning: "!",
  error: "✕",
};

/**
 * Renders the live toast stack pinned bottom-right. Each entry
 * schedules its own auto-dismiss; clicking the close button or the
 * toast body dismisses early. Sticky toasts (`duration: 0` /
 * `Infinity`) ignore the timer and require manual dismissal.
 */
export function ToastViewport() {
  const toasts = useToastEntries();
  const setToasts = useSetAtom(toastsAtom);

  // Schedule auto-dismiss timers per toast. Keyed on `id + createdAt`
  // so a re-pushed toast (same id, fresh timestamp) restarts its
  // window cleanly.
  useEffect(() => {
    const timers: number[] = [];
    for (const t of toasts) {
      if (!isFinite(t.duration) || t.duration <= 0) continue;
      const elapsed = Date.now() - t.createdAt;
      const remaining = Math.max(t.duration - elapsed, 0);
      const handle = window.setTimeout(() => {
        setToasts((prev) => prev.filter((x) => x.id !== t.id));
      }, remaining);
      timers.push(handle);
    }
    return () => {
      for (const h of timers) window.clearTimeout(h);
    };
  }, [toasts, setToasts]);

  if (toasts.length === 0) return null;

  return (
    <div className="comp-rp-toast-viewport" role="region" aria-label="Notifications">
      {toasts.map((t) => (
        <ToastCard
          key={t.id}
          entry={t}
          onDismiss={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
        />
      ))}
    </div>
  );
}

interface ToastCardProps {
  entry: ToastEntry;
  onDismiss: () => void;
}

function ToastCard({ entry, onDismiss }: ToastCardProps) {
  return (
    <div
      className={`comp-rp-toast comp-rp-toast--${entry.level}`}
      role={entry.level === "error" || entry.level === "warning" ? "alert" : "status"}
    >
      <span className="comp-rp-toast__icon" aria-hidden>
        {LEVEL_ICON[entry.level]}
      </span>
      <div className="comp-rp-toast__body">
        <div className="comp-rp-toast__message">{entry.message}</div>
        {entry.detail && <div className="comp-rp-toast__detail">{entry.detail}</div>}
      </div>
      <button
        type="button"
        className="comp-rp-toast__close"
        onClick={onDismiss}
        aria-label="Dismiss notification"
      >
        ×
      </button>
    </div>
  );
}
