import assert from "node:assert/strict";
import { test } from "node:test";
import { copyText, duplicate, insert, move, remove } from "./edit-lines.ts";
import { idOf, lines, listOf, read, take, whyOf } from "./edit-testing.ts";
import { thingsOf } from "./identity.ts";
import { findStep, readScript, stepsOf, textOf } from "./read.ts";
import { stopsOf } from "./runner.ts";
import type { Script } from "./types.ts";

const main = (at: number) => ({ list: "main", at });
/** First lines and ids of all steps, to see that nobody changed places with another one. */
const who = (script: Script): Map<string, string> => new Map(thingsOf(script).map((thing) => [thing.id, script.text.slice(thing.at).split(/\r?\n/)[0]]));
const keeps = (before: Script, after: Script): void => {
  const now = who(after);
  for (const [id, said] of who(before)) if (now.has(id)) assert.equal(now.get(id), said);
};

/* --------------------------------------------------------------- putting in */

test("a new step stands above the note and the @ lines of the step below it", () => {
  const script = read("# why", '@title "T"', "log 2");
  const after = take(script, insert(script, main(0), "log 1"));
  assert.equal(after.text, lines("log 1", "# why", '@title "T"', "log 2"));
  assert.equal(findStep(after, idOf(script, "log 2"))?.note?.text, "why");
});

test("what is put in gets the indentation of its list, and texts over several lines stay as they are", () => {
  const script = read("if $a then", "    log 1", "endif");
  const block = lines("for $x in $l", "  log `one", " two`", "  think", "   Say hi", "  endthink", "endfor");
  assert.equal(
    take(script, insert(script, { list: listOf(script, "if"), at: 1 }, block)).text,
    lines("if $a then", "    log 1", "    for $x in $l", "      log `one", " two`", "      think", "   Say hi", "      endthink", "    endfor", "endif"),
  );
  const tabs = read("if $a then", "\tlog 1", "endif");
  assert.equal(take(tabs, insert(tabs, { list: listOf(tabs, "if"), at: 0 }, "  log 0")).text, lines("if $a then", "\tlog 0", "\tlog 1", "endif"));
});

test("lines that were marked from the middle of a line on get their indentation back", () => {
  const script = read("log 1", "if $a then", "  log 5", "endif");
  const put = (text: string, at = main(1)) => take(script, insert(script, at, text)).text;
  assert.equal(put("show 2\n    show 3\n    if $b then\n      show 4\n    endif"), lines("log 1", "show 2", "show 3", "if $b then", "  show 4", "endif", "if $a then", "  log 5", "endif"));
  assert.equal(put("for $x in $l\n      show $x\n    endfor\n    show 3", { list: listOf(script, "if"), at: 1 }), lines("log 1", "if $a then", "  log 5", "  for $x in $l", "    show $x", "  endfor", "  show 3", "endif"));
  assert.equal(put("set $x as [\n  1\n]\nshow 3"), lines("log 1", "set $x as [", "  1", "]", "show 3", "if $a then", "  log 5", "endif"));
});

test("steps with places that are still empty can be put in, others that the runner can not read are not made", () => {
  const script = read("log 1", "set $a [1, 2]");
  const after = take(script, insert(script, main(1), "if  then\nendif"));
  assert.equal(after.text, lines("log 1", "if  then", "endif", "set $a [1, 2]"));
  // What was wrong before may be moved and copied like all others.
  const wrong = idOf(after, "set $a");
  assert.equal(take(after, move(after, [wrong], main(0))).text, lines("set $a [1, 2]", "log 1", "if  then", "endif"));
  take(after, duplicate(after, [wrong]));
});

test("a script with \\r\\n gets no other line breaks", () => {
  const script = readScript(lines("if $a then", "  log 1", "endif").replace(/\n/g, "\r\n"));
  const after = take(script, insert(script, { list: listOf(script, "if"), at: 1 }, "log 2\nlog 3"));
  assert.equal(after.text, lines("if $a then", "  log 1", "  log 2", "  log 3", "endif").replace(/\n/g, "\r\n"));
});

test("a script without a last line break stays without one", () => {
  const script = readScript("log 1\nlog 2");
  assert.equal(take(script, insert(script, main(2), "log 3")).text, "log 1\nlog 2\nlog 3");
  assert.equal(take(script, remove(script, [idOf(script, "log 2")])).text, "log 1");
  const moved = take(script, move(script, [idOf(script, "log 1")], main(2)));
  assert.equal(moved.text, "log 2\nlog 1");
  assert.equal(idOf(moved, "log 1"), idOf(script, "log 1"));
});

test("the first step of an empty script, of an empty block and of an empty function", () => {
  const empty = readScript("");
  assert.equal(take(empty, insert(empty, main(0), "log 1")).text, "log 1\n");
  const script = read("def f", "", "enddef", "if $a then", "endif");
  const once = take(script, insert(script, { list: script.parts[1].list.id, at: 0 }, "log 1"));
  assert.equal(take(once, insert(once, { list: listOf(once, "if"), at: 0 }, "log 2")).text, lines("def f", "  log 1", "enddef", "if $a then", "  log 2", "endif"));
});

test("a step can stand right behind a function", () => {
  const script = read("def f", "  log 1", "enddef", "log 2");
  assert.equal(take(script, insert(script, main(1), "log 3")).text, lines("def f", "  log 1", "enddef", "log 3", "log 2"));
  assert.equal(take(script, move(script, [idOf(script, "log 2")], main(0))).text, lines("log 2", "def f", "  log 1", "enddef"));
});

test("a step below a heading does not take the heading as its note", () => {
  const script = read("# Load", "", "log 1", "log 2");
  const moved = take(script, move(script, [idOf(script, "log 2")], main(1)));
  assert.equal(moved.text, lines("# Load", "", "log 2", "log 1"));
  const end = read("log 1", "", "# The end");
  assert.equal(take(end, insert(end, main(2), "log 2")).text, lines("log 1", "", "# The end", "", "log 2"));
  assert.equal(take(script, insert(script, main(1), "# Two\n")).text, lines("# Load", "", "# Two", "", "log 1", "log 2"));
});

test("a step behind then or in a lane of its own gets room for a second one", () => {
  const script = read("if $a then log 1 else log 2 # c");
  const after = take(script, insert(script, { list: listOf(script, "if"), at: 1 }, "log 3"));
  assert.equal(after.text, lines("# c", "if $a then", "  log 1", "  log 3", "else", "  log 2", "endif"));
  for (const start of ["if", "log 1", "log 2"]) assert.equal(idOf(after, start), idOf(script, start));
  const lanes = read("together", "  log 1", "  log 2", "endtogether");
  assert.equal(
    take(lanes, insert(lanes, { list: listOf(lanes, "together"), at: 1 }, "log 3")).text,
    lines("together", "  do", "    log 1", "    log 3", "  enddo", "  log 2", "endtogether"),
  );
});

test("what cannot be read, or has no place, is not put in", () => {
  const script = read("if $a then", "  log 1", "endif", "def f", "  log 2", "enddef");
  whyOf(insert(script, main(0), "if $a then"));
  whyOf(insert(script, main(0), "  \n"));
  whyOf(insert(script, { list: "nowhere", at: 0 }, "log 1"));
  whyOf(insert(script, main(9), "log 1"));
  whyOf(insert(script, { list: listOf(script, "if"), at: 0 }, "def g\nenddef"));
  assert.equal(whyOf(insert(script, main(0), "def f\nenddef")), 'There is a function "f" already.');
  whyOf(insert(readScript("if $a then\n  log 1\n"), main(0), "log 2"));
});

/* --------------------------------------------------------------- taking out */

test("a step goes with its note and its @ lines, and nothing else goes", () => {
  const script = read("log 1", "# heading", "", "# why", '@title "T"', "log 2 # beside", "# next", "log 3");
  assert.equal(take(script, remove(script, [idOf(script, "log 2")])).text, lines("log 1", "# heading", "", "# next", "log 3"));
  assert.equal(take(script, remove(script, [idOf(script, "log 1")])).text, lines("# heading", "", "# why", '@title "T"', "log 2 # beside", "# next", "log 3"));
});

test("a block covers what is in it", () => {
  const script = read("if $a then", "  log 1", "  log 2", "endif", "log 3");
  const [block, one, two] = [idOf(script, "if"), idOf(script, "log 1"), idOf(script, "log 2")];
  assert.equal(take(script, remove(script, [two, block, one])).text, "log 3\n");
  assert.equal(copyText(script, [one, block]), copyText(script, [block]));
  assert.equal(take(script, remove(script, [two, one, idOf(script, "log 3")])).text, lines("if $a then", "", "endif"));
});

test("of three steps with the same words the chosen one goes", () => {
  const script = read("log 1", "log 1", "log 1");
  const ids = thingsOf(script).map((thing) => thing.id);
  assert.deepEqual(thingsOf(take(script, remove(script, [ids[1]]))).map((thing) => thing.id), [ids[0], ids[2]]);
});

test("taking the only step behind then leaves an empty block", () => {
  const script = read("if $a then log 1 else log 2");
  assert.equal(take(script, remove(script, [idOf(script, "log 1")])).text, lines("if $a then", "", "else", "  log 2", "endif"));
});

/* ------------------------------------------------------------------- moving */

test("a step moves with all that belongs to it and stays the same step", () => {
  const script = read("log 1", "", "# why", '@title "T"', "log 2 # beside", "", "if $a then", "  log 3", "endif");
  const id = idOf(script, "log 2");
  const after = take(script, move(script, [id], { list: listOf(script, "if"), at: 1 }));
  assert.equal(after.text, lines("log 1", "", "if $a then", "  log 3", "  # why", '  @title "T"', "  log 2 # beside", "endif"));
  assert.equal(textOf(after, findStep(after, id)!.text), "log 2");
  keeps(script, after);
  const back = take(after, move(after, [id], main(1)));
  assert.equal(back.text, lines("log 1", "# why", '@title "T"', "log 2 # beside", "", "if $a then", "  log 3", "endif"));
});

test("steps of several lists move together, in their order", () => {
  const script = read("log 1", "if $a then", "  log 2", "  log 3", "endif", "log 4");
  const ids = ["log 4", "log 2"].map((start) => idOf(script, start));
  const after = take(script, move(script, ids, main(0)));
  assert.equal(after.text, lines("log 2", "log 4", "log 1", "if $a then", "  log 3", "endif"));
  keeps(script, after);
});

test("a moved block takes its inside and its ids along", () => {
  const script = read("log 1", "for $x in $l", "  if $a then", "    log 2", "  else", "    log 2", "  endif", "endfor");
  const inner = idOf(script, "if");
  const [one, two] = [idOf(script, "log 2", 0), idOf(script, "log 2", 1)];
  const [then, other] = [listOf(script, "if", 0), listOf(script, "if", 1)];
  const after = take(script, move(script, [inner], main(0)));
  assert.equal(after.text, lines("if $a then", "  log 2", "else", "  log 2", "endif", "log 1", "for $x in $l", "", "endfor"));
  assert.deepEqual([idOf(after, "log 2", 0), idOf(after, "log 2", 1), listOf(after, "if", 0), listOf(after, "if", 1)], [one, two, then, other]);
});

test("a block can not go into itself, and a move to the same place changes nothing", () => {
  const script = read("if $a then", "  if $b then", "    log 1", "  endif", "endif", "log 2");
  const [outer, inner] = [idOf(script, "if $a"), idOf(script, "if $b")];
  assert.match(whyOf(move(script, [outer], { list: listOf(script, "if $b"), at: 0 })), /into itself/);
  whyOf(move(script, [inner], { list: listOf(script, "if $b"), at: 1 }));
  for (const at of [0, 1]) assert.equal(take(script, move(script, [outer], main(at))).text, script.text);
});

/* ------------------------------------------------------------------ copying */

test("copied steps have no indentation, and can be put in again as they were", () => {
  const script = read("if $a then", "  # why", "  log 1", "", "  log 2", "endif");
  const text = copyText(script, [idOf(script, "log 1"), idOf(script, "log 2")]);
  assert.equal(text, lines("# why", "log 1", "", "log 2"));
  assert.equal(take(script, insert(script, main(1), text)).text, script.text + text);
});

test("a copy stands behind the steps and is what gets chosen", () => {
  const script = read("# why", "log 1", "log 2");
  const edit = duplicate(script, [idOf(script, "log 1")]);
  const after = take(script, edit);
  assert.equal(after.text, lines("# why", "log 1", "# why", "log 1", "log 2"));
  assert.deepEqual(edit.ok && edit.made, [lines("# why", "log 1").length]);
  assert.equal(idOf(after, "log 1", 0), idOf(script, "log 1"));
  const two = duplicate(script, stepsOf(script.parts[0].list).map((step) => step.id));
  assert.equal(take(script, two).text, script.text + script.text);
});

test("a quote mark alone in what is kept makes no step below it unreadable, wherever the steps are moved", () => {
  // The runner reads on from "it's" to the next mark. So a block that was moved below another one
  // was read by it, or was not, and the line at which the workflow stops was a different one each time.
  const script = read('remember "a"', "  it's fine", "endremember", "think", "  it's", "endthink", "log 'two'", 'unremember "b"', "  isn't", "endunremember");
  const said = (text: string) => stopsOf(text).map((stop) => text.slice(stop.from).split("\n")[0]).sort();
  assert.deepEqual(said(script.text), ['remember "a"', 'unremember "b"']);
  for (const step of stepsOf(script.parts[0].list)) {
    for (let at = 0; at <= 4; at++) assert.deepEqual(said(take(script, move(script, [step.id], main(at))).text), ['remember "a"', 'unremember "b"'], `${step.name} to ${at}`);
  }
});
