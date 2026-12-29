/** What a component hears of a drag. While it goes on only the place changes, and nothing but the bar and the words has to be drawn again for it. */
import { useSyncExternalStore } from "react";
import type { Place } from "../../model/types.ts";
import type { Drag, Dragged } from "./drag-run.ts";

const NOTHING: ReadonlySet<string> = new Set();

export const useDragged = <P extends Place>(drag: Drag<P>): Dragged<P> | null => useSyncExternalStore(drag.subscribe, drag.get);

/** Whether something is dragged, and the steps whose place is to be drawn as left. With Option a copy goes, and the steps stay. */
export function useGhosts<P extends Place>(drag: Drag<P>): { dragging: boolean; ghosts: ReadonlySet<string> } {
  const dragging = useSyncExternalStore(drag.subscribe, () => drag.get() !== null);
  const ghosts = useSyncExternalStore(drag.subscribe, () => {
    const now = drag.get();
    return now && !now.copies ? now.load.ghosts : NOTHING;
  });
  return { dragging, ghosts };
}
