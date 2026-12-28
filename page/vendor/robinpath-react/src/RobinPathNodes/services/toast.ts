/**
 * Centralized toast service.
 *
 * Imperative API surface (via the `useToast` hook) so any callsite can
 * `toast.error("…")` / `toast.success("…")` without prop-drilling. The
 * `<ToastViewport>` component reads the same atom and renders the
 * stack with auto-dismiss. Designed to be the single channel for
 * surface-level user notifications inside the node editor — replaces
 * the ad-hoc inline success / error popovers that used to live next
 * to individual subsystems.
 */

import { atom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo } from "react";

export type ToastLevel = "info" | "success" | "error" | "warning";

export interface ToastEntry {
  id: string;
  level: ToastLevel;
  message: string;
  /** Optional second-line caption shown under the main message. */
  detail?: string;
  /** ms before auto-dismiss. 0 / Infinity = sticky (manual dismiss). */
  duration: number;
  /** Wall-clock ms when the toast was pushed; viewport uses this to
   *  schedule the dismiss timer, robust to React re-mounts. */
  createdAt: number;
}

/** Default auto-dismiss durations, indexed by level. */
export const DEFAULT_TOAST_DURATIONS: Record<ToastLevel, number> = {
  info: 4000,
  success: 2500,
  warning: 5000,
  error: 6000,
};

export const toastsAtom = atom<ToastEntry[]>([]);

let toastIdSeq = 0;
function nextToastId(): string {
  toastIdSeq += 1;
  return `t${Date.now().toString(36)}-${toastIdSeq}`;
}

interface PushOptions {
  detail?: string;
  /** Override the per-level default duration. `0` or `Infinity` = sticky. */
  duration?: number;
  /** Stable id — when supplied, replaces an earlier toast with the
   *  same id instead of stacking a duplicate (handy for rate-limited
   *  errors that fire repeatedly). */
  id?: string;
}

/**
 * Hook that returns a stable `toast` object with one method per level.
 * Each method returns the toast id so callers can imperatively
 * dismiss (`toast.dismiss(id)`) before the auto-dismiss fires.
 */
export function useToast() {
  const setToasts = useSetAtom(toastsAtom);

  const push = useCallback(
    (level: ToastLevel, message: string, opts?: PushOptions): string => {
      const id = opts?.id ?? nextToastId();
      const duration = opts?.duration ?? DEFAULT_TOAST_DURATIONS[level];
      const entry: ToastEntry = {
        id,
        level,
        message,
        detail: opts?.detail,
        duration,
        createdAt: Date.now(),
      };
      setToasts((prev) => {
        // Replace by id when caller pinned one; otherwise append.
        const existingIdx = prev.findIndex((t) => t.id === id);
        if (existingIdx >= 0) {
          const next = prev.slice();
          next[existingIdx] = entry;
          return next;
        }
        return [...prev, entry];
      });
      return id;
    },
    [setToasts],
  );

  const dismiss = useCallback(
    (id: string) => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    },
    [setToasts],
  );

  const clear = useCallback(() => setToasts([]), [setToasts]);

  return useMemo(
    () => ({
      info: (msg: string, opts?: PushOptions) => push("info", msg, opts),
      success: (msg: string, opts?: PushOptions) => push("success", msg, opts),
      warning: (msg: string, opts?: PushOptions) => push("warning", msg, opts),
      error: (msg: string, opts?: PushOptions) => push("error", msg, opts),
      dismiss,
      clear,
    }),
    [push, dismiss, clear],
  );
}

/** Read-only hook for the viewport component. */
export function useToastEntries(): ToastEntry[] {
  return useAtomValue(toastsAtom);
}
