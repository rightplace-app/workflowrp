import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { idOf, lines, listOf, read, SAMPLE } from "./edit-testing.ts";
import { follow, holdPlace, itemOf, placeAfter, placeBefore, thingsOf } from "./identity.ts";
import { findStep, listsOf, readScript, textOf } from "./read.ts";
import type { Script } from "./types.ts";

/** What each step, heading and part was before: its old first line, or "new". */
function was(before: Script, after: Script): string[] {
  const old = new Map(thingsOf(before).map((thing) => [thing.id, before.text.slice(thing.at).split("\n")[0]]));
  return thingsOf(after).map((thing) => old.get(thing.id) ?? "new");
}
/** Somebody else wrote `text`. */
const changed = (before: Script, ...text: string[]): Script => follow(before, read(...text));

test("A4: when somebody adds a line above, every step stays who it is", () => {
  const before = read('log "a"', 'log "b"', "math.add 1 2");
  const b = idOf(before, 'log "b"');
  const after = changed(before, 'log "new"', 'log "a"', 'log "b"', "math.add 1 2");
  assert.deepEqual(was(before, after), ["new", 'log "a"', 'log "b"', "math.add 1 2"]);
  assert.equal(textOf(after, findStep(after, b)!.text), 'log "b"');
});

test("steps with the same words keep their order", () => {
  const before = read("log 1", "log 1", "math.add 1 2", "log 1");
  const [first, second, , last] = thingsOf(before).map((thing) => thing.id);
  const after = changed(before, "set $x as 1", "log 1", "log 1", "math.add 1 2", "set $y as 1", "log 1");
  assert.deepEqual(thingsOf(after).map((thing) => thing.id).filter((id) => [first, second, last].includes(id)), [first, second, last]);
  const fewer = changed(before, "log 1", "math.add 1 2", "log 1");
  assert.ok(!was(before, fewer).includes("new"));
});

test("a step that was changed is still the same one, another step in its place is not", () => {
  const before = read("log 1", "math.add 1 2", "log 3");
  assert.deepEqual(was(before, changed(before, "log 1", "math.add 1 5 into $sum", "log 3")), ["log 1", "math.add 1 2", "log 3"]);
  const other = changed(before, "log 1", "set $x as 4", "log 3");
  assert.deepEqual(was(before, other), ["log 1", "new", "log 3"]);
  // What is gone does not come back under its old id, and no id is given twice.
  const again = follow(other, before);
  assert.equal(was(other, again)[1], "new");
  assert.ok(!thingsOf(before).some((thing) => thing.id === thingsOf(again)[1].id));
});

test("a step that somebody moved keeps its id, also into a block", () => {
  const before = read("log 1", "log 2", "log 3", "if $a then", "  log 4", "endif");
  assert.deepEqual(was(before, changed(before, "log 3", "log 1", "if $a then", "  log 2", "  log 4", "endif")), ["log 3", "log 1", "if $a then", "log 2", "log 4"]);
});

test("ways keep their ids when one is put in between", () => {
  const before = read("if $a then", "  log 1", "else", "  log 2", "endif");
  const after = changed(before, "if $a then", "  log 1", "elseif $b then", "  log 3", "else", "  log 2", "endif");
  assert.equal(listOf(after, "if", 0), listOf(before, "if", 0));
  assert.equal(listOf(after, "if", 2), listOf(before, "if", 1));
  assert.ok(!listsOf(before).has(listOf(after, "if", 1)));
});

test("functions and headings are followed like steps", () => {
  const before = read("# Load", "", "log 1", "", "def f $a", "  return $a", "enddef");
  const after = changed(before, "log 0", "", "# Load", "", "log 1", "", "def f $a $b", "  return $a", "enddef");
  assert.deepEqual(was(before, after), ["new", "# Load", "log 1", "def f $a", "return $a"]);
  const part = idOf(before, "def f");
  assert.equal(after.parts.find((one) => one.name === "f")?.id, part);
  assert.equal(itemOf(after, part)?.item.type, "definition");
  assert.ok(listsOf(after).has(part));
});

test("the script before is not changed, and neither is the new one", () => {
  const [before, after] = [readScript(SAMPLE), readScript(SAMPLE.replace("log", "math.add"))];
  const copies = [JSON.stringify(before), JSON.stringify(after)];
  follow(before, after);
  assert.deepEqual([JSON.stringify(before), JSON.stringify(after)], copies);
});

test("the same text gives every step, way and list its id back", () => {
  const before = follow(readScript(""), readScript(SAMPLE));
  assert.deepEqual(follow(before, readScript(SAMPLE)), before);
});

test("a place is held by its neighbours", () => {
  const before = read("log 1", "log 2", "log 3");
  const place = { list: "main", at: 1 };
  assert.deepEqual(holdPlace(before, place, changed(before, "log 0", "log 1", "log 2", "log 3")), { list: "main", at: 2 });
  assert.deepEqual(holdPlace(before, place, changed(before, "log 2", "log 3")), { list: "main", at: 0 });
  assert.deepEqual(holdPlace(before, place, changed(before, "log 3")), { list: "main", at: 0 });
  const block = read("if $a then", "  log 1", "endif", "log 2");
  const inside = { list: listOf(block, "if"), at: 1 };
  assert.equal(holdPlace(block, inside, changed(block, "log 2")), null);
  assert.deepEqual(holdPlace(block, inside, changed(block, "log 0", "if $a then", "  log 5", "  log 1", "endif", "log 2")), { list: inside.list, at: 2 });
  assert.deepEqual(placeAfter(block, idOf(block, "log 1")), inside);
  assert.deepEqual(placeBefore(block, idOf(block, "log 2")), { list: "main", at: 1 });
  assert.equal(placeAfter(block, "nobody"), null);
});

test("2,000 steps are followed in under 60 ms", () => {
  const steps = Array.from({ length: 2000 }, (_, index) => (index % 3 === 0 ? 'log "the same"' : index % 3 === 1 ? `math.add ${index} 1 into $x${index}` : `set $y as ${index % 7}`));
  const before = readScript(lines(...steps));
  const other = [...steps];
  other.splice(1000, 3, 'log "new"', "math.add 1 2");
  other.splice(500, 0, 'log "the same"');
  let best = Infinity;
  for (let round = 0; round < 5; round++) {
    const after = readScript(lines(...other)); // read anew: nothing is remembered from the last round
    const start = performance.now();
    const now = follow(before, after);
    best = Math.min(best, performance.now() - start);
    assert.equal(thingsOf(now).filter((thing) => thing.id.startsWith("s")).length >= 1997, true);
  }
  assert.ok(best < 60, `${best.toFixed(1)} ms`);
});
