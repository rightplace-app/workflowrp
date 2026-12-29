/** What the tests of the layout share. Nothing on the page uses it. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeCatalog } from "../model/catalog.ts";
import { listsOf, readScript } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Item, Part, Place, Script } from "../model/types.ts";
import type { Unfinished } from "../state/types.ts";
import { layoutPart, plainMeasure, readingOrder } from "./layout.ts";
import type { Box, Layout, LayoutInput } from "./types.ts";
import { widthOf } from "./wrap.ts";

const modules = JSON.parse(readFileSync(new URL("../../vendor/robinpath-react/src/RobinPathNodes/data/nativeModuleMetadata.json", import.meta.url), "utf8")) as typeof import("../../vendor/robinpath-react/entry.js").nativeModules;
export const catalog = makeCatalog(modules);

export const ctxOf = (text: string): Ctx => ({ script: readScript(text), catalog, title: "Test" });

/** The layout of a part, the workflow itself when none is named. */
export function draw(text: string, more: Partial<LayoutInput> & { name?: string } = {}): Layout & { ctx: Ctx; part: Part } {
  const { name, ...rest } = more;
  const ctx = more.ctx ?? ctxOf(text);
  const part = name === undefined ? ctx.script.parts[0] : ctx.script.parts.find((one) => one.name === name) ?? assert.fail(`no part ${name}`);
  return { ...layoutPart({ ctx, part: part.id, measure: plainMeasure, ...rest }), ctx, part };
}

/** What a box says, in short: `card "Log Hello"`. */
export function told(box: Box): string {
  const words = (lines: { words: { s: string }[] }[]) => lines.map((line) => line.words.map((word) => word.s).join(" ")).join(" / ");
  switch (box.kind) {
    case "card": case "frame": case "way": case "foot": return `${box.kind} ${words(box.lines)}`;
    case "folded": return `folded ${words(box.lines)} | ${box.words.full}`;
    case "set": return `set ${box.rows.map((row) => `${row.name.s}=${row.value.s}`).join(" ")}`;
    case "section": return `section ${box.text}`;
    default: return box.kind;
  }
}

/* ------------------------------------------------------- what always holds */

interface Area { x: number; y: number; w: number; h: number }

const overlap = (a: Area, b: Area): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The edges below a folded block belong to it. */
const areaOf = (box: Box): Area => (box.kind === "folded" ? { ...box, h: box.h + (box.way ? 5 : 8) } : box);

/** The straight pieces of a line. A round corner counts as its two sides. */
function piecesOf(d: string): Area[] {
  const pieces: Area[] = [];
  let [x, y] = [0, 0];
  const to = (nx: number, ny: number) => {
    pieces.push({ x: Math.min(x, nx), y: Math.min(y, ny), w: Math.abs(nx - x), h: Math.abs(ny - y) });
    [x, y] = [nx, ny];
  };
  for (const [, letter, rest] of d.matchAll(/([MHVQ])([^MHVQ]*)/g)) {
    const numbers = rest.trim().split(/\s+/).map(Number);
    assert.ok(numbers.every(Number.isFinite), d);
    if (letter === "M") [x, y] = numbers;
    else if (letter === "H") to(numbers[0], y);
    else if (letter === "V") to(x, numbers[0]);
    else {
      to(numbers[0], numbers[1]);
      to(numbers[2], numbers[3]);
    }
  }
  return pieces;
}

/** Whether a piece of a line goes through the inside of an area. */
const crosses = (piece: Area, area: Area): boolean =>
  piece.x < area.x + area.w - 1 && piece.x + piece.w > area.x + 1 && piece.y < area.y + area.h - 1 && piece.y + piece.h > area.y + 1;

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;

/** Items that have no card of their own. */
const isHidden = (part: Part, list: string, item: Item, index: number): boolean =>
  item.type === "definition" || (item.type === "section" && part.kind === "main" && list === part.list.id && index === 0);

/** Says what is wrong only when something is: these are asked some hundred thousand times. */
function must(holds: unknown, what: () => string): void {
  if (!holds) assert.fail(what());
}

/** Everything that holds for any layout, whatever is in it. */
export function check(layout: Layout, script: Script, part: Part, { folds = new Set(), unfinished = [], adding = null }: Pick<Partial<LayoutInput>, "folds" | "unfinished" | "adding"> = {}): void {
  const { boxes, lines, gaps, width, height } = layout;
  const where = (box: Box) => `${told(box)} at ${box.x} ${box.y} ${box.w} ${box.h}, in ${JSON.stringify(script.text)}`;

  // Every number is a number.
  assert.ok(![...boxes.flatMap(({ x, y, w, h }) => [x, y, w, h]), ...gaps.flatMap(({ x, y, w, h }) => [x, y, w, h]), width, height].some((n) => !Number.isFinite(n)));
  assert.equal(new Set(boxes.map((box) => `${box.kind} ${box.id}${box.kind === "section" ? box.quiet ?? "" : ""}`)).size, boxes.length, `two boxes with one name in ${script.text}`);

  // Everything stands in its frame, below the head, and nothing sticks out of the canvas.
  const frames: Extract<Box, { kind: "frame" }>[] = [];
  const levels: Box[][] = [];
  for (const box of boxes) {
    const area = areaOf(box);
    must(area.x >= -0.01 && area.y >= 0 && area.x + area.w <= width + 0.01 && area.y + area.h <= height, () => `outside of the canvas: ${where(box)}`);
    frames.length = Math.min(frames.length, box.depth);
    if (box.depth > 0) {
      const frame = frames[box.depth - 1];
      must(frame, () => `no frame for ${where(box)}`);
      must(area.x >= frame.x + 8 && area.x + area.w <= frame.x + frame.w - 7.99 && area.y >= frame.y + frame.head && area.y + area.h <= frame.y + frame.h - 8, () => `outside of its frame: ${where(box)}`);
    }
    if (box.kind === "frame") frames[box.depth] = box;
    (levels[box.depth] ??= []).push(box);
  }

  // Nothing of one level lies over something else of it.
  for (const level of levels) {
    const sorted = level.map((box) => ({ box, area: areaOf(box) })).sort((a, b) => a.area.y - b.area.y);
    sorted.forEach(({ box, area }, index) => {
      for (let at = index + 1; at < sorted.length && sorted[at].area.y < area.y + area.h; at++) must(!overlap(area, sorted[at].area), () => `${where(box)} lies over ${told(sorted[at].box)}`);
    });
  }

  // No line goes through a card. A line is in a frame or outside of it.
  const solid = boxes.flatMap((box): { box: Box; area: Area }[] => (box.kind === "frame" ? [{ box, area: { ...box, h: box.head } }] : [{ box, area: areaOf(box) }])).sort((a, b) => a.area.y - b.area.y);
  for (const line of lines) {
    const pieces = piecesOf(line.d);
    for (const piece of pieces) must(piece.y >= line.top - 0.01 && piece.y + piece.h <= line.bottom + 0.01, () => `the line ${line.d} is not between ${line.top} and ${line.bottom}`);
    for (const { box, area } of solid) {
      if (area.y >= line.bottom) break;
      if (area.y + area.h > line.top) must(!pieces.some((piece) => crosses(piece, area)), () => `the line ${line.d} goes through ${where(box)}`);
    }
    if (line.arrow) must(boxes.some((box) => box.kind !== "way" && near(box.y, line.arrow!.y) && near(box.x + box.w / 2, line.arrow!.x)), () => `the arrow ${line.d} points at nothing in ${script.text}`);
    if (line.gap !== null) {
      const gap = gaps[line.gap];
      must(near(gap.x + gap.w / 2, line.arrow!.x) && near(gap.y + gap.h, line.arrow!.y), () => `the gap of ${line.d} is somewhere else`);
    }
  }

  // Widths follow the rules, and every text is inside its card.
  for (const box of boxes) {
    if (box.kind === "card" || box.kind === "set" || box.kind === "add" || box.kind === "write") must(box.w === 300 || box.w === 240, () => where(box));
    if (box.kind === "folded") must(box.way ? box.w === 180 : box.w === 300 || box.w === 240, () => where(box));
    if (box.kind === "frame" && box.w > 480) {
      const inside = boxes.filter((one) => one.depth === box.depth + 1 && overlap(one, box));
      const rooms = inside.flatMap((one) => (one.kind === "way" ? [one.room] : []));
      const needed = rooms.length > 0 ? rooms.reduce((sum, room) => sum + room + 12, 12) : Math.max(...inside.map((one) => one.w)) + 24;
      must(Math.abs(needed - box.w) <= 2, () => `${needed} would do: ${where(box)}`);
    }
    if ("lines" in box && box.kind !== "folded") for (const line of box.lines) must(line.x + widthOf(line.words) <= box.w - 8 + (line.words.some((word) => word.tight) ? 6 : 0) || line.x > 200, () => `too wide: ${JSON.stringify(line.words.map((word) => word.s))} in ${where(box)}`);
    if (box.kind === "card") {
      for (const row of box.rows) must(40 + row.labelW + row.word.w <= box.w - 11.99, () => where(box));
      // From the top to the bottom, and nothing over something else: [where it begins, how high it is].
      const stack = [
        ...box.lines.map((line) => [line.y, line.words[0].key === "title" ? 20 : 22]), box.body && [box.body.y, box.body.h], !box.rows.length && box.more && [box.more.y, 18],
        box.note && [box.note.y, box.note.lines.length * 18], ...box.rows.map((row) => [row.y, 26]), box.rows.length > 0 && box.more && [box.more.y, 18], box.result && [box.result.y, 30], box.fix && [box.fix.y, 30],
      ].filter((one) => Array.isArray(one));
      stack.forEach(([y, h], index) => must(y + h <= (stack[index + 1]?.[0] ?? box.h - 2), () => `the text lies over something in ${where(box)}`));
    }
  }

  // Every place of every list in sight is there once, also the one above each unfinished step.
  const count = new Map<string, number>();
  const keyOf = ({ list, at, before }: Place) => `${list} ${at}${before === undefined ? "" : ` ${before}`}`;
  const add = (place: Place) => count.set(keyOf(place), (count.get(keyOf(place)) ?? 0) + 1);
  gaps.forEach(add);
  for (const box of boxes) if (box.kind === "add" || box.kind === "write") add(box.place);
  const lists = listsOf(script);
  const inSight = new Set([part.list.id, ...unfinished.map((one) => one.id)]);
  for (const box of boxes) if (box.kind === "frame" && box.step) for (const way of box.step.ways) if (box.step.ways.length === 1 || !folds.has(way.id)) inSight.add(way.list.id);
  const wanted = new Set<string>();
  for (const id of inSight) {
    const items = lists.get(id)?.list.items;
    if (!items) continue;
    for (let at = 0; at <= items.length; at++) {
      let real = at;
      while (real < items.length && isHidden(part, id, items[real], real)) real++;
      wanted.add(`${id} ${real}`);
      for (const one of unfinished) if (one.around.length === 0 && one.place.list === id && one.place.at === at) wanted.add(`${id} ${real} ${one.id}`);
    }
  }
  for (const place of wanted) assert.equal(count.get(place) ?? 0, 1, `the place ${place} is there ${count.get(place) ?? 0} times in ${script.text}`);
  for (const [place, times] of count) if (lists.has(place.split(" ")[0])) must(wanted.has(place) && times === 1, () => `nobody knows the place ${place} in ${script.text}`);
  if (adding) assert.equal(boxes.filter((box) => box.kind === "write").length, 1);

  // The arrow keys go the same way whether they ask the layout or the script.
  assert.deepEqual(readingOrder(layout), readingOrder(part, folds, unfinished), script.text);
  for (const id of readingOrder(layout)) must(layout.boxOf(id), () => `no box for ${id}`);
}

/* ---------------------------------------------------------- random scripts */

/** Numbers that look random and are the same every time. */
export function dice(seed: number): (sides: number) => number {
  let state = seed >>> 0;
  return (sides) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * sides);
  };
}

const LINES = [
  'log "Hello"', "set $total as 0", "set $rate as 0.1", 'set $name as "A name that is much longer than a card can show in one line"', "math.add $total 1 into $total",
  "math.multiply $order.total $rate into $tax", 'string.concat "outbox/invoice-" $number ".json" into $path', "makeInvoice $order $number into $invoice", 'file.write "outbox/summary.txt" $text',
  'http.post "https://example.com/v1/orders/42/lines?expand=customer" {number: 1, customer: $name} into $answer', "log $a $b $c $d $e $f $g", 'emit "orders.invoiced" $summary', "json.parse $text into $orders",
  "$order = {number: 1, customer: $name, address: {street: 1}, tags: [\"a\"], gross: 1, net: 2, tax: 3, day: 4, more: 5}", "return", "return $total", "break", "continue", "if $a == 1 then log 1", "$a ~ 5 ~", "", "",
];
const CONDITIONS = ["$count == 0", "$a > 1 && $b < 2", '($count > 100 && $rate > 0.25) || $orders[0].total > 5000', '$status == "a status with a very long name that goes on" && $b', "$a || $b || $c || $d || $e", "(($a && $b) || ($c && $d)) && $e"];

/** The blocks with one way: how they begin and end, and whether `break` has a meaning in them. */
const BLOCKS: [string, string, boolean][] = [
  ["do into $result", "enddo", false], ['do "Load the orders"', "enddo", false], ["do catch $error", "enddo", false], ["catch $error", "endcatch", false],
  ["for $i from 1 to $n by 2", "endfor", true], ["while $count < 3 and not $done", "endwhile", true], ["repeat 3", "endrepeat", true],
  ["array.map $orders into $names with $order $i", "endwith", false],
];

/** A script of any shape: ways in ways, empty ways, notes, titles, steps that are off, `return` in the middle. */
export function randomScript(roll: (sides: number) => number, size: number): string {
  const out: string[] = [];
  let left = size;
  const pick = <T>(all: readonly T[]): T => all[roll(all.length)];
  const list = (indent: string, deep: number, loop: boolean) => {
    const count = roll(deep === 0 ? 14 : 5);
    for (let at = 0; at < count && left > 0; at++, left--) {
      if (roll(9) === 0) out.push(`${indent}# ${pick(["A note", "A longer note that says a lot about why this step is here, and that needs more than one line", "Read the orders"])}`);
      if (roll(14) === 0) out.push(`${indent}# A heading`, "");
      if (roll(16) === 0) out.push(`${indent}@title "${pick(["Load the settings", "A title of a step that is so long that it cannot stand in one line of the card"])}"`);
      if (roll(18) === 0) out.push(`${indent}@disabled`);
      const kind = deep < 5 ? roll(12) : 11;
      const inner = `${indent}  `;
      if (kind === 0 || kind === 1) {
        out.push(`${indent}if ${pick(CONDITIONS)}`);
        list(inner, deep + 1, loop);
        for (let more = roll(3); more > 0; more--) {
          out.push(`${indent}elseif ${pick(CONDITIONS)}`);
          list(inner, deep + 1, loop);
        }
        if (roll(2)) {
          out.push(`${indent}else`);
          list(inner, deep + 1, loop);
        }
        out.push(`${indent}endif`);
      } else if (kind === 2) {
        out.push(`${indent}for $order in $orders`);
        list(inner, deep + 1, true);
        out.push(`${indent}endfor`);
      } else if (kind === 3 && roll(2)) {
        out.push(`${indent}together`);
        for (let more = 1 + roll(4); more > 0; more--) {
          out.push(`${inner}do${roll(2) ? " into $answer" : ""}`);
          list(`${inner}  `, deep + 1, false);
          out.push(`${inner}enddo`);
        }
        out.push(`${indent}endtogether`);
      } else if (kind === 4 && roll(2)) {
        out.push(`${indent}do`);
        list(inner, deep + 1, loop);
        out.push(`${indent}catch $error`);
        list(inner, deep + 1, loop);
        out.push(`${indent}enddo`);
      } else if (kind === 5 || kind === 6) {
        const [head, end, again] = pick(BLOCKS);
        out.push(`${indent}${head}`);
        list(inner, deep + 1, again ? true : loop);
        out.push(`${indent}${end}`);
      } else {
        const line = pick(LINES);
        out.push((line === "break" || line === "continue") && !loop ? "" : line ? `${indent}${line}` : "");
      }
    }
  };
  if (roll(3) === 0) out.push("# What this workflow does", "");
  if (roll(3) === 0) {
    out.push("def makeInvoice $order $number");
    list("  ", 1, false);
    out.push("enddef", "");
  }
  list("", 0, false);
  if (roll(4) === 0) out.push("on \"orders.invoiced\"", "  log $1", "endon");
  list("", 0, false);
  return `${out.join("\n")}\n`;
}

/** Some of the blocks and ways of a script, to fold them. */
export function someFolds(script: Script, roll: (sides: number) => number): Set<string> {
  const folds = new Set<string>();
  for (const [, { up, list }] of listsOf(script)) {
    if (!up) continue;
    if (roll(5) === 0) folds.add(up.id);
    if (roll(4) === 0) folds.add(list.id);
  }
  return folds;
}

/** An unfinished step at a place; with steps that it will hold when there are some. */
export const draftAt = (id: string, entry: string, list: string, at: number, around: string[] = []): Unfinished => ({ id, entry, place: { list, at }, values: {}, result: "", around });
