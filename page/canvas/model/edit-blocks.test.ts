import assert from "node:assert/strict";
import { test } from "node:test";
import { addWay, moveWay, removeWay, unwrap, wrap } from "./edit-blocks.ts";
import type { Wrapping } from "./edit-blocks.ts";
import { idOf, lines, listOf, read, take, whyOf } from "./edit-testing.ts";
import { findStep, readScript } from "./read.ts";

/* ------------------------------------------------------- around the steps */

test("steps are put into every kind of block, and come out of it as they were", () => {
  const script = read("log 0", "# why", "log 1", "", "log 2 # c", "log 3");
  const ids = ["log 1", "log 2"].map((start) => idOf(script, start));
  const inside = ["  # why", "  log 1", "", "  log 2 # c"];
  const kinds: [Wrapping, string, ...string[]][] = [
    [{ kind: "if", values: { cond: "$a > 1" } }, "if $a > 1 then", "endif"],
    [{ kind: "for", values: { item: "x", list: "$l" } }, "for $x in $l", "endfor"],
    [{ kind: "for", values: { item: "$x", list: "get 1", key: "i" } }, "for $x in (get 1) key $i", "endfor"],
    [{ kind: "count", values: { item: "$i", from: "1", to: "$n", by: "2" } }, "for $i from 1 to $n by 2", "endfor"],
    [{ kind: "while", values: { cond: "$a" } }, "while $a", "endwhile"],
    [{ kind: "repeat", values: { times: "3" } }, "repeat 3", "endrepeat"],
    [{ kind: "group" }, "do", "enddo"],
    [{ kind: "try" }, "do", "catch $error", "", "enddo"],
  ];
  for (const [wrapping, head, ...end] of kinds) {
    const edit = wrap(script, ids, wrapping);
    const after = take(script, edit);
    assert.equal(after.text, lines("log 0", head, ...inside, ...end, "log 3"));
    for (const [index, start] of ["log 1", "log 2"].entries()) assert.equal(idOf(after, start), ids[index]);
    assert.deepEqual(edit.ok && edit.made, ["log 0\n".length]);
    assert.equal(take(after, unwrap(after, idOf(after, head))).text, script.text);
  }
});

test("at the same time: all steps stay in the first way, one after the other", () => {
  const script = read("log 1", "log 2");
  const ids = ["log 1", "log 2"].map((start) => idOf(script, start));
  const after = take(script, wrap(script, ids, { kind: "together" }));
  assert.equal(after.text, lines("together", "  do", "    log 1", "    log 2", "  enddo", "  do", "", "  enddo", "endtogether"));
  assert.equal(findStep(after, idOf(after, "together"))?.ways.length, 2);
  assert.equal(take(after, unwrap(after, idOf(after, "together"))).text, script.text);
});

test("a step behind then, and a script without a last line break, can be wrapped", () => {
  const script = readScript("if $a then log 1");
  assert.equal(take(script, wrap(script, [idOf(script, "log 1")], { kind: "group" })).text, "if $a then\n  do\n    log 1\n  enddo\nendif");
  const end = readScript("log 1\r\nlog 2");
  const wrapped = take(end, wrap(end, [idOf(end, "log 2")], { kind: "group" }));
  assert.equal(wrapped.text, "log 1\r\ndo\r\n  log 2\r\nenddo");
  assert.equal(take(wrapped, unwrap(wrapped, idOf(wrapped, "do"))).text, end.text);
});

test("a heading between the steps goes with them, another step does not", () => {
  const script = read("log 1", "", "# Two", "", "log 2", "if $a then", "  log 3", "endif");
  const [one, two, three] = ["log 1", "log 2", "log 3"].map((start) => idOf(script, start));
  assert.equal(take(script, wrap(script, [one, two], { kind: "group" })).text, lines("do", "  log 1", "", "  # Two", "", "  log 2", "enddo", "if $a then", "  log 3", "endif"));
  whyOf(wrap(script, [one, three], { kind: "group" }));
  whyOf(wrap(script, [one, idOf(script, "if")], { kind: "group" }));
  assert.match(whyOf(wrap(script, [one], { kind: "if" })), /missing/);
  assert.match(whyOf(wrap(script, [one], { kind: "for", values: { list: "$l" } })), /name is missing/);
  whyOf(wrap(script, [one], { kind: "while", values: { cond: "$a $b" } }));
  whyOf(wrap(script, [], { kind: "group" }));
});

test("taking steps out never loses the steps of another way without a word", () => {
  const script = read("# why", "if $a then", "  log 1", "else", "  log 2", "endif", "log 3");
  const id = idOf(script, "if");
  assert.match(whyOf(unwrap(script, id)), /Choose/);
  assert.match(whyOf(unwrap(script, id, { way: 1 })), /would be lost/);
  const after = take(script, unwrap(script, id, { way: 1, lose: true }));
  // What the note said about the block is kept, but it is no note of the first step inside.
  assert.equal(after.text, lines("# why", "", "log 2", "log 3"));
  assert.equal(findStep(after, idOf(script, "log 2"))?.note, null);
  const noted = read("if $a then", "  log 1", "# but", "else", "", "endif");
  assert.match(whyOf(unwrap(noted, idOf(noted, "if"))), /comment/);
  whyOf(unwrap(script, idOf(script, "log 3")));
});

test("a block on one line and a lane that is one step are opened first", () => {
  const script = read("if $a then log 1 # c", "log 2");
  assert.equal(take(script, unwrap(script, idOf(script, "if"))).text, lines("log 1 # c", "log 2"));
  const lanes = read("together", "  if $a then", "    log 1", "    log 2", "  endif", "  log 3", "endtogether");
  assert.equal(take(lanes, unwrap(lanes, idOf(lanes, "if"))).text, lines("together", "  do", "    log 1", "    log 2", "  enddo", "  log 3", "endtogether"));
});

/* -------------------------------------------------------------------- ways */

test("a way is added where it belongs", () => {
  const script = read("if $a then", "  log 1", "endif");
  const id = idOf(script, "if");
  const other = take(script, addWay(script, id, "else"));
  assert.equal(other.text, lines("if $a then", "  log 1", "else", "", "endif"));
  const more = take(other, addWay(other, id, "elseif", "$b"));
  assert.equal(more.text, lines("if $a then", "  log 1", "elseif $b then", "", "else", "", "endif"));
  assert.deepEqual([listOf(more, "if", 0), listOf(more, "if", 2)], [listOf(script, "if", 0), listOf(other, "if", 1)]);
  whyOf(addWay(other, id, "else"));
  assert.match(whyOf(addWay(script, id, "elseif")), /missing/);
  whyOf(addWay(script, id, "lane"));
  whyOf(addWay(script, id, "catch"));
  const short = read("if $a then log 1");
  assert.equal(take(short, addWay(short, idOf(short, "if"), "else")).text, other.text);
  const group = read("do", "  log 1", "  # last words", "enddo");
  assert.equal(take(group, addWay(group, idOf(group, "do"), "catch")).text, lines("do", "  log 1", "  # last words", "", "catch $error", "", "enddo"));
});

test("a lane is added below the others", () => {
  const script = read("together", "  log 1", "endtogether");
  assert.equal(take(script, addWay(script, idOf(script, "together"), "lane")).text, lines("together", "  log 1", "  do", "", "  enddo", "endtogether"));
  const empty = read("together", "endtogether");
  assert.equal(take(empty, addWay(empty, idOf(empty, "together"), "lane")).text, lines("together", "  do", "", "  enddo", "endtogether"));
});

test("a way goes with its steps, the others stay", () => {
  const script = read("if $a then", "  log 1", "elseif $b then", "  log 2", "else", "  log 3", "endif");
  const id = idOf(script, "if");
  const rest = take(script, removeWay(script, id, 0));
  assert.equal(rest.text, lines("if $b then", "  log 2", "else", "  log 3", "endif"));
  assert.equal(listOf(rest, "if", 0), listOf(script, "if", 1));
  assert.equal(take(script, removeWay(script, id, 1)).text, lines("if $a then", "  log 1", "else", "  log 3", "endif"));
  assert.equal(take(script, removeWay(script, id, 2)).text, lines("if $a then", "  log 1", "elseif $b then", "  log 2", "endif"));
  whyOf(removeWay(rest, id, 0));
  whyOf(removeWay(rest, id, 5));
  const tried = read("do", "  log 1", "catch $e", "  log 2", "enddo");
  assert.equal(take(tried, removeWay(tried, idOf(tried, "do"), 1)).text, lines("do", "  log 1", "enddo"));
  const lanes = read("together", "  do", "    log 1", "  enddo", "  log 2", "endtogether");
  const lane = idOf(lanes, "together");
  assert.equal(take(lanes, removeWay(lanes, lane, 0)).text, lines("together", "  log 2", "endtogether"));
  assert.equal(take(lanes, removeWay(lanes, lane, 1)).text, lines("together", "  do", "    log 1", "  enddo", "endtogether"));
});

test("ways change places with everything in them", () => {
  const script = read("if $a then", "  log 1", "elseif $b then", "  log 2", "  log 2", "elseif $c then", "  log 3", "else", "  log 4", "endif");
  const id = idOf(script, "if");
  const up = take(script, moveWay(script, id, 1, 0));
  assert.equal(up.text, lines("if $b then", "  log 2", "  log 2", "elseif $a then", "  log 1", "elseif $c then", "  log 3", "else", "  log 4", "endif"));
  assert.deepEqual([idOf(up, "log 1"), idOf(up, "log 2", 1)], [idOf(script, "log 1"), idOf(script, "log 2", 1)]);
  assert.deepEqual([listOf(up, "if", 0), listOf(up, "if", 1)], [listOf(script, "if", 1), listOf(script, "if", 0)]);
  assert.equal(take(script, moveWay(script, id, 1, 2)).text, lines("if $a then", "  log 1", "elseif $c then", "  log 3", "elseif $b then", "  log 2", "  log 2", "else", "  log 4", "endif"));
  whyOf(moveWay(script, id, 3, 0));
  const lanes = read("together", "  do", "    log 1", "  enddo", "", "  log 1", "endtogether");
  const swapped = take(lanes, moveWay(lanes, idOf(lanes, "together"), 0, 1));
  assert.equal(swapped.text, lines("together", "  log 1", "", "  do", "    log 1", "  enddo", "endtogether"));
  assert.deepEqual([idOf(swapped, "log 1", 0), idOf(swapped, "log 1", 1)], [idOf(lanes, "log 1", 1), idOf(lanes, "log 1", 0)]);
});
