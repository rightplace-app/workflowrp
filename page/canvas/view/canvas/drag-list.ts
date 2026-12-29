/**
 * The places between the rows of the step list, for dragging. The list draws one row for each step, so
 * several places can lie on one line: behind the last step of a block, and behind the block itself. The
 * way one drags to the side says which of them is meant.
 */
import { itemOf } from "../../model/identity.ts";
import { listsOf, placeOfStep } from "../../model/read.ts";
import type { Place, Script } from "../../model/types.ts";
import type { ListRow } from "../list-rows.ts";
import { heightOf } from "../list-rows.ts";
import type { Load } from "./drag.ts";
import { NEAR } from "./drag.ts";

/** How far in the list each block sets in what is in it. */
export const STEP_IN = 21;
/** Where the icon of a step that stands in no block begins. */
export const ROW_LEFT = 36;

/** A place on the line at `y`, set in by `depth`. `from`: where the rows of its list begin. */
export interface RowPlace extends Place { y: number; depth: number }

export interface RowPlaces {
  places: RowPlace[];
  /** For each list in sight: from its first row to its last. */
  areas: Map<string, { from: number; to: number; depth: number }>;
}

/** `tops`: where each row begins. Rows that were found by a search do not follow each other, so they have no places. */
export function placesIn(script: Script, rows: readonly ListRow[], tops: readonly number[]): RowPlaces {
  const lists = listsOf(script);
  const ofWay = new Map([...lists.values()].flatMap((one) => (one.way ? [[one.way.id, one] as const] : [])));
  const places: RowPlace[] = [];
  const areas: RowPlaces["areas"] = new Map();
  const open = (list: string, y: number, depth: number) => void areas.set(list, { from: y, to: y, depth });
  /** The row belongs to this list and to all around it. */
  const grow = (list: string | undefined, to: number) => {
    while (list !== undefined) {
      const area = areas.get(list);
      if (area) area.to = to;
      const up = lists.get(list)?.up;
      list = up ? placeOfStep(script, up.id)?.list.id : undefined;
    }
  };
  rows.forEach((row, index) => {
    const [top, bottom] = [tops[index], tops[index] + heightOf(row)];
    const depth = "depth" in row ? row.depth : 0;
    if (row.kind === "way") {
      const way = ofWay.get(row.id);
      if (!row.folded && way) open(way.list.id, bottom, depth);
      return grow(way?.list.id, bottom), grow(way?.up ? placeOfStep(script, way.up.id)?.list.id : undefined, bottom);
    }
    if (row.kind === "words") return;
    const found = row.kind === "step" ? placeOfStep(script, row.id) : row.kind === "section" ? itemOf(script, row.id) : null;
    const isOne = row.kind === "draft" && row.draft.around.length === 0;
    const place: Place | null = found ? { list: found.list.id, at: found.index } : row.kind === "draft" ? { list: row.draft.place.list, at: row.draft.place.at, ...(isOne ? { before: row.id } : {}) } : null;
    if (!place) return;
    if (!areas.has(place.list)) open(place.list, top, depth);
    // A block round steps has no place of its own: above it is above the first of them.
    if (found || isOne) places.push({ ...place, y: top, depth });
    grow(place.list, bottom);
    // "Then" has no row of its own. Its steps begin below the row of the block.
    if (row.kind === "step" && row.fold === "open") open(row.step.ways[0].list.id, bottom, depth + 1);
  });
  for (const [list, { to, depth }] of areas) places.push({ list, at: lists.get(list)!.list.items.length, y: to, depth });
  return { places, areas };
}

/** The place at this height. Of several on one line it is the one that is set in as far as wanted. */
export function rowPlaceAt({ places }: RowPlaces, load: Load, y: number, depth: number): RowPlace | null {
  let best: RowPlace | null = null;
  const far = (one: RowPlace): number => Math.abs(one.y - y);
  for (const one of places) {
    if (load.inside.has(one.list) || far(one) > NEAR) continue;
    if (!best || far(one) < far(best) - 0.5 || (Math.abs(one.y - best.y) < 0.5 && Math.abs(one.depth - depth) < Math.abs(best.depth - depth))) best = one;
  }
  return best;
}

/** The folded block or way whose row is at this height. */
export function foldedRowAt(rows: readonly ListRow[], tops: readonly number[], load: Load, y: number): string | null {
  const row = rows[tops.findLastIndex((top) => top <= y)];
  if (row === undefined || (row.kind !== "step" && row.kind !== "way") || load.ghosts.has(row.id)) return null;
  if (row.kind === "way") return row.folded && !load.ghosts.has(row.block) ? row.id : null;
  return row.fold === "folded" ? row.id : null;
}
