/** The box one draws over empty canvas to choose steps. */
import type { Box, Layout } from "../../layout/types.ts";
import type { Area } from "./camera.ts";

const touches = (a: Area, b: Area): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const holds = (a: Area, b: Area): boolean => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

/** The steps a box stands for: every row of a "Set" card, none for a start card, a heading or a folded way. */
const stepsOf = (box: Box): string[] => {
  if (box.kind === "set") return box.rows.map((row) => row.id);
  if (box.kind === "card") return box.shape === "start" ? [] : [box.id];
  return box.kind === "frame" || (box.kind === "folded" && !box.way) ? [box.id] : [];
};

/**
 * What is chosen by it, in the order in which one reads. A card has to be touched, an open block to be
 * wholly inside. What stands in a chosen block goes with it and is not chosen on its own. `seenAs`: how large
 * a card is drawn, when that is not as large as its box.
 */
export function stepsInBox(layout: Layout, box: Area, seenAs: (one: Box) => Area = (one) => one): string[] {
  const blocks = layout.boxes.filter((one) => one.kind === "frame" && holds(box, one));
  const outer = blocks.filter((one) => !blocks.some((other) => other !== one && holds(other, one)));
  const isUnder = (one: Box) => outer.some((other) => other !== one && holds(other, one));
  return layout.boxes.filter((one) => (one.kind === "frame" ? outer.includes(one) : one.y <= box.y + box.h + 60 && touches(box, seenAs(one)) && !isUnder(one))).flatMap(stepsOf);
}
