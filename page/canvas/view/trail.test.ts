import assert from "node:assert/strict";
import { test } from "node:test";
import { open, said } from "../state/testing.ts";
import { followTrail, goToPart, makerOf, nameAt, nameOfStep } from "./trail.ts";

const SCRIPT = [
  "set $order = {total: 1}", "set $rate = 2", "makeInvoice $order into $invoice", "log $invoice.gross $rate", "log 1", "",
  "def makeInvoice $order", "  math.add $order.total 1 into $gross", "  return $gross", "enddef", "", "def other", "  log 2", "enddef", "",
].join("\n");
const partNamed = (at: ReturnType<typeof open>, name: string) => at.editor.get().script.parts.find((one) => one.name === name)!.id;

test("back leads through the parts one came from, with the same step chosen", () => {
  const at = open(SCRIPT);
  const trail = followTrail(at.editor);
  at.editor.choose(at.id("makeInvoice"));
  at.editor.openPart(partNamed(at, "makeInvoice"));
  at.editor.openPart(partNamed(at, "other"));
  assert.ok(trail.back());
  assert.equal(at.editor.get().part, partNamed(at, "makeInvoice"));
  assert.ok(trail.back());
  assert.equal(at.editor.get().part, "main");
  assert.deepEqual(at.chosen(), ["makeInvoice $order into $invoice"]);
  assert.equal(trail.back(), false, "going back is no way one has gone");
});

test("without a way back one gets to the step that uses the part, else to the workflow", () => {
  const at = open(SCRIPT, { part: "makeInvoice" });
  const trail = followTrail(at.editor);
  assert.ok(trail.back());
  assert.deepEqual(at.chosen(), ["makeInvoice $order into $invoice"]);
  const alone = open(SCRIPT, { part: "other" });
  assert.ok(followTrail(alone.editor).back());
  assert.equal(alone.editor.get().part, "main");
  assert.deepEqual(alone.chosen(), []);
});

test("a part that is gone since is left out", () => {
  const at = open(SCRIPT);
  const trail = followTrail(at.editor);
  at.editor.openPart(partNamed(at, "other"));
  at.editor.openPart(partNamed(at, "makeInvoice"));
  at.editor.removePart(partNamed(at, "other"));
  assert.ok(trail.back());
  assert.equal(at.editor.get().part, "main");
});

test("one is told where back leads, before one goes", () => {
  const at = open(SCRIPT);
  const heard: (string | null)[] = [];
  const trail = followTrail(at.editor, (last) => void heard.push(last && `${last.part} ${last.chosen.length}`));
  at.editor.choose(at.id("makeInvoice"));
  at.editor.openPart(partNamed(at, "makeInvoice"));
  assert.deepEqual(heard, ["main 1"]);
  assert.ok(trail.back());
  assert.equal(heard.at(-1), null);
});

test("from a step one comes to the first card of its function, and from nowhere to nothing chosen", () => {
  const at = open(SCRIPT);
  const part = partNamed(at, "makeInvoice");
  at.editor.choose(at.id("makeInvoice"));
  goToPart(at.editor, part);
  assert.deepEqual([at.editor.get().part, at.editor.get().chosen], [part, [part]]);
  at.editor.openPart("main");
  goToPart(at.editor, part);
  assert.deepEqual([at.editor.get().part, at.editor.get().chosen], [part, []]);
});

test("the name at the cursor, also of a part of it", () => {
  assert.equal(nameAt("$a + $order.total", 8), "$order");
  assert.equal(nameAt("$a + $order.total", 0), "$a");
  assert.equal(nameAt("Total: $a", 0), "$a", "none at the cursor: the first one");
  assert.equal(nameAt("Total", 2), null);
  assert.equal(nameAt("$주문.id", 3), "$주문");
});

test("a name leads to the step that makes it, or to the part that is given it", () => {
  const at = open(SCRIPT);
  const maker = (wanted: string | null) => {
    const found = makerOf(at.editor, wanted);
    return "id" in found ? said(at.editor, found.id) : found.why;
  };
  assert.equal(maker(null), "Choose a step first.");
  at.editor.choose(at.id("log $invoice"));
  assert.equal(maker(null), "makeInvoice $order into $invoice");
  assert.equal(maker("$rate"), "set $rate = 2");
  assert.equal(maker("$nothing"), "No step makes $nothing.");
  assert.equal(maker("$order"), "set $order = {total: 1}", "it is not in this step yet");
  at.editor.choose(at.id("log 1"));
  assert.equal(maker(null), "This step uses no name.");
  at.editor.choose(at.id("math.add"));
  assert.equal(maker(null), "def makeInvoice $order");
});

test("the name of a step is the one it makes, else the first one it reads", () => {
  const at = open(SCRIPT);
  const name = (start: string) => (at.editor.choose(at.id(start)), nameOfStep(at.editor.get()));
  assert.equal(name("makeInvoice"), "$invoice");
  assert.equal(name("log $invoice"), "$invoice");
  assert.equal(name("log 1"), null);
  at.editor.openPart(partNamed(at, "makeInvoice"));
  at.editor.choose(partNamed(at, "makeInvoice"));
  assert.equal(nameOfStep(at.editor.get()), "$order");
});
