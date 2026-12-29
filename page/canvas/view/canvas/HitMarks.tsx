/**
 * Around the cards of 70% and more: a line around each step that has the words one looks for, and on a
 * folded block how many of them it hides. A `$name` is marked on the card itself, where it stands.
 */
import { memo } from "react";
import type { Box } from "../../layout/types.ts";
import { foundInside, hitsInside } from "../hits.ts";
import type { Hits } from "../hits.ts";
import { classes } from "./item.ts";

export const HitMarks = memo(function HitMarks({ boxes, hits }: { boxes: readonly Box[]; hits: Hits }) {
  return boxes.flatMap((box) => {
    if (box.kind === "set") return box.rows.map((row) => hits.uses.get(row.id) === "words" && <div key={row.id} className="wf-hit" style={{ left: box.x + 2, top: box.y + row.y + 1, width: box.w - 4, height: 26 }} aria-hidden="true" />);
    if (box.kind !== "card" && box.kind !== "frame" && box.kind !== "folded") return [];
    const count = box.kind === "folded" && box.step ? hitsInside(box.step, box.way?.id ?? null, hits) : 0;
    const isHit = !(box.kind === "folded" && box.way) && hits.uses.get(box.id) === "words";
    return [
      isHit && <div key={box.id} className={classes("wf-hit", box.kind === "frame" && "wf-hit--head")} style={{ left: box.x - 3, top: box.y - 3, width: box.w + 6, height: (box.kind === "frame" ? box.head : box.h) + 6 }} aria-hidden="true" />,
      count > 0 && <div key={`${box.id} inside`} className="wf-hits-inside" style={{ left: box.x + 8, top: box.y + box.h - 6 }}>{foundInside(count)}</div>,
    ];
  });
});
