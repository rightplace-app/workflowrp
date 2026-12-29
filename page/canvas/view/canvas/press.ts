/** What was pressed, read from the element under the pointer. The marks on the elements are set where they are drawn. */
import type { ValueAt } from "../../state/types.ts";

const find = (target: EventTarget | null, what: string): HTMLElement | null => (target instanceof Element ? target.closest<HTMLElement>(what) : null);

/** It answers itself: a button, a field, a list. */
export const isOwn = (target: EventTarget | null): boolean => find(target, "[data-own], [data-way], input, textarea") !== null;

/** Here one can write: a press sets the cursor and must not be taken away from it. */
export const isField = (target: EventTarget | null): boolean => find(target, "input, textarea, [contenteditable=true]") !== null;

export const stepAt = (target: EventTarget | null): string | null => find(target, "[data-step]")?.dataset.step ?? null;
export const wayAt = (target: EventTarget | null): string | null => find(target, "[data-way]")?.dataset.way ?? null;

/** The value under the pointer, as `startTyping` wants it. */
export function valueAt(target: EventTarget | null, step: string): ValueAt | null {
  const word = find(target, "[data-key]");
  if (!word?.dataset.key) return null;
  const { key, path } = word.dataset;
  return path ? { step, key, path: path.split(",").map(Number) } : { step, key };
}

/** Nothing stands here: a press chooses nothing, and a drag draws a box. The inside of an open block counts, too. */
export const isPaper = (target: EventTarget | null): boolean => find(target, ".wf-card, .wf-frame__head, .wf-way, .wf-add, .wf-plus, .wf-section, input, textarea") === null;
