/** Dragging in the step list: which row was taken up, and which place lies on which line. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Script } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { ListRow } from "../list-rows.ts";
import { edgeSpeed } from "./drag.ts";
import { foldedRowAt, placesIn, rowPlaceAt, STEP_IN } from "./drag-list.ts";
import type { RowPlace, RowPlaces } from "./drag-list.ts";
import { createDrag } from "./drag-run.ts";
import type { Drag, Point } from "./drag-run.ts";
import { isOwn } from "./press.ts";
import { useGhosts } from "./use-dragged.ts";

export interface ListGround {
  editor: CanvasEditor;
  box: RefObject<HTMLElement | null>;
  script: Script;
  part: string;
  rows: readonly ListRow[];
  tops: readonly number[];
  /** The rows are what a search found, or the script can not be read: then nothing is moved here. */
  still: boolean;
}

export interface ListDragging {
  drag: Drag<RowPlace>;
  dragging: boolean;
  /** The steps whose row is drawn as left. */
  ghosts: ReadonlySet<string>;
  places: RowPlaces | null;
}

export function useListDrag(ground: ListGround): ListDragging {
  const { box, script, part, rows, tops, still } = ground;
  const depth = useRef(0);
  const known = useRef<RowPlaces | null>(null);
  const latest = useRef(ground);
  latest.current = ground;

  const [drag] = useState(() => {
    const inRows = ({ x, y }: Point): Point => {
      const element = latest.current.box.current!;
      const { left, top } = element.getBoundingClientRect();
      return { x: x - left, y: y - top + element.scrollTop };
    };
    const isInside = ({ x, y }: Point): boolean => {
      const { left, top, right, bottom } = latest.current.box.current!.getBoundingClientRect();
      return x >= left && x <= right && y >= top && y <= bottom;
    };
    return createDrag<RowPlace>(() => ({
      editor: latest.current.editor,
      element: () => latest.current.box.current,
      pick({ target }) {
        if (latest.current.still || isOwn(target) || !(target instanceof Element) || target.closest("button")) return null;
        const id = target.closest<HTMLElement>("[data-rp-type='workflow.step']")?.dataset.rpId;
        if (id === undefined) return null;
        const own = latest.current.rows.find((one) => one.kind !== "words" && one.id === id);
        depth.current = own && "depth" in own ? own.depth : 0;
        return [id];
      },
      find(load, at, began) {
        if (!known.current || !isInside(at)) return null;
        return rowPlaceAt(known.current, load, inRows(at).y, depth.current + Math.round((at.x - began.x) / STEP_IN));
      },
      folded: (load, at) => (isInside(at) ? foldedRowAt(latest.current.rows, latest.current.tops, load, inRows(at).y) : null),
      // Opening a block adds rows below it. Nothing above moves.
      hold: () => undefined,
      speed(at, began) {
        const { top, height } = latest.current.box.current!.getBoundingClientRect();
        return { x: 0, y: edgeSpeed(at.y - top, began.y - top, height) / 2 };
      },
      along: (_, dy) => void latest.current.box.current?.scrollBy(0, dy),
      look() {
        const element = latest.current.box.current!;
        const { scrollTop } = element;
        return () => void (element.scrollTop = scrollTop);
      },
      dropped: () => undefined,
    }));
  });

  const { dragging, ghosts } = useGhosts(drag);
  const places = useMemo(() => (dragging && !still ? placesIn(script, rows, tops) : null), [dragging, still, script, rows, tops]);
  known.current = places;
  useLayoutEffect(() => drag.again(), [drag, places]);
  useEffect(() => {
    const element = box.current;
    element?.addEventListener("scroll", drag.again, { passive: true });
    return () => element?.removeEventListener("scroll", drag.again);
  }, [drag, box]);
  // Another part is shown now, or the list goes away.
  useEffect(() => drag.stop, [drag, part]);
  return { drag, dragging, ghosts, places };
}
