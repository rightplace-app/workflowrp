import assert from "node:assert/strict";
import { test } from "node:test";
import { stepsOf } from "../model/read.ts";
import { roomOnScreen, SHORT_PAD, shortLetters, shortText, shortWidth, shortWords } from "./far-short.ts";
import { ctxOf, draw } from "./layout-testing.ts";
import { plainMeasure } from "./measure.ts";

const wide = (text: string): number => plainMeasure(text, false);
const first = (script: string) => {
  const ctx = ctxOf(script);
  return shortWords(stepsOf(ctx.script.parts[0].list)[0], ctx);
};
const at = (script: string, width: number, find: string | null = null): string => shortText(first(script), find, width, plainMeasure);

test("a sentence that fits is whole", () => {
  assert.equal(at(`math.multiply $order.total 0.21 into $tax`, 1000), "Multiply $order.total by 0.21");
});

test("no number is left without what it counts, and none is cut", () => {
  const whole = "Multiply $order.total by 0.21";
  for (let width = wide("Multiply → $tax") + 1; width < wide(whole); width++) {
    const text = at(`math.multiply $order.total 0.21 into $tax`, width);
    assert.ok(wide(text) <= width, text);
    assert.match(text, /^Multiply( \$order\.total)? → \$tax$/);
  }
});

test("where there are only letters a number is whole or not there", () => {
  for (let width = 60; width < wide("Set $x to 1234567.25"); width++) {
    const text = at("set $x as 1234567.25", width);
    assert.ok(wide(text) <= width && !/\d/.test(text), text);
  }
});

test("a call says what is handed to it, and an object only what it is", () => {
  const script = "def makeInvoice $order $number $tax\n  return $order\nenddef\nmakeInvoice $one $two $three into $invoice";
  assert.equal(at(script, 1000), "makeInvoice $one, $two, $three");
  assert.equal(at("set $order as {id: 1, status: \"paid\"}", 1000), "Set $order");
});

test("a name that is looked for stands at the end when it is not the result", () => {
  const width = wide("Multiply … $order") + 2;
  assert.equal(at(`math.multiply $order.total 0.21 into $tax`, width, "$order"), "Multiply … $order");
  assert.equal(at(`math.multiply $order.total 0.21 into $tax`, width, "$tax"), "Multiply → $tax");
});

test("a text that is cut still looks like one", () => {
  const text = at(`log "Waiting for the payment of the customer"`, wide(`Log "Waiting for the payment`));
  assert.match(text, /^Log "Waiting.*…"$/);
});

test("where not even the first word has room there are letters", () => {
  assert.match(at(`math.multiply $order.total 0.21 into $tax`, 30), /^M.*…$/);
});

test("a long text that is cut in the middle says so, also before the result", () => {
  const words = { text: "Ask the model Write one friendly sentence about it", result: "$sentence", long: "Ask the model".length };
  const text = shortText(words, null, wide("Ask the model Write one friendly… → $sentence") + 1, plainMeasure);
  assert.equal(text, "Ask the model Write one friendly… → $sentence");
  for (let width = 90; width < wide(words.text); width++) assert.ok(wide(shortText(words, null, width, plainMeasure)) <= width);
});

test("the head of a block is cut in its letters, and no number with them", () => {
  assert.equal(shortLetters("If $count is 12", 1000, plainMeasure), "If $count is 12");
  assert.match(shortLetters("If ($count is more than 2)", wide("If ($count is m…"), plainMeasure), /^If \(\$count is m?…$/);
  for (let width = 40; width < wide("If $count is 12345"); width++) assert.doesNotMatch(shortLetters("If $count is 12345", width, plainMeasure), /\d/);
  const open = "If $count is 0 or $customer is \"Bakery Sole\"";
  assert.match(shortLetters(open, wide("If $count is 0 or $c…"), plainMeasure), /[^"]…$/);
  assert.match(shortLetters(open, wide(open) - 4, plainMeasure), /"Baker[a-z ]*S?[a-z]*…"$/);
});

test("a card grows with its sentence, but stays in its way", () => {
  const layout = draw(`if $status == "paid"\n  string.replace $customer.address.street "Road" "Rd" into $short\nelse\n  log "Open"\nendif\nstring.replace $customer.address.street "Road" "Rd" into $short`);
  const cards = layout.boxes.filter((box) => box.kind === "card" && box.step);
  assert.equal(cards.length, 3);
  const [inWay, , free] = cards;
  const way = layout.boxes.find((box) => box.kind === "way");
  assert.ok(way?.kind === "way");
  const text = shortWords(cards[0].kind === "card" ? cards[0].step! : assert.fail(), layout.ctx).text;
  const width = (box: typeof inWay, whole = false) => shortWidth(layout, box, text, SHORT_PAD, 0.5, whole, plainMeasure);
  assert.ok(width(inWay) <= Math.max(way.room * 0.5 - 2, inWay.w * 0.5));
  assert.ok(width(free) > width(inWay));
  assert.ok(width(inWay, true) >= wide(text) + SHORT_PAD, "the hit one is at is whole");
});

test("a heading in a way has only the way for its words, one on its own all it needs", () => {
  const layout = draw("log 0\n\n# Alone\n\nlog 0\nif $a\n  # A heading in a way\n\n  log 1\nelse\n  # And in the other\n\n  log 2\nendif");
  const [alone, ...inWays] = layout.boxes.filter((box) => box.kind === "section");
  const frame = layout.boxes.find((box) => box.kind === "frame")!;
  assert.equal(inWays.length, 2);
  assert.equal(roomOnScreen(layout, alone, 0.5), Infinity);
  for (const one of inWays) assert.ok(roomOnScreen(layout, one, 0.5) <= frame.w / 2 / 2, `${roomOnScreen(layout, one, 0.5)} of ${frame.w / 2}`);
});
