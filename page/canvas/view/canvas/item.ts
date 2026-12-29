/** What the pieces that stand for a step have in common. */
import type { Box } from "../../layout/types.ts";
import type { Marked } from "./marks.ts";
import { isSameBox } from "./same.ts";

/** What the last run says of a step or a block. */
export interface Failure {
  /** What went wrong in it; "" when nothing did. */
  failed: string;
  /** It went wrong in a step inside. */
  inside: boolean;
}
export const NO_FAILURE: Failure = { failed: "", inside: false };

export interface ItemProps<B extends Box> extends Failure {
  box: B;
  chosen: boolean;
  /** It is the only one chosen: it has its menu, and a press on a value types there. */
  alone: boolean;
  marked: Marked;
  /** It is being dragged. This is the place it left. */
  ghost?: boolean;
  /** Its sentence. */
  label: string;
  /** Its sentence with everything else the picture says: state, marks, place. */
  aloud: string;
}

export const isSameItem = <P extends object>(before: P, after: P): boolean => isSameBox(before, after);

/** The id of the element, for screen readers: the canvas names the one that is chosen. */
export const itemId = (id: string): string => `wf-item-${id}`;

/** How a step is known to screen readers and to the rest of RightPlace. */
export const itemOf = (id: string, { chosen, label, aloud, depth, marked }: { chosen: boolean; label: string; aloud: string; depth: number; marked?: Marked }) => ({
  ...(marked?.tip !== undefined && marked.at === undefined ? { title: marked.tip } : {}),
  id: itemId(id), role: "treeitem", "aria-label": aloud, "aria-selected": chosen, "aria-level": depth + 1,
  "data-step": id, "data-rp-id": id, "data-rp-type": "workflow.step", "data-rp-label": label,
});

/** The names of classes that hold, with a blank between them. */
export const classes = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
