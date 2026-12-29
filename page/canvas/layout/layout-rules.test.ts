/** What holds for the layout of any script: over the samples, the scripts of the other tests, and random ones. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { listsOf, readScript, walk } from "../model/read.ts";
import type { Script } from "../model/types.ts";
import type { Unfinished } from "../state/types.ts";
import { boxesIn, fixesOf, layoutPart, nearestGap, plainMeasure, spotOf } from "./layout.ts";
import { catalog, check, ctxOf, dice, draftAt, randomScript, someFolds } from "./layout-testing.ts";
import type { LayoutInput } from "./types.ts";

function checkAll(script: Script, more: Pick<Partial<LayoutInput>, "folds" | "unfinished" | "adding"> = {}): void {
  for (const part of script.parts) {
    const inPart = (list: string) => listsOf(script).get(list)?.part === part;
    const unfinished = more.unfinished?.filter((one) => inPart(one.place.list));
    const adding = more.adding && inPart(more.adding.place.list) ? more.adding : null;
    check(layoutPart({ ctx: { script, catalog }, part: part.id, measure: plainMeasure, ...more, unfinished, adding }), script, part, { folds: more.folds, unfinished, adding });
  }
}

test("random scripts, open and folded", () => {
  const roll = dice(7);
  for (let round = 0; round < 500; round++) {
    const script = readScript(randomScript(roll, 40));
    checkAll(script);
    checkAll(script, { folds: someFolds(script, roll) });
  }
});

test("random scripts with steps that are not finished", () => {
  const roll = dice(11);
  const entries = ["log", "for", "if", "group", "while", "http.post"].filter((id) => catalog.byId.has(id));
  assert.ok(entries.length >= 4);
  for (let round = 0; round < 400; round++) {
    const script = readScript(randomScript(roll, 25));
    const lists = [...listsOf(script).values()];
    const unfinished: Unfinished[] = [];
    for (let count = 1 + roll(4); count > 0; count--) {
      const { list } = lists[roll(lists.length)];
      const at = roll(list.items.length + 1);
      const around = roll(2) ? list.items.slice(at, at + 1 + roll(3)).filter((item) => item.type === "step").map((item) => item.id) : [];
      unfinished.push(draftAt(`new${count}`, entries[roll(entries.length)], list.id, at, around));
    }
    const { list } = lists[roll(lists.length)];
    checkAll(script, { unfinished });
    checkAll(script, { adding: { place: { list: list.id, at: roll(list.items.length + 1) } } });
  }
});

/** Set it to a JSON file with `script` fields to go through them too: the tests of the language are one. */
const SCRIPTS = process.env.ROBINPATH_SCRIPTS;

test("the scripts of the language's own tests", { skip: SCRIPTS ? false : "ROBINPATH_SCRIPTS is not set" }, () => {
  const texts: string[] = [];
  JSON.parse(readFileSync(SCRIPTS!, "utf8"), (key, value) => {
    if (key === "script" && typeof value === "string") texts.push(value);
    return value;
  });
  assert.ok(texts.length > 0);
  const roll = dice(3);
  for (const text of texts) {
    const script = readScript(text);
    checkAll(script);
    checkAll(script, { folds: someFolds(script, roll) });
  }
});

test("being chosen changes no size and no place", () => {
  const roll = dice(5);
  for (let round = 0; round < 60; round++) {
    const ctx = ctxOf(randomScript(roll, 25));
    const [part] = ctx.script.parts;
    const input = { ctx, part: part.id, measure: plainMeasure };
    const sizes = (chosen: string[]) => layoutPart({ ...input, chosen }).boxes.filter((box) => box.kind !== "more").map(({ kind, id, x, y, w, h }) => [kind, id, x, y, w, h].join(" "));
    const before = sizes([]);
    walk(part, (step) => assert.deepEqual(sizes([step.id]), before));
    // What a chosen block offers lies over nothing.
    walk(part, (step) => check(layoutPart({ ...input, chosen: [step.id] }), ctx.script, part));
  }
});

/** By their numbers: a difference between whole boxes would take minutes to print. */
function same<T>(all: readonly T[], found: readonly T[], wanted: (one: T) => boolean): void {
  assert.deepEqual(found.map((one) => all.indexOf(one)), all.flatMap((one, index) => (wanted(one) ? [index] : [])));
}

test("what is in sight is found as if one had looked at everything", () => {
  const roll = dice(9);
  for (let round = 0; round < 60; round++) {
    const ctx = ctxOf(randomScript(roll, 60));
    const layout = layoutPart({ ctx, part: ctx.script.parts[0].id, measure: plainMeasure });
    for (let at = 0; at < 12; at++) {
      const top = roll(layout.height + 200) - 100;
      const bottom = top + roll(900);
      const seen = boxesIn(layout, top, bottom);
      same(layout.boxes, seen.boxes, (box) => box.y <= bottom && box.y + box.h + (box.kind === "folded" ? 8 : 0) >= top);
      same(layout.lines, seen.lines, (line) => line.top <= bottom && line.bottom >= top);
      same(layout.gaps, seen.gaps, (gap) => gap.y <= bottom && gap.y + gap.h >= top);

      const x = roll(layout.width);
      const spot = nearestGap(layout, x, top, 60);
      const far = (area: { x: number; y: number; w: number; h: number }) => Math.hypot(Math.max(area.x - x, 0, x - area.x - area.w), Math.max(area.y - top, 0, top - area.y - area.h));
      const least = Math.min(...layout.gaps.map(far), ...layout.boxes.filter((box) => box.kind === "add").map(far));
      assert.equal(spot ? far(spot) : null, least <= 60 ? least : null);
    }
    for (const gap of layout.gaps) assert.ok(spotOf(layout, gap)?.gap === gap);
  }
});

/** A long workflow of the usual kind. */
function longScript(steps: number): string {
  const out: string[] = [];
  for (let at = 0; at < steps / 8; at++) {
    out.push(`set $total${at} as ${at}`, `math.add $total${at} ${at} into $sum${at}`, `for $order in $orders${at}`, `  if $order.total > ${at} && $order.status == "paid"`, `    log "Order ${at}" $order.id`, "  else", `    math.multiply $order.total 0.${at} into $tax${at}`, "  endif", "endfor", `# Step ${at}`, `file.write "outbox/${at}.txt" $sum${at}`, `log "Done ${at}"`);
  }
  return `${out.join("\n")}\n`;
}

test("2,000 steps are laid out without waiting, also after a letter was typed", (t) => {
  const text = longScript(2000);
  const ctx = ctxOf(text);
  const [part] = ctx.script.parts;
  assert.ok([...listsOf(ctx.script).values()].reduce((sum, { list }) => sum + list.items.length, 0) >= 2000);
  const input = { ctx, part: part.id, measure: plainMeasure };
  const time = (run: () => void): number => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  layoutPart(input);
  // The best of some: how busy the computer is with other things does not decide.
  const again = Math.min(...Array.from({ length: 9 }, () => time(() => layoutPart(input))));
  // Every step is a new object then, and most of the texts are the same.
  const typed = Array.from({ length: 9 }, (_, at) => {
    const next = { script: readScript(text.replace("Done 100", `Done 100${"!".repeat(at + 1)}`)), catalog, title: "Test" };
    let fixes: ReadonlyMap<string, string> = new Map();
    const finding = time(() => (fixes = fixesOf(next)));
    return { finding, laying: time(() => layoutPart({ ...input, ctx: next, part: next.script.parts[0].id, fixes })) };
  });
  const laying = Math.min(...typed.map((one) => one.laying));
  t.diagnostic(`2,000 steps: ${again.toFixed(1)} ms; after a letter ${laying.toFixed(1)} ms, and ${Math.min(...typed.map((one) => one.finding)).toFixed(1)} ms to find what is left to do`);
  // It takes 3 to 14 ms on a quiet Mac. These limits only catch a layout that has become slow.
  assert.ok(again < 120, `${again} ms`);
  assert.ok(laying < 120, `${laying} ms`);
});
