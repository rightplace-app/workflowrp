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

test("equal steps stay in their own block, whatever comes into the next one", () => {
  const checked = read("if $total > 100 then", '  log "Checked"', "else", '  mail.send "a"', "endif");
  assert.deepEqual(was(checked, changed(checked, "if $total > 100 then", '  log "Checked"', "else", '  log "Checked"', '  mail.send "a"', "endif")), ["if $total > 100 then", 'log "Checked"', "new", 'mail.send "a"']);
  const loop = read("for $x in $l", '  log "Done"', "endfor");
  assert.deepEqual(was(loop, changed(loop, "for $x in $l", '  log "Done"', "endfor", 'log "Done"')), ["for $x in $l", 'log "Done"', "new"]);
  const def = read("def a $x", "  return $x", "enddef");
  assert.deepEqual(was(def, changed(def, "def a $x", "  return $x", "enddef", "def b $x", "  return $x", "enddef")), ["def a $x", "return $x", "new", "new"]);
});

/** The ids of what begins with these letters, in the order of the script. */
const all = (script: Script, start: string): string[] => thingsOf(script).filter((thing) => script.text.startsWith(start, thing.at)).map((thing) => thing.id);

test("functions and blocks that change places take their steps along", () => {
  const [a, b, c] = ["a", "b", "c"].map((name) => [`def ${name} $r`, "  return $r", "enddef"]);
  const defs = read(...a, ...b, ...c);
  const [ra, rb, rc] = all(defs, "return");
  assert.deepEqual(all(changed(defs, ...c, ...b, ...a), "return"), [rc, rb, ra]);
  assert.deepEqual(all(changed(defs, ...b, ...a, ...c), "return"), [rb, ra, rc]);
  const loop = read("for $x in $l", "  log 1", "endfor", "do", "  log 1", "enddo");
  const [inLoop, inGroup] = all(loop, "log 1");
  assert.deepEqual(all(changed(loop, "if $a then", "  for $x in $l", "    log 1", "  endfor", "endif", "do", "  log 1", "enddo"), "log 1"), [inLoop, inGroup]);
  assert.deepEqual(all(changed(loop, "do", "  log 1", "enddo", "for $x in $l", "  log 1", "endfor"), "log 1"), [inGroup, inLoop]);
  const loops = [1, 2, 3].map((which) => ["for $x in $l", `  log ${which}`, "endfor"]);
  const three = read(...loops.flat());
  assert.deepEqual(all(changed(three, ...loops.reverse().flat()), "for"), all(three, "for").reverse());
  const ifs = ["$a", "$b", "$c"].map((name) => [`if ${name} then`, '  log "x"', "endif"]);
  const choices = read(...ifs.flat());
  assert.deepEqual(all(changed(choices, ...ifs.reverse().flat()), "log"), all(choices, "log").reverse());
});

test("a block that holds the steps of an old one is that one", () => {
  const loops = read("for $o in $orders", '  log "Total"', "endfor", "for $o in $orders", "  mail.send $o", "endfor");
  assert.deepEqual(all(changed(loops, "for $o in $orders", "  set $n as 1", "  mail.send $o", "endfor"), "for"), [all(loops, "for")[1]]);
  const flat = read('log "Done"', "set $a as 1", 'log "Done"', "set $b as 2");
  assert.deepEqual(was(flat, changed(flat, 'log "Done"', "set $b as 3")), ['log "Done"', "set $b as 2"]);
  assert.equal(all(changed(flat, 'log "Done"', "set $b as 3"), "log")[0], all(flat, "log")[1]);
  const part = read("def price $a", "  set $b as 1", "  return $b", "enddef", 'on "x"', "  log 1", "endon");
  const other = changed(part, "def total $a $c", "  set $b as 1", "  return $b", "enddef", 'on "orders.made"', "  log 1", "endon");
  assert.deepEqual(was(part, other), ["def price $a", "set $b as 1", "return $b", 'on "x"', "log 1"]);
  // Put into a block that begins like it, or taken out of one, it is still the inner one.
  const inner = ["if $a > 1 then", "  log 1", "  log 2", "endif"];
  const [bare, around] = [read(...inner), ["if $a > 2 then", ...inner.map((line) => `  ${line.replace("log 2", "log 3")}`), "endif"]];
  assert.deepEqual(was(bare, changed(bare, ...around)), ["new", "if $a > 1 then", "log 1", "log 2"]);
  assert.deepEqual(was(read(...around), changed(read(...around), ...inner)), ["if $a > 1 then", "log 1", "log 3"]);
  const group = read("do", "  log 1", "enddo");
  assert.deepEqual(was(group, changed(group, "do", "  log 1", "catch $e", "  log 2", "enddo")), ["do", "log 1", "new"]);
});

test("of two equal steps the one with the same note is meant", () => {
  const script = read("# To Ann", "mail.send $x", "# To Bob", "mail.send $x");
  const [, bob] = all(script, "mail");
  assert.deepEqual(all(changed(script, "# To Bob and Eve", "mail.send $x"), "mail"), [bob]);
});

test("nothing that is unchanged is called new, also when equal steps are left over", () => {
  const script = read('log "Load"', 'log "Done"', 'log "Done"', "set $a as 1");
  assert.deepEqual(was(script, changed(script, 'log "Done"', 'log "Done"', "set $a as 1", 'log "Load"')), ['log "Done"', 'log "Done"', "set $a as 1", 'log "Load"']);
  const twice = read("log 1", "log 1", "if $a then", "  log 2", "endif");
  assert.ok(!was(twice, changed(twice, "if $a then", "  log 1", "  log 1", "  log 2", "endif")).includes("new"));
});

test("many changed steps beside each other stay the same, in their order", () => {
  const steps = (count: number, what: string) => Array.from({ length: count }, (_, index) => `http.get "https://${what}.example/${index}" into $page${index}`);
  for (const count of [60, 400]) {
    const script = read(...steps(count, "old"));
    assert.deepEqual(thingsOf(changed(script, ...steps(count, "new"))).map((thing) => thing.id), thingsOf(script).map((thing) => thing.id));
  }
});

test("a step that was moved and changed at once is found when no other one is like it", () => {
  const script = read('mail.send to="ann" text="Hello Ann"', "log 1", "log 2");
  assert.deepEqual(was(script, changed(script, "log 1", "log 2", 'mail.send to="ann" text="Hello Anna"')), ["log 1", "log 2", 'mail.send to="ann" text="Hello Ann"']);
  assert.deepEqual(was(script, changed(script, "log 1", 'mail.send to="ann" text="Hello Anna"', "log 2", 'mail.send to="ann" text="Hello Anne"')).filter((one) => one === "new").length, 2, "two of them: nobody can tell");
  const many = read('log "Order 1 done"', 'log "Order 2 done"', 'log "Order 3 done"');
  assert.deepEqual(was(many, changed(many, 'log "Order 2 done"', 'log "Order 3 done"', 'log "Order 4 done"')).at(-1), "new");
  // A few letters in common are not enough.
  const short = read('log "a"', "set $x as 1");
  assert.deepEqual(was(short, changed(short, "set $x as 1", 'log "b"')), ["set $x as 1", "new"]);
});

test("while the script is broken for a moment, the steps are remembered", () => {
  const text = ['log "Load"', "for $o in $orders", '  log "Done"', "endfor", 'log "Done"', "if $a then", '  log "Done"', "else", "  log 2", "endif"];
  const script = read(...text);
  const ids = thingsOf(script).map((thing) => thing.id);
  const broken: string[][] = [
    text.slice(0, 3), ["---", ...text], [...text.slice(0, 8), "else", ...text.slice(8)], ['log "Load', ...text.slice(1)], [""], text.slice(0, 7),
  ];
  for (const half of broken) {
    let now = changed(script, ...half);
    assert.deepEqual(thingsOf(changed(now, ...text)).map((thing) => thing.id), ids, half.join("\n"));
    now = changed(now, ...half.slice(0, 2)); // still broken, and otherwise
    assert.deepEqual(thingsOf(changed(now, ...text)).map((thing) => thing.id), ids, `twice: ${half.join("\n")}`);
  }
});

test("a way that holds steps of an old one is that way", () => {
  const lanes = read("together", "  do", "    log 1", "  enddo", "  do", "    log 2", "  enddo", "endtogether");
  const fewer = changed(lanes, "together", "  do", "    log 2", "    log 3", "    log 4", "    log 5", "  enddo", "endtogether");
  assert.equal(listOf(fewer, "together", 0), listOf(lanes, "together", 1));
  assert.equal(holdPlace(lanes, { list: listOf(lanes, "together", 0), at: 1 }, fewer), null);
  const ways = read("if $a then", "  log 1", "elseif $b then", "  log 2", "endif");
  const rest = changed(ways, "if $c then", "  log 2", "  log 3", "  log 4", "endif");
  assert.equal(listOf(rest, "if", 0), listOf(ways, "if", 1));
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

test("a place goes with its neighbours into another block", () => {
  const script = read("if $a then", "  log 1", "else", "  log 2", "endif", "log 3");
  const [first, second] = [listOf(script, "if", 0), listOf(script, "if", 1)];
  const swapped = changed(script, "if $a then", "  log 2", "else", "  log 1", "endif", "log 3");
  const held = holdPlace(script, { list: first, at: 1 }, swapped)!;
  assert.deepEqual([held.at, listsOf(swapped).get(held.list)?.list.items[0].id], [1, idOf(script, "log 1")]);
  const out = changed(script, "log 1", "log 2", "log 3");
  assert.deepEqual(holdPlace(script, { list: second, at: 1 }, out), { list: "main", at: 2 });
  const wrapped = changed(script, "for $x in $l", "  if $a then", "    log 1", "  else", "    log 2", "  endif", "  log 3", "endfor");
  assert.deepEqual(holdPlace(script, { list: "main", at: 1 }, wrapped), { list: listOf(wrapped, "for"), at: 1 });
  // One neighbour that went elsewhere does not take the place along while others are still there.
  assert.deepEqual(holdPlace(script, { list: "main", at: 2 }, changed(script, "if $a then", "  log 1", "  log 3", "else", "  log 2", "endif")), { list: "main", at: 1 });
});

test("2,000 steps are followed without waiting", () => {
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
  assert.ok(best < 250, `${best.toFixed(1)} ms; it takes about 25 on a quiet Mac`);
});

test("2,000 long steps that were all written anew are followed in no time", () => {
  const steps = (what: string) => Array.from({ length: 2000 }, (_, index) => `mail.send "${`${what} ${index} `.repeat(40).slice(0, 400)}"`);
  const before = readScript(lines(...steps("one")));
  let best = Infinity;
  for (let round = 0; round < 4; round++) {
    const after = readScript(lines(...steps("two")));
    const start = performance.now();
    const now = follow(before, after);
    best = Math.min(best, performance.now() - start);
    assert.deepEqual(thingsOf(now).map((thing) => thing.id), thingsOf(before).map((thing) => thing.id));
  }
  assert.ok(best < 500, `${best.toFixed(1)} ms; it takes about 60 on a quiet Mac`);
});
