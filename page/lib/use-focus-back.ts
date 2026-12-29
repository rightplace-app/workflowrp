// A window takes the keys with it when it closes. They go back to where they were; when only the pointer
// had been there, or it is gone, to the canvas. Otherwise no key would do anything until the next press.
import { useEffect, useRef } from "react";

const CANVAS = ".wf-canvas__view";

export function useFocusBack(): void {
  // Asked for while the window is drawn the first time: its own field has not taken the focus yet.
  const from = useRef<Element | null | undefined>(undefined);
  if (from.current === undefined) from.current = document.activeElement?.matches(":focus-visible") ? document.activeElement : null;
  useEffect(() => () => {
    setTimeout(() => {
      const { activeElement, body } = document;
      if (activeElement !== null && activeElement !== body) return;
      const to = from.current?.isConnected ? from.current : document.querySelector(CANVAS);
      if (to instanceof HTMLElement) to.focus({ preventScroll: true });
    }, 0);
  }, []);
}
