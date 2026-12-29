import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "../../layout/layout-testing.ts";
import { sentence } from "../../model/sentence.ts";
import { findStep } from "../../model/read.ts";
import { heldAt } from "../../state/values.ts";
import { open } from "../../state/testing.ts";
import type { ValueAt } from "../../state/types.ts";
import { typedIn } from "./typed.ts";

/** What the card of the first step says while this is typed at a place of it. */
function said(line: string, at: Omit<ValueAt, "step">, text: string): string {
  const { editor } = open([line, ...(line.startsWith("for ") ? ["  log 1", "endfor"] : [])]);
  const { script } = editor.get();
  const id = script.parts[0].list.items[0].id;
  const place = { step: id, ...at };
  assert.equal(editor.startTyping(place, "panel"), true);
  editor.type(text);
  const { atoms } = sentence(findStep(script, id)!, editor.ctx());
  const preview = editor.preview();
  if (!preview) return "(as it was)";
  const next = typedIn(atoms, place, preview, heldAt({ ctx: { script, catalog }, unfinished: [] }, { step: id, key: at.key })!.text);
  return atoms.flatMap((atom) => (next.has(atom) ? next.get(atom) ?? [] : atom.s)).join(" ").replace(/\s+/g, " ").trim();
}

test("a value on the card is the one that is typed in the panel", () => {
  assert.equal(said("math.multiply $a 2 into $x", { key: "arg:1" }, "35"), "Multiply $a by 35");
  assert.match(said("set $x as 1", { key: "value" }, "2"), /^Set \$x to 2$/);
});

test("a number typed halfway changes nothing on the card, for nothing would be written", () => {
  assert.equal(said("set $x as 1", { key: "value" }, "2."), "(as it was)");
});

test("a condition of the same shape is said in its own words", () => {
  const line = "set $x as $a > 1";
  assert.ok(said(line, { key: "value" }, "$a > 7").includes("7"));
});

test("another sentence altogether is said in one piece", () => {
  const now = said("for $i in range 1 10", { key: "list" }, "$orders");
  assert.ok(now.includes("$orders"), now);
  assert.ok(!now.includes("10"), now);
});
