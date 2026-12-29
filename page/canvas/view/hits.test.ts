import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../state/testing.ts";
import { createHits, hitsInside, hitsOf } from "./hits.ts";
import { findRows } from "./list-rows.ts";

const SCRIPT = [
  "set $total as 0", "for $x in $list", "  math.add $total $x into $total", "  if $x > 1", "    log $total", "  else", "    log $x", "  endif", "endfor", "log $total", "",
].join("\n");

const look = (typed: string) => {
  const { editor, id } = open(SCRIPT);
  const { script, unfinished } = editor.get();
  return { hits: hitsOf(findRows(editor.ctx(), script.parts[0], unfinished, typed)), steps: script.parts[0].list.items, id };
};

test("the steps that were found, with what they do with the name", () => {
  const { hits, id } = look("$total");
  assert.equal(hits.name, "$total");
  assert.deepEqual([...hits.uses.values()], ["made", "both", "read", "read"]);
  assert.equal(hits.uses.get(id("set $total")), "made");
  assert.deepEqual([...look("log").hits.uses.values()], ["words", "words", "words"]);
});

test("a folded block knows how many of them it hides, and a folded way, too", () => {
  const { hits, steps } = look("$total");
  const loop = steps[1];
  assert.ok(loop.type === "step");
  assert.equal(hitsInside(loop, null, hits), 2);
  const choice = loop.ways[0].list.items[1];
  assert.ok(choice.type === "step");
  assert.deepEqual(choice.ways.map((way) => hitsInside(choice, way.id, hits)), [1, 0]);
  assert.equal(hitsInside(loop, null, null), 0);
});

test("the same hits again tell nobody", () => {
  const store = createHits();
  let count = 0;
  store.subscribe(() => void count++);
  store.set(look("$total").hits);
  store.set({ ...store.get()!, uses: new Map(store.get()!.uses) });
  assert.equal(count, 1);
  store.set(null);
  assert.equal(count, 2);
});
