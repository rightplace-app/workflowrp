/** What every kind of panel does with the keys. */
import { useEffect, useRef } from "react";
import type { FocusEvent, KeyboardEvent } from "react";
import { isComposing } from "../StepList.tsx";
import { focusedIn } from "../values/spots.ts";

const canvasOf = (inside: Element | null | undefined): HTMLElement | null => inside?.closest(".wf-editor")?.querySelector<HTMLElement>(".wf-canvas__view") ?? null;

/** Escape gives the keys back to the canvas. */
export function escapeToCanvas(event: KeyboardEvent): void {
  if (event.key !== "Escape" || event.defaultPrevented || isComposing(event)) return;
  const canvas = canvasOf(event.currentTarget);
  if (!canvas) return;
  event.preventDefault();
  event.stopPropagation();
  canvas.focus({ preventScroll: true });
}

/**
 * A press can take away the very button that was pressed: the row of a way, a link to another step, or
 * the whole panel. The browser would leave the keys with nobody then, so the panel takes them, and when
 * there is none any more, the canvas.
 */
export function useKeptFocus(root: { current: HTMLElement | null }) {
  const had = useRef(false);
  const home = useRef<Element | null>(null);
  const keep = () => {
    if (!had.current || !home.current) return;
    const panel = root.current;
    const now = focusedIn(home.current);
    if (now && now !== home.current.ownerDocument.body) return;
    if (!panel) had.current = false;
    (panel ?? home.current.querySelector<HTMLElement>(".wf-canvas__view, .wf-panel"))?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!had.current) return;
    // Later than the fields, which look for a better place first.
    const timer = setTimeout(keep, 0);
    return () => clearTimeout(timer);
  });
  useEffect(() => () => void setTimeout(keep, 0), []);
  return {
    onFocus: (event: FocusEvent) => {
      had.current = true;
      home.current = event.currentTarget.closest(".wf-editor");
    },
    // What is taken away sends no word of it here. So this is somebody who went elsewhere.
    onBlur: (event: FocusEvent) => void (event.currentTarget.contains(event.relatedTarget) || (had.current = false)),
  };
}
