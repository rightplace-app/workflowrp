/**
 * What rows are moved with: by dragging it, or with the arrow keys while it has the focus. While one
 * drags nothing is written. A line shows where the row would go, and Escape leaves it where it was.
 */
import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { Icon } from "../Icon.tsx";

export interface GripProps {
  /** "Move value 2". */
  label: string;
  index: number;
  /** How many rows there are. */
  count: number;
  /** Not while a value that is not saved stands in one of the rows. */
  disabled?: boolean;
  title?: string;
  onMove(from: number, to: number): void;
  /** For rows that stand in groups: what one press of an arrow key does. It gives the place the row has then, `null` when it did not move. */
  onStep?(from: number, by: 1 | -1): number | null;
}

/** The rows that belong together carry `data-wf-row`, inside of one element with `data-wf-rows`. */
const rowsOf = (grip: Element): HTMLElement[] => {
  const around = grip.closest("[data-wf-rows]");
  return around ? [...around.querySelectorAll<HTMLElement>("[data-wf-row]")].filter((row) => row.closest("[data-wf-rows]") === around) : [];
};

/** Before which row a point is: as many rows have their middle above it. */
const placeAt = (rows: readonly HTMLElement[], y: number): number => rows.filter((row) => {
  const { top, height } = row.getBoundingClientRect();
  return top + height / 2 < y;
}).length;

export function Grip({ label, index, count, disabled = false, title, onMove, onStep }: GripProps) {
  const [drag, setDrag] = useState<{ before: number } | null>(null);
  const pointer = useRef<number | null>(null);
  const mark = (grip: Element, before: number | null) => {
    rowsOf(grip).forEach((row, at) => {
      row.toggleAttribute("data-wf-drop", before === at && before !== index && before !== index + 1);
      row.toggleAttribute("data-wf-drop-end", before === count && at === count - 1 && index !== count - 1);
      row.toggleAttribute("data-wf-dragged", before !== null && at === index);
    });
  };
  const end = (grip: Element) => {
    mark(grip, null);
    pointer.current = null;
    setDrag(null);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || disabled) return;
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (pointer.current !== event.pointerId) return;
    const before = placeAt(rowsOf(event.currentTarget), event.clientY);
    mark(event.currentTarget, before);
    setDrag({ before });
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    if (pointer.current !== event.pointerId) return;
    end(event.currentTarget);
    if (!drag) return;
    const to = drag.before > index ? drag.before - 1 : drag.before;
    if (to !== index) onMove(index, to);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape" && pointer.current !== null) {
      event.preventDefault();
      event.stopPropagation();
      end(event.currentTarget);
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    const by = event.key === "ArrowUp" ? -1 : 1;
    const around = event.currentTarget.closest("[data-wf-rows]");
    const to = onStep ? onStep(index, by) : index + by;
    if (to === null || to < 0 || to >= count) return;
    if (!onStep) onMove(index, to);
    // The focus goes along with the row, so that the next press moves the same one.
    setTimeout(() => {
      if (around) [...around.querySelectorAll<HTMLElement>("[data-wf-row]")].filter((row) => row.closest("[data-wf-rows]") === around)[to]?.querySelector<HTMLElement>("[data-wf-grip]")?.focus();
    }, 0);
  };

  return (
    <button
      type="button" className="wf-value-grip" data-wf-grip="" aria-label={`${label}. Arrow up or down`} title={title ?? "Drag to move"} aria-disabled={disabled || undefined}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={(event) => end(event.currentTarget)} onKeyDown={onKeyDown}
    ><Icon name="GripVertical" size={14} /></button>
  );
}
