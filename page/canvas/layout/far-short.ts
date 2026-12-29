/**
 * The words of a step from far away: one line at the normal size of the text. The card has all of it for
 * its tooltip, so what does not fit is left out in whole words: half a number would be a wrong number.
 */
import { say, sentence, draftSentence } from "../model/sentence.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Step } from "../model/types.ts";
import type { Unfinished } from "../state/types.ts";
import type { Box, Layout, Measure } from "./types.ts";
import { cutText } from "./wrap.ts";

export interface ShortWords {
  /** The sentence with its long text, on one line. */
  text: string;
  icon: string;
  /** The name of what comes out of it. */
  result: string | null;
  /** Where its long text begins. That is somebody's own sentence: cut in the middle, one has to see it. */
  long?: number;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

const known = new WeakMap<Step, { ctx: Ctx; words: ShortWords }>();

/** Its own title leads, as on the card and in the step list. */
export function shortWords(step: Step, ctx: Ctx): ShortWords {
  const kept = known.get(step);
  if (kept?.ctx === ctx) return kept.words;
  const said = sentence(step, ctx);
  const title = step.marks.find((mark) => mark.name === "title")?.text;
  // Of a call the first values say more than its name alone. The entries of an object say nothing without theirs.
  const values = step.kind === "set" ? "" : (said.rows ?? []).slice(0, 3).map(({ atom }) => atom.s).join(", ");
  const start = say(said.atoms);
  const words = { text: title ?? oneLine(`${start} ${said.body?.slice(0, 200) ?? values}`), icon: said.icon, result: said.result?.s ?? null, ...(said.body && title === undefined ? { long: start.length } : {}) };
  known.set(step, { ctx, words });
  return words;
}

export function shortDraft(draft: Unfinished, ctx: Ctx): ShortWords {
  const entry = ctx.catalog.byId.get(draft.entry);
  if (!entry) return { text: draft.entry, icon: "Box", result: draft.result };
  const said = draftSentence(entry, draft.values, draft.result);
  return { text: say(said.atoms), icon: said.icon, result: draft.result };
}

/** These say nothing at the end of a line. A number would stand there without what it counts. */
const LOOSE = / (?:to|by|in|on|and|or|of|with|from|for|the|as|is|at|end|["\d.,]+|[([{])$/;

/** Without words that say nothing at the end, and without half a text in quotes. */
function endWell(words: string): string {
  let text = words;
  for (let next = text.replace(LOOSE, ""); next !== text; next = text.replace(LOOSE, "")) text = next;
  return text;
}

/** As many letters as fit, for the head of a block: a condition says more with each of them. A number is there as a whole or not at all. */
export function shortLetters(whole: string, width: number, measure: Measure): string {
  if (measure(whole, false) <= width) return whole;
  // It ends with the quote that the whole ends with. Where no text is open, that one closes nothing.
  const cut = cutText(whole, width, false, measure).replace(/^([^"]*(?:"[^"]*"[^"]*)*…)"$/, "$1");
  const kept = cut.replace(/…"?$/, "");
  if (kept === cut || !/(^|[\s"([-])[\d.,]*\d$/.test(kept) || !/^[\d.,]/.test(whole.slice(kept.length))) return cut;
  return `${endWell(kept.replace(/[^\s]*$/, "").trimEnd())}…`;
}

/**
 * As many whole words as fit, then what the step makes. `find`: a name that is looked for. When the step
 * has it somewhere else than in its result, it stands at the end instead, for it is why one looks there.
 */
export function shortText({ text, result, long }: Omit<ShortWords, "icon">, find: string | null, width: number, measure: Measure): string {
  if (measure(text, false) <= width) return text;
  const isResult = result !== null && (find === null || result === find || result.startsWith(`${find}.`));
  const tail = isResult ? ` → ${result}` : find !== null ? ` … ${find}` : "…";
  const words = text.split(" ");
  let line = "";
  for (const word of words) {
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer + tail, false) > width) break;
    line = longer;
  }
  line = endWell(line);
  // Not even the first word fits beside its result.
  if (line === "") return shortLetters(text, width, measure);
  if (long !== undefined && line.length > long && tail !== "…") {
    if (measure(`${line}…${tail}`, false) > width) line = endWell(line.slice(0, line.lastIndexOf(" ")));
    if (line.length > long) return `${line}…${tail}`;
  }
  const isOpen = tail === "…" && (line.split("\"").length - 1) % 2 === 1;
  return `${line}${tail}${isOpen ? "\"" : ""}`;
}

/* ------------------------------------------------------------ how wide a card may get */

const rooms = new WeakMap<Layout, Map<string, number>>();

/** No column of steps is wider than this. */
const COLUMN = 720;

/** How wide the way is that each thing stands in, by kind and id, in the canvas's own pixels. */
function roomsOf(layout: Layout): Map<string, number> {
  let found = rooms.get(layout);
  if (found) return found;
  rooms.set(layout, (found = new Map()));
  const around: Extract<Box, { kind: "frame" }>[] = [];
  const ways = new Map<string, { middle: number; room: number }[]>();
  for (const box of layout.boxes) if (box.kind === "way" && box.step) ways.set(box.step.id, [...(ways.get(box.step.id) ?? []), { middle: box.x + box.w / 2, room: box.room }]);
  for (const box of layout.boxes) {
    while (around.length > 0 && !holds(around[around.length - 1], box)) around.pop();
    const outer = around.at(-1);
    const middle = box.x + box.w / 2;
    const way = outer && ways.get(outer.id)?.find((one) => Math.abs(one.middle - middle) < 2);
    found.set(`${box.kind} ${box.id}`, outer ? way?.room ?? outer.w - 24 : COLUMN);
    if (box.kind === "frame") around.push(box);
  }
  return found;
}

const holds = (outer: Box, box: Box): boolean => box.x >= outer.x && box.y >= outer.y && box.x + box.w <= outer.x + outer.w && box.y + box.h <= outer.y + outer.h;

/** Nobody reads a wider line at a glance. */
const WIDE = 360;
/** Border, padding, icon and the gap behind it; the sign for something to do. */
export const SHORT_PAD = 34;
export const SHORT_SIGN = 18;

/**
 * The width of a short card on the screen. It is as wide as its sentence, as far as its way has room, and
 * never narrower than the card itself would be. `whole`: the hit one is at is shown in full, whatever is beside it.
 */
export function shortWidth(layout: Layout, box: Box, text: string, pad: number, zoom: number, whole: boolean, measure: Measure): number {
  const own = box.w * zoom;
  const need = Math.ceil(measure(text, false)) + pad;
  if (whole) return Math.max(own, need);
  const room = Math.max(own, Math.min((roomsOf(layout).get(`${box.kind} ${box.id}`) ?? box.w) * zoom - 2, WIDE));
  return Math.min(room, Math.max(own, need));
}

/** How much room the way of a thing has on the screen. What stands in no block has nothing beside it. */
export const roomOnScreen = (layout: Layout, box: Box, zoom: number): number => (box.depth === 0 ? Infinity : (roomsOf(layout).get(`${box.kind} ${box.id}`) ?? box.w) * zoom);

/** What a short card covers of the canvas: it can be wider and higher than the box it stands for. */
export function shortArea(layout: Layout, box: Box, text: string, zoom: number, measure: Measure): { x: number; y: number; w: number; h: number } {
  const w = shortWidth(layout, box, text, SHORT_PAD, zoom, false, measure) / zoom;
  return { x: box.x + (box.w - w) / 2, y: box.y, w, h: Math.max(box.h, 20 / zoom) };
}
