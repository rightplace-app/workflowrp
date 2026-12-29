// A window takes the keys with it when it closes. They go back to where they were; when only the pointer
// had been there, or it is gone, to the canvas. Otherwise no key would do anything until the next press.
import { useEffect, useRef } from "react";

/** The steps, or where only the code is shown, the line in it that is typed in. */
const WORK = ".wf-canvas__view, .wf-code textarea, .wf-code [contenteditable=true]";

/**
 * The keys go back to the work, unless they are somewhere already. For a button that goes away when it is
 * pressed, and for one that is not on this page: then the page has to get the keys at all.
 */
export function focusWork(): void {
  setTimeout(() => {
    const { activeElement, body } = document;
    const isNowhere = activeElement === null || activeElement === body;
    if (isNowhere) document.querySelector<HTMLElement>(WORK)?.focus({ preventScroll: true });
    else if (!document.hasFocus()) (activeElement as HTMLElement).focus({ preventScroll: true });
  }, 0);
}

export function useFocusBack(): void {
  // Asked for while the window is drawn the first time: its own field has not taken the focus yet.
  const from = useRef<Element | null | undefined>(undefined);
  if (from.current === undefined) from.current = document.activeElement?.matches(":focus-visible") ? document.activeElement : null;
  useEffect(() => () => {
    setTimeout(() => {
      const { activeElement, body } = document;
      if (activeElement !== null && activeElement !== body) return;
      const to = from.current?.isConnected ? from.current : document.querySelector(WORK);
      if (to instanceof HTMLElement) to.focus({ preventScroll: true });
    }, 0);
  }, []);
}
