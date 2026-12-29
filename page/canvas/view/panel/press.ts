/**
 * A press that a jump of the panel would lose.
 *
 * Pressing a button takes the cursor out of the field with it, and the field says then what is wrong
 * with its value. The line it says it in moves everything below, the button that is being pressed, too.
 * The mouse is let go above something else then, and the browser sends no click. The person pressed that
 * button all the same, so it gets its click.
 */
import { useRef } from "react";
import type { MouseEvent } from "react";

/** A hand is never quite still. Further than this it was a drag. */
const STILL = 4;

interface Pressed { button: HTMLElement; x: number; y: number }

/** Whether the button was pressed and let go, but no longer lies below the mouse. */
export function isLostClick(pressed: Pressed | null, to: { x: number; y: number; isOnButton: boolean }): boolean {
  if (!pressed || to.isOnButton || !pressed.button.isConnected) return false;
  return Math.abs(to.x - pressed.x) <= STILL && Math.abs(to.y - pressed.y) <= STILL;
}

export function useWholePress() {
  const pressed = useRef<Pressed | null>(null);
  return {
    onMouseDownCapture: ({ target, button: which, clientX, clientY }: MouseEvent) => {
      const button = which === 0 && target instanceof Element ? target.closest<HTMLElement>("button") : null;
      pressed.current = button && { button, x: clientX, y: clientY };
    },
    onMouseUpCapture: ({ target, clientX, clientY }: MouseEvent) => {
      const was = pressed.current;
      pressed.current = null;
      const isOnButton = target instanceof Node && was !== null && was.button.contains(target);
      if (was && isLostClick(was, { x: clientX, y: clientY, isOnButton })) was.button.click();
    },
  };
}
