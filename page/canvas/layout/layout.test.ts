import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../model/types.ts";
import { check, ctxOf, draftAt, draw, told } from "./layout-testing.ts";
import { fixesOf, layoutPart, plainMeasure } from "./layout.ts";
import { reachedIn } from "./order.ts";
import type { Box, Gap, Layout } from "./types.ts";

type Of<K extends Box["kind"]> = Extract<Box, { kind: K }>;
const all = <K extends Box["kind"]>(layout: Layout, kind: K): Of<K>[] => layout.boxes.filter((box): box is Of<K> => box.kind === kind);
const one = (layout: Layout, start: string): Box => layout.boxes.find((box) => told(box).startsWith(start)) ?? assert.fail(`no ${start} in\n${layout.boxes.map(told).join("\n")}`);
const says = (layout: Layout): string[] => layout.boxes.map(told);
const places = (gaps: readonly Gap[]): string[] => gaps.map((gap) => `${gap.list} ${gap.at}`);
const ids = (items: readonly Item[]): string[] => items.map((item) => item.id);

/** The workflow of the approved pictures, with a line between a heading and what follows it. */
const ORDERS = `# Makes an invoice for every paid order of the day and tells the team how it went

def makeInvoice $order $number $tax
  $gross = $order.total + $tax
  return $gross
enddef

on "orders.invoiced"
  log "Told the team:" $1
endon

# Load the orders

set $taxRate as 0.1
set $nextNumber as 1001
set $total as 0
file.read "orders/today.json" into $text
json.parse $text into $orders
array.length $orders into $count

# Stop early when there is nothing to do

if $count == 0
  log "No orders today"
  return
endif

# Make an invoice for every paid order

for $order in $orders
  if $order.status == "paid"
    math.multiply $order.total $taxRate into $tax
    makeInvoice $order $nextNumber $tax into $invoice
    math.add $nextNumber 1 into $nextNumber
    math.add $total $invoice.gross into $total
  else
    log "Waiting for payment:" $order.id
  endif
endfor

# Tell the team

string.concat "Invoiced today: " $total into $summary
emit "orders.invoiced" $summary
log "Done"
`;

test("the workflow of the pictures stands where the pictures show it", () => {
  // These numbers are what the script of the mockup gives for the same steps and the same widths of letters.
  const layout = draw(ORDERS);
  assert.deepEqual([layout.width, layout.height], [660, 2076]);
  assert.deepEqual(layout.boxes.map((box) => `${"  ".repeat(box.depth)}${box.kind} ${box.x} ${box.y} ${box.w} ${box.h}`), [
    "card 180 0 300 146",
    "section 277 166 106 22",
    "set 180 208 300 120",
    "card 180 360 300 66",
    "card 180 458 300 66",
    "card 180 556 300 66",
    "section 203 642 254 22",
    "frame 168 684 324 186",
    "  card 180 752 300 36",
    "  card 180 820 300 36",
    "section 209 890 242 22",
    "frame 0 932 660 770",
    "  frame 12 1000 636 632",
    "    way 140 1058 68 26",
    "    card 24 1118 300 88",
    "    card 24 1238 300 146",
    "    card 24 1416 300 66",
    "    card 24 1514 300 66",
    "    way 434 1058 104 26",
    "    card 336 1118 300 58",
    "  foot 263 1664 134 26",
    "section 285 1722 90 22",
    "card 180 1764 300 88",
    "card 180 1884 300 58",
    "card 180 1974 300 36",
    "add 180 2042 300 34",
  ]);
  const lines = layout.lines.map((line) => line.d);
  for (const line of ["M330 1036V1046", "M330 1046H182Q174 1046 174 1054V1058", "M330 1046H478Q486 1046 486 1054V1058", "M174 1580V1612Q174 1620 182 1620H330", "M330 1632V1659"]) assert.ok(lines.includes(line), line);
  // The short way is a long line with nothing on it.
  assert.equal(layout.lines.find((line) => line.d === "M486 1176V1612Q486 1620 478 1620H330")?.look, "soft");
  check(layout, layout.ctx.script, layout.part);
});

test("the first card has what a part gets and what it holds, with ways to go there", () => {
  const start = all(draw(ORDERS), "card")[0];
  assert.equal(start.shape, "start");
  assert.equal(start.step, null);
  assert.deepEqual(start.rows.map((row) => [row.word.s, row.icon, row.to !== undefined]), [["makeInvoice", "SquareFunction", true], ["on orders.invoiced", "Zap", true]]);
  assert.match(start.note?.full ?? "", /^Makes an invoice/);
  const inside = draw(ORDERS, { name: "makeInvoice" });
  assert.ok(all(inside, "card")[0].rows.some((row) => row.step !== undefined), "from where it is called");
  // It ends with `return`: there is a place behind it, and no box to add a step that is never reached.
  assert.equal(all(inside, "add").length, 0);
  assert.equal(inside.gaps.at(-1)?.at, inside.part.list.items.length);
  check(inside, inside.ctx.script, inside.part);
});

test("what follows an end is kept, and said once", () => {
  const layout = draw("if $a\n  return\n  log 1\n  if $b\n    log 2\n  endif\nelse\n  log 3\nendif\nlog 4\n");
  assert.equal(says(layout).filter((text) => text === "section Never reached").length, 1);
  const state = (start: string) => (one(layout, start) as Of<"card">).state;
  assert.deepEqual(["card Log 1", "frame If $b", "card Log 2", "card Log 3", "card Log 4"].map(state), ["never", "never", "never", "", ""]);
  const end = one(layout, "card End the workflow");
  assert.ok(!layout.lines.some((line) => line.top === end.y + end.h && line.d.startsWith(`M${end.x + end.w / 2} `)), "a line goes on after the end");

  const every = draw("if $a\n  return\nelse\n  return\nendif\nlog 1\n");
  assert.equal((one(every, "card Log 1") as Of<"card">).state, "never");
  const not = (text: string) => assert.ok(!says(draw(text)).includes("section Never reached"), text);
  not("if $a\n  return\nendif\nlog 1\n");
  not("for $a in $b\n  break\nendfor\nlog 1\n");
});

test("Set steps share a card only when nothing is between them", () => {
  const sets = (text: string) => says(draw(text)).slice(1, -1);
  assert.deepEqual(sets("set $a as 1\nset $b as 2\n"), ["set $a=1 $b=2"]);
  assert.deepEqual(sets("set $a as 1\n# why\nset $b as 2\n"), ["card Set $a to 1", "card Set $b to 2"]);
  assert.deepEqual(sets("set $a as 1\nset $b as 2 # why\n"), ["card Set $a to 1", "card Set $b to 2"]);
  assert.deepEqual(sets("set $a as 1\n@title \"B\"\nset $b as 2\n"), ["card Set $a to 1", "card B / Set $b to 2"]);
  assert.deepEqual(sets("set $a as 1\n# Next\n\nset $b as 2\n"), ["card Set $a to 1", "section Next", "card Set $b to 2"]);

  const layout = draw("set $a as 1\nset $b as 2\nset $c as 3\n");
  const [card] = all(layout, "set");
  assert.deepEqual([card.h, card.title, card.rows.map((row) => row.y)], [120, "Set 3 values", [34, 60, 86]]);
  // Something can be dropped between two rows, but no "+" comes there.
  assert.deepEqual(layout.gaps.map((gap) => [gap.at, gap.row ?? false]), [[0, false], [1, true], [2, true]]);
  assert.equal(layout.boxOf(card.rows[1].id), card);

  const { ctx } = layout;
  const apart = draw("", { ctx, unfinished: [draftAt("new", "log", "main", 1)] });
  assert.deepEqual(says(apart).slice(1, -1), ["card Set $a to 1", "card Log value", "set $b=2 $c=3"]);
});

test("a step that is not finished stands at its place, and one can add above it and below it", () => {
  const ctx = ctxOf("log 1\nlog 2\n");
  const unfinished = [draftAt("new", "log", "main", 1)];
  const layout = draw("", { ctx, unfinished });
  assert.deepEqual(says(layout), ["card Test", "card Log 1", "card Log value", "card Log 2", "add"]);
  assert.equal((layout.boxOf("new") as Of<"card">).state, "unfinished");
  assert.deepEqual(places(layout.gaps), ["main 0", "main 1", "main 1"]);
  const [first, second] = ids(layout.part.list.items);
  assert.deepEqual(layout.gaps.slice(1).map(({ before, above, below }) => [before, above, below]), [["new", first, "new"], [undefined, "new", second]]);
  const between = draw("", { ctx, unfinished, adding: { place: { list: "main", at: 1, before: "new" } } });
  assert.deepEqual(says(between), ["card Test", "card Log 1", "write", "card Log value", "card Log 2", "add"]);
  check(layout, ctx.script, layout.part, { unfinished });
});

test("an unfinished block goes round the steps it will hold", () => {
  const ctx = ctxOf("log 1\nlog 2\nlog 3\nlog 4\n");
  const [, second, third] = ids(ctx.script.parts[0].list.items);
  const unfinished = [draftAt("new", "for", "main", 1, [second, third])];
  const layout = draw("", { ctx, unfinished });
  assert.deepEqual(layout.boxes.map((box) => `${box.depth} ${told(box)}`), ["0 card Test", "0 card Log 1", "0 frame For each item in list", "1 card Log 2", "1 card Log 3", "1 foot Next one", "0 card Log 4", "0 add"]);
  const frame = layout.boxOf("new") as Of<"frame">;
  assert.deepEqual([frame.state, frame.step, frame.count], ["unfinished", null, "2 steps"]);
  check(layout, ctx.script, layout.part, { unfinished });

  // Without steps it has a box to add the first, in a list that is not in the script yet.
  const empty = draw("", { ctx, unfinished: [draftAt("new", "if", "main", 4)] });
  assert.deepEqual(all(empty, "add").map((box) => box.place), [{ list: "new", at: 0 }, { list: "main", at: 4 }]);
});

test("the card in which one writes takes the place of what was there", () => {
  const ctx = ctxOf("log 1\nif $a == 1\nendif\n");
  const [, block] = ctx.script.parts[0].list.items;
  assert.ok(block.type === "step");
  const at = (list: string, index: number) => says(draw("", { ctx, adding: { place: { list, at: index } } }));
  assert.deepEqual(at("main", 1), ["card Test", "card Log 1", "write", "frame If $a is 1", "add", "add"]);
  assert.deepEqual(at("main", 2), ["card Test", "card Log 1", "frame If $a is 1", "add", "write"]);
  assert.deepEqual(at(block.ways[0].list.id, 0), ["card Test", "card Log 1", "frame If $a is 1", "write", "add"]);
  assert.deepEqual(says(draw("", { adding: { place: { list: "main", at: 0 } } })), ["card Test", "write"]);
});

test("folded, a block says what is in it, and keeps its sign", () => {
  const text = "if $a == 1\n  log 1\n  math.add 1 $gone into $b\nelse\n  log 2\nendif\nlog 3\n";
  const ctx = ctxOf(text);
  const [block] = ctx.script.parts[0].list.items;
  assert.ok(block.type === "step");
  const folded = draw("", { ctx, folds: new Set([block.id]) });
  const [card] = all(folded, "folded");
  assert.deepEqual([card.id, card.way, card.w, card.sign], [block.id, null, 300, true]);
  assert.match(card.words.full, /Otherwise: 1 step/);
  assert.equal(folded.boxOf(block.ways[0].list.items[0].id), null);
  assert.equal(folded.boxes.length, 4);

  const way = draw("", { ctx, folds: new Set([block.ways[1].id]) });
  assert.deepEqual(all(way, "folded").map((box) => [box.id, box.w, box.words.lines]), [[block.ways[1].id, 180, ["1 step: Log 2"]]]);
  assert.equal(way.boxOf(block.ways[1].id)?.kind, "way");
  assert.equal(all(way, "way")[1].folded, true);
});

test("the chosen block offers one more way, and a card says who uses its result", () => {
  const ctx = ctxOf("if $a == 1\n  log 1\nelse\n  log 2\nendif\nmath.add 1 2 into $b\nlog $b $b\nlog $b\n");
  const [block, sum] = ids(ctx.script.parts[0].list.items);
  const more = all(draw("", { ctx, chosen: [block] }), "more");
  assert.deepEqual(more.map((box) => [box.id, box.text, box.w, box.h]), [[block, "Way", 64, 26]]);
  assert.equal(all(draw("", { ctx }), "more").length, 0);
  const used = (chosen: string[]) => (draw("", { ctx, chosen }).boxOf(sum) as Of<"card">).result?.used;
  assert.deepEqual([used([sum]), used([])], ["used by 2 steps", ""]);
});

test("a long name of a result gives way to \"used by 1 step\", and is kept for the tooltip", () => {
  const name = "$aNameOfAResultThatIsLong";
  const ctx = ctxOf(`math.add 1 2 into ${name}\nlog ${name}\n`);
  const [sum] = ids(ctx.script.parts[0].list.items);
  const card = (chosen: string[]) => draw("", { ctx, chosen }).boxOf(sum) as Of<"card">;
  const [open, shut] = [card([sum]), card([])];
  assert.equal(shut.result!.word.s, name);
  assert.deepEqual([open.result!.word.full, open.result!.used, open.h], [name, "used by 1 step", shut.h]);
  assert.ok(40 + open.result!.word.w + 8 + plainMeasure(open.result!.used, false) + 12 <= open.w, "both have room beside each other");
});

test("what a card has no room for is kept whole", () => {
  const title = "A title that is so long that three lines of a card are not enough for all of it, and so it ends in the middle of what somebody wanted to say about it here";
  const card = one(draw(`@title "${title}"\nmyOwnFunction a_label_that_is_much_too_long=1 b=2\n@title "Short"\nlog 1\n`), "card A title") as Of<"card">;
  assert.ok(card.lines.filter((line) => line.words[0].key === "title").every((line) => line.words[0].full === title));
  const [long, short] = card.rows;
  assert.deepEqual([long.full, short.full], ["a_label_that_is_much_too_long", undefined]);
  assert.equal((one(draw('@title "Short"\nlog 1\n'), "card Short") as Of<"card">).lines[0].words[0].full, undefined);
});

test("a folded way in which something is left to do has the sign, and room for it", () => {
  const ctx = ctxOf("if $a == 1\n  log 1\nelse\n  math.add 1 $gone into $b\n  log $b $b $b\nendif\n");
  const [block] = ctx.script.parts[0].list.items;
  assert.ok(block.type === "step");
  const [first, second] = block.ways.map((way) => all(draw("", { ctx, folds: new Set([way.id]) }), "folded")[0]);
  assert.deepEqual([first.sign, second.sign], [false, true]);
  assert.ok(second.words.lines.every((line) => second.words.x + plainMeasure(line, false) <= second.w - 2 - 24), second.words.lines.join(" / "));
});

test("a condition with brackets is set in, with a rail for every bracket", () => {
  const layout = draw("if ($count > 100 && $rate > 0.25) || $orders[0].total > 5000\n  log 1\nendif\n", { fixes: new Map() });
  const [frame] = all(layout, "frame");
  assert.deepEqual(frame.lines.map((line) => line.words.map((word) => word.s).join(" ")), ["If", "$count is more than 100", "and $rate is more than 0.25", "or $orders[0].total is more than 5000"]);
  assert.deepEqual([frame.rails.length, frame.rails[0].h, frame.head], [1, 38, 80]);
  assert.equal(all(draw("if (($a && $b) || $c) && $d\nendif\n"), "frame")[0].rails.length, 2);
  const many = all(draw("if $a == 1 || $b == 1 || $c == 1 || $d == 1\nendif\n"), "frame")[0];
  assert.equal(told(many).split(" / ").at(-1), "+1 more test");
});

test("ways side by side: three are narrower, the way after a failure is dashed, together has bars", () => {
  const three = draw("if $a\n  log 1\nelseif $b\n  log 2\nelse\n  log 3\nendif\n");
  assert.deepEqual(all(three, "card").slice(1).map((box) => box.w), [240, 240, 240]);
  assert.equal(three.width, 3 * 240 + 2 * 12 + 24);
  const looks = (text: string) => new Set(draw(text).lines.map((line) => line.look));
  assert.ok(looks("do\n  log 1\ncatch $error\n  log 2\nenddo\n").has("dash"));
  const bars = draw("together\n  do\n    log 1\n  enddo\n  do\n    log 2\n  enddo\nendtogether\n").lines.filter((line) => line.look === "bar");
  assert.equal(bars.length, 2);
  const empty = draw("together\nendtogether\n");
  assert.deepEqual([all(empty, "frame").length, all(empty, "card").length], [0, 2]);
});

test("what is left to do makes a card higher, and says so on every frame around it", () => {
  const layout = draw("for $a in $list\n  if $a\n    log $gone\n  endif\nendfor\n");
  const card = one(layout, "card Log $gone") as Of<"card">;
  assert.match(card.fix?.text ?? "", /\$gone/);
  assert.equal(card.h, 66);
  assert.deepEqual(all(layout, "frame").map((frame) => frame.sign), [true, true]);
  assert.deepEqual(all(draw("log 1\nif 1 == 1\n  log 2\nendif\n"), "frame").map((frame) => frame.sign), [false]);
  // The caller can bring its own.
  const { ctx } = layout;
  assert.equal((one(draw("", { ctx, fixes: new Map() }), "card Log $gone") as Of<"card">).fix, null);
});

test("a step with “@disabled” is not shown as off while it runs, and says so", () => {
  const layout = draw("@disabled\nmath.add 1 2 into $b\n@disabled\nif 1 == 1\n  log $b\nendif\n@disabled false\nlog 2\n");
  const [card, last] = ["card Add 2 to 1", "card Log 2"].map((start) => one(layout, start) as Of<"card">);
  assert.deepEqual([card.state, card.result !== null], ["", true]);
  assert.match(card.fix!.text, /^It runs: /);
  const [frame] = all(layout, "frame");
  assert.equal(frame.state, "");
  assert.match(frame.fix!.text, /^It runs: /);
  assert.equal(last.fix, null);
  // What stands after it is never reached, as it is for the program.
  assert.ok(says(draw("@disabled\nreturn\nlog 1\n")).includes("section Never reached"));
});

test("many values: the first few, then how many more", () => {
  const card = all(draw("log 1\nhttp.post \"https://example.com/a\" {a: 1} {b: 2} {c: 3} {d: 4} {e: 5}\n"), "card").at(-1)!;
  assert.ok(card.rows.length <= 4);
  const entries = Array.from({ length: 12 }, (_, at) => `k${at}: ${at}`).join(", ");
  const object = all(draw(`$a = {${entries}}\n`), "card").at(-1)!;
  assert.deepEqual([object.rows.length, object.more?.text], [7, "+5 more"]);
});

test("a function with other values under the same name is not mixed up with what was kept", () => {
  const before = draw("def pay $order $day $by\n  log 1\nenddef\npay 5 6 7\n");
  const after = draw("def pay $person $day $by\n  log 1\nenddef\npay 5 6 7\n");
  const label = (layout: Layout) => all(layout, "card").at(-1)!.rows.map((row) => row.label);
  assert.deepEqual([label(before), label(after)], [["order", "day", "by"], ["person", "day", "by"]]);
});

test("the amber line depends on the steps around a step, and a function that never runs says so", () => {
  const ctx = ctxOf("$l = [2, 1]\narray.sort $l into $a\narray.sort $l\nlog $a\n\ndef print $x\n  return $x\nenddef\n");
  const fixes = fixesOf(ctx);
  const [, kept, lost] = ctx.script.parts[0].list.items;
  assert.equal(fixes.has(kept.id), false);
  assert.match(fixes.get(lost.id) ?? "", /not kept/);
  const own = ctx.script.parts.find((part) => part.name === "print")!;
  const drawn = layoutPart({ ctx, part: own.id, measure: plainMeasure }).boxOf(own.id);
  assert.match((drawn?.kind === "card" && drawn.fix?.text) || "", /a step "print" of its own/);
});

test("what a function gives back leaves out a return that is never reached", () => {
  const backs = (text: string): string[] => {
    const { script } = ctxOf(text);
    return reachedIn(script.parts.find((part) => part.kind === "def")!.list, "return").map(({ lines }) => script.text.slice(lines.from, lines.to).trim());
  };
  assert.deepEqual(backs("def f $a\nreturn $a\nlog 1\nreturn 2\nenddef"), ["return $a"]);
  assert.deepEqual(backs("def f $a\nif $a > 1\nreturn 1\nreturn 2\nelse\nreturn 3\nendif\nreturn 4\nenddef"), ["return 1", "return 3"], "both ways end");
  assert.deepEqual(backs("def f $a\nif $a > 1\nreturn 1\nendif\nfor $x in $a\nbreak\nreturn 2\nendfor\nreturn 3\nenddef"), ["return 1", "return 3"]);
});

test("folded, a block shows what it is for, above what is counted in it", () => {
  const text = (about: string) => [...(about ? [`@desc "${about}"`] : []), "do", "  log 1", "  log 2", "enddo"].join("\n");
  const folded = (about: string) => {
    const ctx = ctxOf(text(about));
    const block = ctx.script.parts[0].list.items[0];
    return all(draw("", { ctx, folds: new Set([block.id]) }), "folded")[0];
  };
  const [plain, said, long] = [folded(""), folded("Gets the orders of today"), folded("many words ".repeat(60).trim())];
  assert.equal(plain.about, null);
  assert.deepEqual(said.about?.lines, ["Gets the orders of today"]);
  assert.ok(said.about!.y + 18 <= said.words.y && said.words.y + 18 <= said.h && said.h > plain.h);
  assert.equal(long.about?.lines.length, 5);
  assert.ok(long.about!.lines[4].endsWith("…"));
  assert.deepEqual(folded("First\\nSecond\\n\\nThird").about?.lines, ["First", "Second", "Third"]);
  assert.deepEqual(folded("1\\n2\\n3\\n4\\n5\\n6").about?.lines, ["1", "2", "3", "4", "5 …"]);
});
