/** The places beside a step, and what one meets first in it. */
import type { Box, Gap, Layout, Word } from "../../layout/types.ts";
import { listsOf } from "../../model/read.ts";
import type { Part, Place, Script } from "../../model/types.ts";
import { placeAbove, placeBelow, placeNext } from "../../state/drafts.ts";
import type { Unfinished, ValueAt } from "../../state/types.ts";

/** The place alone, without where it is on the canvas. */
export const placeOf = ({ list, at, before }: Place): Place => ({ list, at, ...(before === undefined ? {} : { before }) });

/**
 * Where a step would be added below this one, or above it. The canvas knows it best: it knows steps that
 * are not finished, too, and the first card of a part. Without a step: at the end of the part.
 */
export function placeBeside(layout: Layout, { script, unfinished, folds }: { script: Script; unfinished: readonly Unfinished[]; folds?: ReadonlySet<string> }, part: Part, id: string | null, above = false): Place | null {
  if (id !== null) {
    const inside = above ? null : placeNext(script, unfinished, id, folds);
    if (inside && placeOfList(script, inside.list) === id) return inside;
    const beside = layout.gaps.find((gap: Gap) => (above ? gap.below : gap.above) === id);
    if (beside) return placeOf(beside);
    const place = above ? placeAbove(script, unfinished, id) : placeBelow(script, unfinished, id);
    if (place) return place;
  }
  const end = layout.boxes.findLast((box) => box.kind === "add" && box.place.list === part.list.id);
  if (end?.kind === "add") return end.place;
  return { list: part.list.id, at: part.list.items.length };
}

/** The block a list belongs to. */
const placeOfList = (script: Script, list: string): string | undefined => listsOf(script).get(list)?.up?.id;

const canType = (word: Word): boolean => word.key !== undefined && word.key !== "title" && word.t !== "b" && word.t !== "w";

/** The value Enter begins with: the first one that is still empty, else the first. "Set" has its name there already, so its value comes first. */
export function firstValue(box: Box | null, id: string): ValueAt | null {
  if (!box) return null;
  const at = ({ key, path }: Word): ValueAt => ({ step: id, key: key!, ...(path ? { path: [...path] } : {}) });
  if (box.kind === "set") {
    const row = box.rows.find((one) => one.id === id);
    return row?.value.key === undefined ? null : at(row.value);
  }
  if (box.kind !== "card" && box.kind !== "frame" && box.kind !== "folded") return null;
  if (box.kind === "card" && box.shape === "start") return null;
  const words = [...box.lines.flatMap((line) => line.words), ...(box.kind === "card" ? box.rows.filter((row) => row.to === undefined).map((row) => row.word) : [])].filter(canType);
  const first = words.find((word) => word.t === "g") ?? (box.step?.kind === "set" ? words.find((word) => word.key === "value") : undefined) ?? words[0];
  return first ? at(first) : null;
}

/** Where a step is on the canvas. A row of a "Set" card is a step of its own; of an open block all of it counts. */
export function areaOf(layout: Layout, id: string): { x: number; y: number; w: number; h: number } | null {
  const box = layout.boxOf(id);
  if (!box) return null;
  const row = box.kind === "set" ? box.rows.find((one) => one.id === id) : undefined;
  return row ? { x: box.x, y: box.y + row.y, w: box.w, h: 26 } : { x: box.x, y: box.y, w: box.w, h: box.h };
}
