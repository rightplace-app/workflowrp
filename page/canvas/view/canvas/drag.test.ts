import assert from "node:assert/strict";
import { test } from "node:test";
import { dice, draftAt, draw, randomScript } from "../../layout/layout-testing.ts";
import { idOf, lines, listOf, read } from "../../model/edit-testing.ts";
import { listsOf } from "../../model/read.ts";
import type { Place, Script } from "../../model/types.ts";
import type { Unfinished } from "../../state/types.ts";
import { aroundList, askModel, barOf, besideIt, edgeSpeed, foldedAt, isWhereItWas, loadOf, moveAlong, noticeOf, quickVerdict, spotAt, thingsOf, wayArea, wordsFor } from "./drag.ts";
import type { Load } from "./drag.ts";

const SCRIPT = lines(
  "# Makes the invoices", "", "log 1", "# Prices", "",
  "if $a", "  log 3", "  log 4", "else", "endif",
  "for $one in $all", "  if $b", "    log 7", "  endif", "endfor", "log 8",
);
const script = read(SCRIPT);
const id = (start: string, nth?: number) => idOf(script, start, nth);
const load = (ids: string[], unfinished: Unfinished[] = [], at = script): Load => loadOf(at, unfinished, ids) ?? assert.fail("nothing can be moved");
const then = listOf(script, "if $a"), other = listOf(script, "if $a", 1), loop = listOf(script, "for"), inner = listOf(script, "if $b");
const verdict = (it: Load, place: Place, { copies = false, unfinished = [] as Unfinished[], at = script } = {}) => quickVerdict(at, unfinished, it, place, copies) ?? askModel(at, unfinished, it, place, copies);
const spotIn = (list: string, at: number) => {
  const layout = draw(SCRIPT);
  const [gap] = layout.gaps.filter((one) => one.list === list && one.at === at);
  return { layout, gap: gap ?? assert.fail(`no gap ${list} ${at}`) };
};

test("a block goes with all that is in it, and counts as one", () => {
  const it = load([id("log 8"), id("log 7"), id("for")]);
  assert.deepEqual(it.steps, [id("for"), id("log 8")]);
  assert.deepEqual([thingsOf(it), it.count], [2, 4]);
  assert.ok(it.ghosts.has(id("log 7")) && it.ghosts.has(id("if $b")) && !it.ghosts.has(id("log 1")));
  assert.deepEqual([...it.inside].sort(), [loop, inner, listOf(script, "if $b", 0)].filter((one, at, all) => all.indexOf(one) === at).sort());
});

test("a heading, the first card and a step that is gone can not be dragged", () => {
  assert.equal(loadOf(script, [], []), null);
  assert.equal(loadOf(script, [], [id("# Prices")]), null);
  assert.equal(loadOf(script, [], ["main"]), null);
  assert.equal(loadOf(script, [], [id("log 1"), "gone"]), null);
});

test("an unfinished step inside a block goes along with the block, and one beside it as a step of its own", () => {
  const drafts = [draftAt("d1", "log", loop, 0), draftAt("d2", "log", "main", 0)];
  const it = load([id("for"), "d1", "d2"], drafts);
  assert.deepEqual([it.steps, it.drafts], [[id("for")], ["d2"]]);
  assert.ok(it.ghosts.has("d1"));
});

test("the footer says what is moved", () => {
  const ctx = draw(SCRIPT).ctx;
  assert.equal(noticeOf(ctx, [], load([idOf(ctx.script, "log 8")], [], ctx.script)), "Moving step 8. Esc puts it back");
  assert.equal(noticeOf(ctx, [], load([idOf(ctx.script, "log 8"), idOf(ctx.script, "log 1")], [], ctx.script)), "Moving 2 steps. Esc puts them back");
  assert.match(noticeOf(ctx, [draftAt("d", "log", "main", 0)], load(["d"], [draftAt("d", "log", "main", 0)], ctx.script)), /^Moving “.+”\. Esc puts it back$/);
});

test("the places before and after the step itself are the place it has", () => {
  const items = listsOf(script).get("main")!.list.items;
  const at = items.findIndex((item) => item.id === id("if $a"));
  const it = load([id("if $a")]);
  assert.equal(verdict(it, { list: "main", at }), "same");
  assert.equal(verdict(it, { list: "main", at: at + 1 }), "same");
  assert.equal(verdict(it, { list: "main", at: items.length }), "ok");
  assert.equal(verdict(it, { list: loop, at: 0 }), "ok");
  // A copy may stand beside its step.
  assert.equal(verdict(it, { list: "main", at }, { copies: true }), "ok");
});

test("two steps that stand apart are brought together at any place", () => {
  const items = listsOf(script).get("main")!.list.items;
  const at = items.findIndex((item) => item.id === id("log 1"));
  const apart = load([id("log 1"), id("log 8")]);
  assert.equal(isWhereItWas(script, [], apart, { list: "main", at: at + 1 }), false);
  assert.equal(verdict(apart, { list: "main", at: at + 1 }), "ok");
  const together = load([id("for"), id("log 8")]);
  assert.equal(isWhereItWas(script, [], together, { list: "main", at: items.length }), true);
  assert.equal(isWhereItWas(script, [], together, { list: "main", at: items.length - 1 }), true);
});

test("a function in the list has no card, so the places around it are one place", () => {
  const own = read(lines("log 1", "def a", "  log 2", "enddef", "log 3"));
  const it = load([idOf(own, "log 1")], [], own);
  assert.equal(isWhereItWas(own, [], it, { list: "main", at: 2 }), true);
  assert.equal(isWhereItWas(own, [], it, { list: "main", at: 3 }), false);
});

test("a block can not go into itself, and a list that is gone takes nothing", () => {
  assert.equal(verdict(load([id("for")]), { list: inner, at: 0 }), "no");
  assert.equal(verdict(load([id("for")]), { list: loop, at: 0 }, { copies: true }), "no");
  assert.equal(verdict(load([id("log 1")]), { list: "gone", at: 0 }), "no");
});

test("where the model refuses the step, it is no place", () => {
  // The line with "@" belongs to no step. A step put behind it would get it.
  const own = read(lines("log 1", "if $a", "  log 2", '  @title "Nothing below"', "endif"));
  const list = listOf(own, "if");
  const it = load([idOf(own, "log 1")], [], own);
  assert.equal(verdict(it, { list, at: 1 }, { at: own }), "ok");
  assert.equal(verdict(it, { list, at: 2 }, { at: own }), "no");
  assert.equal(verdict(it, { list, at: 2 }, { at: own, copies: true }), "no");
});

test("a step that is not finished can go anywhere, and be copied", () => {
  const drafts = [draftAt("d", "log", then, 1), draftAt("e", "log", then, 1), draftAt("around", "if", "main", 0, [id("log 1")])];
  const it = load(["d"], drafts);
  assert.equal(verdict(it, { list: "main", at: 0 }, { unfinished: drafts }), "ok");
  assert.equal(verdict(it, { list: "main", at: 0 }, { unfinished: drafts, copies: true }), "ok");
  // The last of those that wait at one place stands there already. The first would go behind the others.
  assert.equal(verdict(load(["e"], drafts), { list: then, at: 1 }, { unfinished: drafts }), "same");
  assert.equal(verdict(it, { list: then, at: 1 }, { unfinished: drafts }), "ok");
});

test("a block that is not finished goes with the steps it stands round, and is no copy", () => {
  const drafts = [draftAt("d", "log", then, 1), draftAt("around", "if", "main", 1, [id("log 1")])];
  const it = load(["around"], drafts);
  assert.deepEqual([it.steps, it.drafts, it.blocks, thingsOf(it)], [[id("log 1")], [], ["around"], 1]);
  assert.equal(verdict(it, { list: then, at: 0 }, { unfinished: drafts }), "ok");
  assert.equal(verdict(it, { list: "main", at: 1 }, { unfinished: drafts }), "same");
  assert.equal(verdict(it, { list: then, at: 0 }, { unfinished: drafts, copies: true }), "no");
});

test("the places above and below each unfinished step are places of their own", () => {
  const { items } = listsOf(script).get("main")!.list;
  const at = items.findIndex((item) => item.id === id("log 8"));
  const drafts = [draftAt("d", "log", "main", at), draftAt("e", "log", "main", at)];
  const [step, one, next] = [load([id("log 8")], drafts), load(["d"], drafts), load(["e"], drafts)];
  const go = (it: Load, before?: string) => verdict(it, { list: "main", at, ...(before === undefined ? {} : { before }) }, { unfinished: drafts });
  assert.deepEqual([go(step), go(step, "e"), go(step, "d")], ["same", "ok", "ok"]);
  assert.deepEqual([go(one), go(one, "e"), go(one, "d")], ["ok", "same", "same"]);
  assert.deepEqual([go(next), go(next, "e"), go(next, "d")], ["same", "same", "ok"]);
  const ctx = { script, catalog: { steps: [], byId: new Map() } } as never;
  assert.match(wordsFor(ctx, drafts, step, { list: "main", at, before: "e" }, false).rest, /not finished/);
  assert.match(wordsFor(ctx, drafts, step, { list: "main", at, before: "d" }, false).rest, /after step/);
});

test("the place nearest to the pointer counts, else the one nearest to the edge of the card", () => {
  const { layout, gap } = spotIn(then, 1);
  const it = load([id("log 8")]);
  const x = gap.x + gap.w / 2, y = gap.y + gap.h / 2;
  const at = (dx: number, dy: number, top = 1e6, zoom = 1) => spotAt(layout, it, { x: x + dx, y: y + dy, top }, zoom);
  assert.deepEqual([at(0, 0)?.list, at(0, 0)?.at], [then, 1]);
  assert.equal(at(-gap.w / 2 - 46, 0)?.list, then);
  assert.equal(at(-1e4, 0), null);
  assert.deepEqual([at(0, 1e5, y)?.list, at(0, 1e5, y)?.at], [then, 1]);
  // 48 pixels on the screen are more of the canvas when it is drawn small.
  assert.equal(spotAt(layout, it, { x: layout.width + 90, y: 20, top: 1e6 }, 1), null);
});

test("inside a block that is moved only its surroundings are offered, as long as there are any near", () => {
  const { layout, gap } = spotIn(inner, 0);
  const it = load([id("for")]);
  const spot = spotAt(layout, it, { x: gap.x + gap.w / 2, y: gap.y + 2, top: 1e6 }, 1);
  assert.ok(spot === null || it.inside.has(spot.list) || spot.list === "main");
});

test("the bar is as wide as the card and lies in the middle of the gap; an empty way takes the step with its box", () => {
  const { layout, gap } = spotIn(then, 1);
  const spot = spotAt(layout, load([id("log 8")]), { x: gap.x + 5, y: gap.y + 2, top: 0 }, 1)!;
  assert.deepEqual(barOf(script, spot), { x: gap.x, y: gap.y + gap.h / 2, w: gap.w, h: 0, isBox: false });
  const add = layout.boxes.find((box) => box.kind === "add" && box.place.list === other)!;
  const empty = spotAt(layout, load([id("log 8")]), { x: add.x + 5, y: add.y + 5, top: 0 }, 1)!;
  assert.deepEqual(barOf(script, empty), { x: add.x, y: add.y, w: add.w, h: add.h, isBox: true });
  const end = layout.boxes.find((box) => box.kind === "add" && box.place.list === "main")!;
  const last = barOf(script, spotAt(layout, load([id("log 1")]), { x: end.x + 5, y: end.y + 5, top: 0 }, 1)!);
  assert.ok(!last.isBox && last.y < end.y);
});

test("the way that lights up lies in its frame and around its steps", () => {
  const layout = draw(SCRIPT);
  assert.equal(wayArea(layout, script, "main"), null);
  for (const [list, frame, step] of [[then, id("if $a"), id("log 3")], [loop, id("for"), id("if $b")], [inner, id("if $b"), id("log 7")]]) {
    const area = wayArea(layout, script, list)!, around = layout.boxOf(frame)!, inside = layout.boxOf(step)!;
    assert.ok(area.x >= around.x && area.x + area.w <= around.x + around.w && area.y > around.y && area.y + area.h <= around.y + around.h, "it leaves the frame");
    assert.ok(area.x <= inside.x && area.x + area.w >= inside.x + inside.w && area.y <= inside.y && area.y + area.h >= inside.y + inside.h, "a step looks out of it");
  }
});

test("a folded block under the pointer is found, but not the one that is dragged", () => {
  const folds = new Set([id("for")]);
  const layout = draw(SCRIPT, { folds });
  const box = layout.boxOf(id("for"))!;
  const at = { x: box.x + 5, y: box.y + 5 };
  assert.equal(foldedAt(layout, load([id("log 1")]), at), id("for"));
  assert.equal(foldedAt(layout, load([id("for")]), at), null);
  assert.equal(foldedAt(layout, load([id("log 1")]), { x: box.x - 5, y: box.y }), null);
});

test("what has to stay open, and what stays where it is", () => {
  const way = listsOf(script).get(inner)!.way!.id;
  assert.ok([way, id("if $b"), id("for")].every((one) => aroundList(script, inner).includes(one)));
  assert.deepEqual(aroundList(script, "main"), []);
  assert.equal(besideIt(script, load([id("log 8")]), { list: then, at: 1 })[0], id("log 3"));
  assert.equal(besideIt(script, load([id("log 3")]), { list: then, at: 1 })[0], listsOf(script).get(then)!.way!.id);
  assert.equal(besideIt(script, load([id("log 8")]), { list: "main", at: 0 }).at(-1), "main");
});

/* ---------------------------------------------------------------- words */

const say = (it: Load, place: Place & { gap?: { above: string | null } }, copies = false, unfinished: Unfinished[] = [], at: Script = script) => {
  const { lead, name, rest } = wordsFor({ ...draw(SCRIPT).ctx, script: at }, unfinished, it, place, copies);
  return `${lead}${name}${rest}`;
};

test("the words at the pointer say where it goes", () => {
  const it = load([id("log 1")]);
  const end = listsOf(script).get("main")!.list.items.length;
  assert.equal(say(it, { list: then, at: 1 }), "Put into Then, after step 3");
  assert.equal(say(it, { list: then, at: 0 }), "Put into Then, at the start");
  assert.equal(say(it, { list: other, at: 0 }), "Put into Otherwise, at the start");
  assert.match(say(it, { list: loop, at: 1 }), /^Put into .+, after step 6$/);
  assert.equal(say(it, { list: "main", at: end }), "Put after step 8");
  assert.equal(say(it, { list: then, at: 1 }, true), "Copy into Then, after step 3");
  assert.equal(say(it, { list: "main", at: end }, true), "Put a copy after step 8");
});

test("a step that is moved itself is not what it will stand behind", () => {
  const it = load([id("log 1"), id("log 3")]);
  assert.equal(say(it, { list: then, at: 1 }), "Put into Then, at the start");
  assert.equal(say(it, { list: then, at: 1 }, true), "Copy into Then, after step 3");
});

test("below a heading the heading is named, and the description of the workflow is no heading", () => {
  const items = listsOf(script).get("main")!.list.items;
  const at = items.findIndex((item) => item.type === "section" && item.text.startsWith("Prices"));
  assert.ok(at > 0);
  assert.equal(say(load([id("log 8")]), { list: "main", at: at + 1 }), "Put below “Prices”");
  const first = items.findIndex((item) => item.id === id("log 1"));
  assert.equal(say(load([id("log 8")]), { list: "main", at: first }), "Put at the start");
});

test("behind a step that is not finished there is no number", () => {
  const drafts = [draftAt("d", "log", then, 1)];
  assert.equal(say(load([id("log 8")], drafts), { list: then, at: 1, gap: { above: "d" } }, false, drafts), "Put into Then, after the step that is not finished");
});

/* ------------------------------------------------------- near an edge */

test("near an edge the canvas moves along, faster the nearer; a card taken up there has to be brought nearer first", () => {
  assert.equal(edgeSpeed(300, 300, 600), 0);
  assert.ok(edgeSpeed(10, 300, 600) < 0 && edgeSpeed(5, 300, 600) < edgeSpeed(20, 300, 600));
  assert.ok(edgeSpeed(595, 300, 600) > 0);
  assert.equal(edgeSpeed(-500, 300, 600), edgeSpeed(-60, 300, 600));
  assert.equal(edgeSpeed(20, 20, 600), 0);
  assert.ok(edgeSpeed(12, 20, 600) < 0);
  assert.equal(edgeSpeed(590, 590, 600), 0);
});

test("it stops where the edge of the canvas can be seen, and never jumps back", () => {
  const paper = { w: 1000, h: 4000 }, view = { w: 800, h: 600 };
  assert.deepEqual(moveAlong({ x: 0, y: 0, zoom: 1 }, 0, 30, paper, view), { x: 0, y: -30, zoom: 1 });
  let camera = { x: 0, y: 0, zoom: 1 };
  for (let turn = 0; turn < 500; turn++) camera = moveAlong(camera, 25, 25, paper, view);
  assert.deepEqual(camera, { x: 800 - 20 - 1000, y: 600 - 60 - 4000, zoom: 1 });
  for (let turn = 0; turn < 500; turn++) camera = moveAlong(camera, -25, -25, paper, view);
  assert.deepEqual(camera, { x: 20, y: 40, zoom: 1 });
  // Somebody had moved it further out than that already.
  assert.equal(moveAlong({ x: 300, y: 0, zoom: 1 }, -25, 0, paper, view).x, 300);
});

/* ------------------------------------------------------------- at random */

test("in any script: what is offered is taken by the model, and no step gets lost", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const roll = dice(seed);
    const layout = draw(randomScript(roll, 12));
    const { script } = layout.ctx;
    const steps = layout.boxes.filter((box) => box.kind === "card" && box.step !== null || box.kind === "frame").map((box) => box.id).filter((one) => loadOf(script, [], [one]));
    if (steps.length === 0) continue;
    for (let turn = 0; turn < 6; turn++) {
      const it = loadOf(script, [], [steps[roll(steps.length)]])!;
      const spot = spotAt(layout, it, { x: roll(Math.ceil(layout.width)), y: roll(Math.ceil(layout.height)), top: roll(Math.ceil(layout.height)) }, 1);
      if (!spot) continue;
      const said = verdict(it, spot, { at: script });
      if (it.inside.has(spot.list)) assert.equal(said, "no");
      if (said === "ok") {
        assert.ok(wordsFor(layout.ctx, [], it, spot, false).rest.length > 0);
        barOf(script, spot);
        wayArea(layout, script, spot.list);
      }
    }
  }
});
