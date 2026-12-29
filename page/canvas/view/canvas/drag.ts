/**
 * Moving steps by dragging: what goes along, which place is meant, what is said about it. Only numbers and
 * words, so that every rule can be tested without a page. The pointer and the keys are in `drag-run.ts`,
 * the picture in `DragOver.tsx`.
 *
 * Dragging changes the order and nothing else. A place is one of those where a step can be added, too, and
 * the model has the last word about it: where it would refuse the step, nothing is shown.
 */
import { boxesIn, nearestGap } from "../../layout/layout.ts";
import type { Spot } from "../../layout/layout.ts";
import type { Layout } from "../../layout/types.ts";
import { move } from "../../model/edit.ts";
import { rootsOf } from "../../model/edit-lines.ts";
import { countWith, doneTo, numbersOf } from "../../model/names.ts";
import { findStep, listsOf, placeOfStep, walk } from "../../model/read.ts";
import { say, verbOf, waySentence } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Item, Place, Script } from "../../model/types.ts";
import { draftsAt, partedBy, putAmong } from "../../state/drafts.ts";
import { aroundIt } from "../../state/places.ts";
import { copyAt } from "../../state/steps.ts";
import type { Unfinished } from "../../state/types.ts";
import type { Area, Camera, Size } from "./camera.ts";

/** Less than this is a press that was not quite still. A finger is less still than a mouse. */
export const STILL = 6, STILL_TOUCH = 10;
/** So far from a place it still counts, on the screen. */
export const NEAR = 48;
/** So long the pointer rests on a folded block until it opens. */
export const REST = 600;

/* ------------------------------------------------------------ what is moved */

export interface Load {
  /** What the editor is asked to move: steps, and steps that are not finished. */
  ids: readonly string[];
  /** The steps of the script among them, in its order. A block stands for all that is in it, also one that is not in the script yet. */
  steps: readonly string[];
  /** Steps that are not finished, each alone. */
  drafts: readonly string[];
  /** Blocks that are not in the script yet: they go along with the steps they stand round. */
  blocks: readonly string[];
  /** How many steps go, those in a block too: so many are "moved" after the drop. */
  count: number;
  /** These and everything in them: what is left behind, to be drawn as a place that was left. */
  ghosts: ReadonlySet<string>;
  /** The lists that go along. A block can not go into itself. */
  inside: ReadonlySet<string>;
}

/** `null` when one of them is gone, or can not be moved: a heading, the first card. */
export function loadOf(script: Script, unfinished: readonly Unfinished[], ids: readonly string[]): Load | null {
  const isDraft = (id: string) => unfinished.some((one) => one.id === id);
  if (ids.length === 0 || ids.some((id) => findStep(script, id) === null && !isDraft(id))) return null;
  const picked = unfinished.filter((one) => ids.includes(one.id));
  const roots = rootsOf(script, [...ids, ...picked.flatMap((one) => one.around)]);
  const ghosts = new Set<string>(ids);
  const inside = new Set<string>();
  for (const root of roots) {
    ghosts.add(root.id);
    for (const way of root.ways) {
      inside.add(way.list.id);
      walk(way.list, (step) => {
        ghosts.add(step.id);
        for (const { list } of step.ways) inside.add(list.id);
      });
    }
  }
  for (const { id, place } of unfinished) if (inside.has(place.list)) ghosts.add(id);
  const steps = roots.map((root) => root.id);
  const own = picked.filter((one) => !inside.has(one.place.list));
  // The place inside of a block that is not in the script yet has the name of the block.
  for (const { id } of own) inside.add(id);
  const isBlock = (one: Unfinished) => one.around.length > 0;
  return { ids, steps, drafts: own.filter((one) => !isBlock(one)).map((one) => one.id), blocks: own.filter(isBlock).map((one) => one.id), count: countWith(roots) + own.length, ghosts, inside };
}

/** How many things one sees go: a block with all that is in it is one. */
export const thingsOf = ({ ids, steps, drafts, blocks }: Load): number => (blocks.length > 0 ? steps.filter((id) => ids.includes(id)).length : steps.length) + drafts.length + blocks.length;

/** "Moving step 14. Esc puts it back", for the footer. */
export function noticeOf(ctx: Ctx, unfinished: readonly Unfinished[], load: Load): string {
  if (thingsOf(load) > 1) return `Moving ${load.count} steps. Esc puts them back`;
  if (load.steps.length > 0 && load.blocks.length === 0) return `${doneTo(ctx.script, rootsOf(ctx.script, load.steps), "Moving")}. Esc puts it back`;
  const entry = unfinished.find((one) => one.id === (load.blocks[0] ?? load.drafts[0]))?.entry ?? "";
  return `Moving “${ctx.catalog.byId.get(entry)?.name ?? "Step"}”. Esc puts it back`;
}

/* --------------------------------------------------------- whether it may */

/** They stand there already. A function in the list has no card, so a place before it and one behind it look the same. */
export function isWhereItWas(script: Script, unfinished: readonly Unfinished[], load: Load, place: Place): boolean {
  const list = listsOf(script).get(place.list)?.list;
  if (!list) return false;
  const seen = (at: number): number => list.items.slice(0, at).filter((item) => item.type !== "definition").length;
  const drafts = unfinished.filter((one) => load.drafts.includes(one.id));
  // Several can wait at one place, and then their order counts.
  const here = draftsAt(unfinished, place);
  if (load.steps.length === 0) return drafts.every((one) => here.includes(one)) && draftsAt(putAmong(unfinished, drafts, place.before), place).every((one, index) => one === here[index]);
  const places = load.steps.map((id) => placeOfStep(script, id)!);
  if (places.some((one) => one.list !== list)) return false;
  const first = seen(places[0].index);
  const at = seen(place.at);
  return places.every(({ index }, nth) => seen(index) === first + nth) && at >= first && at <= first + places.length
    && drafts.every((one) => one.place.list === place.list && one.place.at >= places[0].index && one.place.at <= places[places.length - 1].index + 1)
    && ((at > first && at < first + places.length) || !passes(script, unfinished, load, place));
}

/** The steps would stand on the other side of one that is not finished, where the script stays what it is. */
const passes = (script: Script, unfinished: readonly Unfinished[], { steps, drafts }: Load, place: Place): boolean => {
  const others = unfinished.filter((one) => !drafts.includes(one.id));
  return partedBy(steps, script, place, others, others) !== others;
};

/** `same`: it stands there already. `no`: it can not stand there. */
export type Verdict = "ok" | "same" | "no";

/** What can be said at once, however long the script is. `null`: the model has to be asked. */
export function quickVerdict(script: Script, unfinished: readonly Unfinished[], load: Load, place: Place, copies: boolean): Verdict | null {
  if (load.inside.has(place.list) || !listsOf(script).has(place.list)) return "no";
  // Of a block that is not finished only its steps could be copied, and that is not what one sees.
  if (copies) return load.blocks.length > 0 ? "no" : load.steps.length === 0 ? "ok" : null;
  if (isWhereItWas(script, unfinished, load, place)) return "same";
  return load.steps.length === 0 ? "ok" : null;
}

/** The same edit that a drop would make, only to see whether it is refused. */
export function askModel(script: Script, unfinished: readonly Unfinished[], load: Load, place: Place, copies: boolean): Verdict {
  const edit = copies ? copyAt(script, load.steps, place) : move(script, load.steps, place);
  if (!edit.ok) return "no";
  return edit.text === script.text && load.drafts.length === 0 && !passes(script, unfinished, load, place) ? "same" : "ok";
}

/* ------------------------------------------------------------- which place */

/** Where the pointer is, and the upper edge of the card that follows it. In the canvas's own pixels. */
export interface Held { x: number; y: number; top: number }

/**
 * The place that is meant: the nearest one to the pointer, else, where there is none, the nearest to the
 * upper edge of the card, because that is what one brings to the line below the last step of a way. A place
 * in the block that is moved only counts when there is no other: then the drop says why it can not be.
 */
export function spotAt(layout: Layout, load: Load, { x, y, top }: Held, zoom: number): Spot | null {
  const far = NEAR / zoom;
  const may = ({ list }: Place) => !load.inside.has(list);
  return nearestGap(layout, x, y, far, may) ?? nearestGap(layout, x, top, far, may) ?? nearestGap(layout, x, y, far);
}

/** Where the drop is shown. `isBox`: the way is empty, and its dashed box takes the step. */
export interface Bar { x: number; y: number; w: number; h: number; isBox: boolean }

export function barOf(script: Script, spot: Spot): Bar {
  const { x, y, w, h, box } = spot;
  if (!box) return { x, y: y + h / 2, w, h: 0, isBox: false };
  if (box.depth > 0 || spot.at === 0) return { x, y, w, h, isBox: true };
  // Under the last step of a part, in the middle of the line down to the box. Below a heading that line is shorter.
  const above = listsOf(script).get(spot.list)?.list.items[spot.at - 1];
  return { x, y: y - (above?.type === "section" ? 10 : 16), w, h: 0, isBox: false };
}

/** The inside of the way this list belongs to; `null` for the steps of a part. */
export function wayArea(layout: Layout, script: Script, list: string): Area | null {
  const { up, way } = listsOf(script).get(list) ?? {};
  const frame = up && layout.boxOf(up.id);
  if (!frame || !way || frame.kind !== "frame") return null;
  const end = frame.y + frame.h;
  const label = layout.boxOf(way.id);
  if (label?.kind === "way") {
    // From where the line splits down to just above where the ways meet.
    const y = label.y - 12;
    return { x: label.x + label.w / 2 - label.room / 2 - 6, y, w: label.room + 12, h: end - 34 - y };
  }
  const y = frame.y + frame.head + 6;
  const foot = boxesIn(layout, end - 38, end - 14).boxes.find((box) => box.kind === "foot" && box.id === up.id);
  return { x: frame.x + 6, y, w: frame.w - 12, h: (foot ? foot.y : end) - 6 - y };
}

/** The folded block or folded way at this point, but none of those that are moved. */
export function foldedAt(layout: Layout, load: Load, { x, y }: { x: number; y: number }): string | null {
  const box = boxesIn(layout, y, y).boxes.find((one) => one.kind === "folded" && x >= one.x && x <= one.x + one.w && y >= one.y && y <= one.y + one.h);
  if (box?.kind !== "folded") return null;
  const isMoved = box.way ? load.inside.has(box.way.list.id) : load.ghosts.has(box.id);
  return isMoved ? null : box.id;
}

/** The blocks and ways that have to stay open so that this list can be seen. */
export function aroundList(script: Script, list: string): string[] {
  const { up, way } = listsOf(script).get(list) ?? {};
  return up && way ? [way.id, up.id, ...aroundIt(script, [], up.id)] : [];
}

/** What is beside the place and stays there, the best first: what stands above it, then the way, the block or the part it is in. By it the canvas knows what must not move when the steps have gone. */
export function besideIt(script: Script, load: Load, { list, at }: Place): string[] {
  const found = listsOf(script).get(list);
  if (!found) return [];
  const { up, way, part } = found;
  const above = found.list.items.slice(0, at).findLast((item) => item.type !== "definition" && !load.ghosts.has(item.id));
  return [...(above ? [above.id] : []), ...(way ? [way.id] : []), up ? up.id : part.id];
}

/* ---------------------------------------------------------------- the words */

/** "Put into ", "Otherwise", ", after step 16". The middle is written bold. */
export interface Said { lead: string; name: string; rest: string }

const LONGEST = 34;
const cut = (text: string): string => ([...text].length > LONGEST ? `${[...text].slice(0, LONGEST - 1).join("").trimEnd()}…` : text);

export function wordsFor(ctx: Ctx, unfinished: readonly Unfinished[], load: Load, place: Place & { gap?: { above: string | null } | null }, copies: boolean): Said {
  const { script } = ctx;
  const { list, up, way } = listsOf(script).get(place.list)!;
  const isUp = (one: Unfinished) => copies || !load.drafts.includes(one.id);
  const here = draftsAt(unfinished, place);
  const next = place.before === undefined ? -1 : here.findIndex((one) => one.id === place.before);
  const isBelowDraft = (next < 0 ? here : here.slice(0, next)).some(isUp) || unfinished.some((one) => one.id === place.gap?.above && one.around.length > 0 && !load.blocks.includes(one.id));
  const where = isBelowDraft ? "after the step that is not finished" : whereIn(script, load, list.items.slice(0, place.at), copies);
  if (!up || !way) return { lead: copies ? "Put a copy " : "Put ", name: "", rest: where };
  const title = up.marks.find((mark) => mark.name === "title")?.text;
  // "Then", "Otherwise". A block with one way only is called by its own name.
  const name = say(waySentence(up, way, ctx)) || title || verbOf(up, ctx);
  return { lead: copies ? "Copy into " : "Put into ", name: cut(name), rest: `, ${where}` };
}

/** What it will stand behind. Steps that are moved themselves do not count: they will not be there any more. */
function whereIn(script: Script, load: Load, before: readonly Item[], copies: boolean): string {
  const item = before.findLast((one) => one.type !== "definition" && (copies || !load.steps.includes(one.id)));
  // The first heading of a workflow is its description, and stands on the first card.
  if (!item || (item.type === "section" && item === script.parts[0].list.items[0])) return "at the start";
  if (item.type === "section") return `below “${cut(item.text.replace(/\s+/g, " ").trim())}”`;
  return `after step ${numbersOf(script).get(item.id)}`;
}

/* ------------------------------------------------------- near an edge */

/** So near to an edge the canvas begins to move along, and so fast at most, in a second. */
const EDGE = 44, FASTEST = 1100;

/**
 * How fast things move along when the pointer is near an edge, in pixels a second; below 0 towards the
 * start. `began` is where the press was: a card that was taken up beside an edge has to be brought nearer
 * to it first.
 */
export function edgeSpeed(at: number, began: number, size: number): number {
  const low = Math.min(EDGE, Math.max(began, 0));
  const high = size - Math.min(EDGE, Math.max(size - began, 0));
  const deep = at < low ? at - low : at > high ? at - high : 0;
  return Math.max(-1, Math.min(1, deep / EDGE)) * FASTEST;
}

/** The canvas moved along, but no further than until its edge can be seen. */
export function moveAlong(camera: Camera, dx: number, dy: number, paper: Size, window: Size): Camera {
  const { zoom } = camera;
  const go = (from: number, by: number, length: number, size: number, start: number, end: number): number => {
    if (by < 0) return Math.min(Math.max(from, start), from - by);
    return Math.max(Math.min(from, size - end - length * zoom), from - by);
  };
  return { zoom, x: go(camera.x, dx, paper.w, window.w, 20, 20), y: go(camera.y, dy, paper.h, window.h, 40, 60) };
}
