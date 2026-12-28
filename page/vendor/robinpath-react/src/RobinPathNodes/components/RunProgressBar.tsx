import React, { useEffect, useRef, useState } from "react";

/**
 * How long an error result stays on screen before fading out.
 * Constant by request — change here, not at the call site.
 */
const ERROR_DISPLAY_MS = 3000;

/**
 * Floor on the running animation. If the actual run finishes faster
 * than this, we hold the bar in its running state until the floor
 * elapses so the user always sees activity for a perceptible moment.
 * Matches the slide-keyframe duration in CSS — one full L→R sweep.
 */
const MIN_RUNNING_MS = 1000;

/** Length of the success fade-out tail after a fast green flash. */
const SUCCESS_FADE_MS = 400;

type Phase = "hidden" | "running" | "success" | "error";

interface RunProgressBarProps {
  isRunning: boolean;
  runError: string | null;
  hasRunOnce?: boolean;
}

/**
 * Thin progress bar that lives directly under the tab bar / header
 * row. While a run is in flight the bar slides left→right with the
 * theme accent color. On completion it briefly flashes a full green
 * track and fades; on error it pins red and fades after
 * `ERROR_DISPLAY_MS`. Replaces the previous footer pop-out animation
 * which competed with chrome and was easy to miss.
 */
export function RunProgressBar({ isRunning, runError, hasRunOnce }: RunProgressBarProps) {
  const [phase, setPhase] = useState<Phase>("hidden");
  const startedAtRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);

  // Reset any pending fade / hide timers — called whenever we're
  // about to enter a new phase so stale timeouts can't yank state
  // out from under the new state.
  const clearTimers = () => {
    for (const t of timersRef.current) window.clearTimeout(t);
    timersRef.current = [];
  };

  useEffect(() => {
    if (isRunning) {
      clearTimers();
      startedAtRef.current = Date.now();
      setPhase("running");
      return;
    }

    // Transition out of running. We only react if we were actually
    // running (or the bar is currently visible from a previous run);
    // a stray `isRunning=false` on mount before any run shouldn't
    // surface a success bar.
    if (!hasRunOnce && phase === "hidden") return;
    if (phase !== "running") return;

    clearTimers();
    const elapsed = Date.now() - startedAtRef.current;
    const holdRemaining = Math.max(MIN_RUNNING_MS - elapsed, 0);

    const settle = window.setTimeout(() => {
      if (runError) {
        setPhase("error");
        const hide = window.setTimeout(() => setPhase("hidden"), ERROR_DISPLAY_MS);
        timersRef.current.push(hide);
      } else {
        setPhase("success");
        const hide = window.setTimeout(() => setPhase("hidden"), SUCCESS_FADE_MS);
        timersRef.current.push(hide);
      }
    }, holdRemaining);
    timersRef.current.push(settle);
  }, [isRunning, runError, hasRunOnce, phase]);

  useEffect(() => () => clearTimers(), []);

  if (phase === "hidden") return null;

  return (
    <div
      className={`comp-rp-run-progress comp-rp-run-progress--${phase}`}
      role="progressbar"
      aria-busy={phase === "running"}
      title={phase === "error" ? runError ?? undefined : undefined}
    >
      <div className="comp-rp-run-progress__track">
        <div className="comp-rp-run-progress__bar" />
      </div>
    </div>
  );
}
