/** Texts that are not in the script yet: they stay with their value, are asked about, and never get lost silently. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { dice, lines } from "../model/edit-testing.ts";
import { findStep } from "../model/read.ts";
import { notSaved } from "./editor.ts";
import { check, open } from "./testing.ts";
import type { Opened } from "./testing.ts";
import type { ValueAt } from "./types.ts";
import { heldAt } from "./values.ts";
import { GONE, indexIn } from "./waiting.ts";

/** Types something into a field and goes away from it. */
const typeAndLeave = ({ editor }: Opened, at: ValueAt, text: string): void => {
  assert.equal(editor.startTyping(at, "panel"), true);
  editor.type(text);
  editor.leave();
};
const waits = ({ editor }: Opened): [string, string][] => editor.get().unsaved.map((one) => [`${one.at.key}${one.at.path ? ` ${one.at.path.join()}` : ""}`, one.text]);

/* ------------------------------------------- changed elsewhere, asked later */

test("a change made elsewhere is still asked about after one has done something else here", () => {
  const start = () => {
    const page = open(['log "mine"', 'log "other"']);
    const [first, second] = [page.id('log "mine"'), page.id('log "other"')];
    page.editor.startTyping({ step: first, key: "arg:0" });
    page.editor.type("my long text");
    page.editor.receive(lines('log "theirs"', 'log "other"'));
    page.editor.choose(second);
    return { ...page, first, second };
  };
  const asks = (page: ReturnType<typeof start>) => {
    page.editor.startTyping({ step: page.first, key: "arg:0" });
    assert.deepEqual([page.editor.get().typing?.text, page.editor.get().typing?.outside], ["my long text", "changed"]);
    page.editor.leave();
    assert.match(page.text(), /log "theirs"/, "nothing was written over it");
  };
  const own = start();
  own.editor.setValue(own.second, "arg:0", '"changed"');
  asks(own);
  const code = start();
  code.editor.receive(lines('log "theirs"', 'log "other 2"'), "code");
  asks(code);
});

test("an own change of another field in the same step does not hide what was changed elsewhere", () => {
  const page = open(["math.add 1 2 into $a"]);
  const step = page.id("math.add");
  typeAndLeave(page, { step, key: "arg:0" }, "[1, ");
  page.editor.receive(lines("math.add 7 2 into $a"));
  typeAndLeave(page, { step, key: "arg:1" }, "3");
  page.editor.startTyping({ step, key: "arg:0" });
  assert.equal(page.editor.get().typing?.outside, "changed");
});

test("an own change of another field in the same step is no reason to ask", () => {
  const page = open(["math.add 1 2 into $a"]);
  const step = page.id("math.add");
  typeAndLeave(page, { step, key: "arg:0" }, "[1, ");
  typeAndLeave(page, { step, key: "arg:1" }, "3");
  page.editor.startTyping({ step, key: "arg:0" });
  assert.deepEqual([page.editor.get().typing?.text, page.editor.get().typing?.outside], ["[1, ", null]);
});

test("a step that comes into the script while another of its fields waits is not a change made elsewhere", () => {
  const page = open(["log 1"]);
  page.editor.openAdd({ list: "main", at: 1 });
  page.editor.pick("math.round");
  const [draft] = page.editor.get().unfinished;
  typeAndLeave(page, { step: draft.id, key: "arg:1" }, "[1,");
  typeAndLeave(page, { step: draft.id, key: "arg:0" }, "5");
  assert.equal(page.text(), lines("log 1", "math.round 5 into $rounded"));
  page.editor.startTyping({ step: page.id("math.round"), key: "arg:1" });
  assert.deepEqual([page.editor.get().typing?.text, page.editor.get().typing?.outside], ["[1,", null]);
});

/* -------------------------------------------------- the value changes place */

const WAYS = ["if $a > 1", '  log "a"', "elseif $b > 2", '  log "b"', "elseif $c > 3", '  log "c"', "endif"];

test("a text goes along with its way", () => {
  const page = open(WAYS);
  const step = page.id("if");
  typeAndLeave(page, { step, key: "1:cond" }, "$b >");
  page.editor.moveWay(step, 1, 2);
  assert.deepEqual(waits(page), [["2:cond", "$b >"]]);
  page.editor.startTyping({ step, key: "1:cond" });
  assert.equal(page.editor.get().typing?.text, "$c > 3", "the other way has its own condition");
  page.editor.leave();
  page.editor.startTyping({ step, key: "2:cond" });
  assert.deepEqual([page.editor.get().typing?.text, page.editor.get().typing?.outside], ["$b >", null]);
});

test("a text goes away with the way that is deleted, one is told, and undo brings it back", () => {
  const page = open(WAYS);
  const step = page.id("if");
  typeAndLeave(page, { step, key: "1:cond" }, "$b >");
  page.editor.removeWay(step, 1);
  assert.deepEqual(waits(page), []);
  assert.equal(notSaved(page.editor.get()), "");
  assert.match(page.editor.get().notice!.text, /went with it: \$b >/);
  page.editor.addWay(step, "elseif", "$new > 1");
  page.editor.startTyping({ step, key: "2:cond" });
  assert.equal(page.editor.get().typing?.text, "$new > 1", "a new way does not get the text of the old one");
  page.editor.leave();
  page.editor.undo();
  page.editor.undo();
  assert.deepEqual(waits(page), [["1:cond", "$b >"]]);
});

test("a text goes along with its value in the row, whatever is done before it", () => {
  const start = () => {
    const page = open(["math.max 1 2 3"]);
    const step = page.id("math.max");
    typeAndLeave(page, { step, key: "arg:1" }, "[1, ");
    return { ...page, step };
  };
  const removed = start();
  removed.editor.removeValue(removed.step, "arg:0");
  assert.equal(removed.text(), lines("math.max 2 3"));
  assert.deepEqual(waits(removed), [["arg:0", "[1, "]]);
  const added = start();
  added.editor.addValue(added.step, 0, "9");
  assert.deepEqual(waits(added), [["arg:2", "[1, "]]);
  const moved = start();
  moved.editor.moveValue(moved.step, 1, 0);
  assert.deepEqual(waits(moved), [["arg:0", "[1, "]]);
  const gone = start();
  gone.editor.removeValue(gone.step, "arg:1");
  assert.deepEqual(waits(gone), []);
  // Three of the same: the text alone could not tell which one was moved.
  const same = open(["math.max 1 1 1"]);
  typeAndLeave(same, { step: same.id("math.max"), key: "arg:2" }, "[1, ");
  same.editor.moveValue(same.id("math.max"), 2, 0);
  assert.deepEqual(waits(same), [["arg:0", "[1, "]]);
});

test("a text inside of a condition finds its value when the two sides change places", () => {
  const page = open(["if $a > 5 && $b < 3", '  log "a"', "endif"]);
  const step = page.id("if");
  typeAndLeave(page, { step, key: "0:cond", path: [0, 1] }, "[5");
  page.editor.setValue(step, "0:cond", "$b < 3 && $a > 5");
  assert.deepEqual(waits(page), [["0:cond 1,1", "[5"]]);
});

test("a text for a name that a function gets goes along with that name", () => {
  const page = open(["def f $a $b", "  log 1", "enddef"]);
  const f = page.id("def f");
  typeAndLeave(page, { step: f, key: "param:1" }, "my name");
  page.editor.setParams(f, ["$b"]);
  assert.deepEqual(waits(page), [["param:0", "my name"]]);
  page.editor.setParams(f, []);
  assert.deepEqual(waits(page), []);
});

test("another name in all steps moves nothing", () => {
  const page = open(["set $a as 1", "math.max $a $a 3"]);
  const step = page.id("math.max");
  typeAndLeave(page, { step, key: "arg:1" }, "[1, ");
  page.editor.rename("$a", "$z");
  assert.equal(page.text(), lines("set $z as 1", "math.max $z $z 3"));
  assert.deepEqual(waits(page), [["arg:1", "[1, "]]);
  page.editor.startTyping({ step, key: "arg:1" });
  assert.equal(page.editor.get().typing?.outside, null);
});

test("where it is not certain which value was meant, leaving the field writes nothing, and Enter does", () => {
  const page = open(["math.max 1 2 3"]);
  const step = page.id("math.max");
  page.editor.receive(lines("math.max 1 2 3"));
  typeAndLeave(page, { step, key: "arg:1" }, "[1, ");
  // The whole statement was written anew: nothing of the old values is left.
  page.editor.setValue(step, "code", "math.max 7 8 9 10");
  const [one] = page.editor.get().unsaved;
  assert.deepEqual([one.text, one.ask], ["[1, ", true]);
  page.editor.startTyping(one.at);
  page.editor.leave();
  assert.equal(page.text(), lines("math.max 7 8 9 10"));
  assert.equal(page.editor.get().unsaved.length, 1);
});

test("where one of a row is now", () => {
  assert.deepEqual(indexIn(["a", "b"], ["a", "x"], 1), { index: 1, isSure: true });
  assert.deepEqual(indexIn(["a", "b", "c"], ["c", "a", "b"], 1), { index: 2, isSure: true });
  assert.equal(indexIn(["a", "b", "c"], ["a", "c"], 1), null);
  assert.equal(indexIn(["a"], [], 0), null);
  assert.equal(indexIn(["a", "b", "c"], ["a", "x", "y", "c"], 1)?.isSure, false);
  assert.equal(indexIn(["a", "a", "b"], ["a", "b"], 0)?.isSure, false);
});

test("a doubtful text goes along with its value, too, and comes back to its place when the step says again what it said", () => {
  const page = open(['log "one" "two" "three"', "log 9"]);
  const step = page.id("log");
  const theirs = lines('log "uno" "two" "three"', "log 9");
  typeAndLeave(page, { step, key: "arg:0" }, "ONE");
  page.editor.undo();
  page.editor.startTyping({ step, key: "arg:0" });
  page.editor.type("ONE");
  page.editor.receive(theirs);
  page.editor.choose(page.id("log 9"));
  page.editor.moveValue(step, 0, 2);
  assert.equal(page.text(), lines('log "two" "three" "uno"', "log 9"));
  assert.deepEqual(waits(page), [["arg:2", "ONE"]]);
  page.editor.startTyping({ step, key: "arg:2" });
  assert.equal(page.editor.get().typing?.outside, "changed");
  assert.equal(page.editor.keepTyped(), true);
  assert.equal(page.text(), lines('log "two" "three" "ONE"', "log 9"));

  const back = open(["math.add 1 2 into $a"]);
  back.editor.startTyping({ step: back.id("math.add"), key: "arg:1" });
  back.editor.type("5");
  back.editor.receive(lines("math.add 7 8 into $a"));
  assert.equal(back.editor.get().typing?.outside, "changed");
  back.editor.receive(lines("math.add 1 2 into $a"));
  assert.deepEqual([back.editor.get().typing?.outside, back.editor.get().typing?.at.key], [null, "arg:1"]);
  back.editor.leave();
  assert.equal(back.text(), lines("math.add 1 5 into $a"));
});

/* ---------------------------------------------------------- "Keep mine" */

test("what one keeps is written to the value it was typed for, not to its number", () => {
  const page = open(['log "one" "two"']);
  page.editor.startTyping({ step: page.id("log"), key: "arg:0" });
  page.editor.type("ONE");
  page.editor.receive(lines('log "zero" "one" "two"'));
  assert.equal(page.editor.get().typing?.outside, "changed");
  assert.equal(page.editor.keepTyped(), true);
  assert.equal(page.text(), lines('log "zero" "ONE" "two"'));

  const inside = open(["if $a > 5 && $b < 3", "  log 1", "endif"]);
  inside.editor.startTyping({ step: inside.id("if"), key: "0:cond", path: [0, 1] });
  inside.editor.type("50");
  inside.editor.receive(lines("if $b < 3 && $a > 5", "  log 1", "endif"));
  assert.equal(inside.editor.keepTyped(), true);
  assert.match(inside.text(), /^if \$b < 3 && \$a > 50\n/);
});

test("what one keeps is not written when nobody can say where, and stays in the field", () => {
  const page = open(['log "one" "two"']);
  page.editor.startTyping({ step: page.id("log"), key: "arg:0" });
  page.editor.type("ONE");
  const theirs = lines('log "x" "y" "z"');
  page.editor.receive(theirs);
  assert.equal(page.editor.get().typing?.outside, "changed");
  assert.equal(page.editor.keepTyped(), false);
  assert.equal(page.text(), theirs);
  assert.deepEqual([page.editor.get().typing?.text, page.editor.get().unsaved[0].ask], ["ONE", true]);
  assert.equal(page.editor.take(), true, "Enter says that it belongs here");
  assert.match(page.text(), /"ONE"/);
  assert.deepEqual(page.editor.get().unsaved, []);
});

/* ----------------------------------------------------- the step is gone */

test("what was typed for a step that is gone stays, whatever one does next", async () => {
  const actions: [string, (page: Opened & { z: string }) => unknown][] = [
    ["remove", (page) => page.editor.remove([page.z])],
    ["add a function", (page) => page.editor.addPart("def", "f")],
    ["paste", (page) => page.editor.paste(undefined, "log 5\n")],
    ["cut", (page) => page.editor.cut([page.z])],
    ["wrap", (page) => page.editor.wrap("group", [page.z])],
    ["duplicate", (page) => page.editor.duplicate([page.z])],
    ["move", (page) => page.editor.move([page.z], { list: "main", at: 0 })],
    ["add a heading", (page) => page.editor.addSection({ list: "main", at: 0 }, "Head")],
    ["note", (page) => page.editor.setNote(page.z, "why")],
    ["rename", (page) => page.editor.rename("$q", "$r")],
    ["type elsewhere", (page) => page.editor.startTyping({ step: page.z, key: "arg:0" })],
  ];
  for (const [name, run] of actions) {
    const page = open(['log "a"', 'log "b"', "log $q", 'log "z"']);
    page.editor.startTyping({ step: page.id('log "b"'), key: "arg:0" });
    page.editor.type("a long text");
    page.editor.receive(lines('log "a"', "log $q", 'log "z"'));
    await run({ ...page, z: page.id('log "z"') });
    check(page.editor);
    const [one] = page.editor.get().unsaved;
    assert.equal(one?.text, "a long text", name);
    assert.equal(notSaved(page.editor.get()), "1 value not saved", name);
    // It is there after a reload, too, and can be copied from the bar.
    const again = open(page.text(), { kept: JSON.parse(JSON.stringify(page.editor.kept())) as unknown });
    const [kept] = again.editor.get().unsaved;
    assert.equal(again.editor.startTyping(kept.at, "panel"), true, name);
    assert.deepEqual([again.editor.get().typing?.text, again.editor.get().typing?.outside], ["a long text", "gone"], name);
    assert.equal(await again.editor.copyTyped(), true);
    assert.equal(again.clip.text, "a long text");
    again.editor.useNew();
    assert.deepEqual([again.editor.get().unsaved, again.editor.get().typing], [[], null], name);
  }
});

test("several texts that lose their steps are all there still, and one is told how many", () => {
  const page = open(["set $a as {x: 1}", "set $b as {x: 1}", "log 1"]);
  typeAndLeave(page, { step: page.id("set $a"), key: "value" }, "{one");
  typeAndLeave(page, { step: page.id("set $b"), key: "value" }, "{two");
  page.editor.receive(lines("log 1"));
  assert.deepEqual(page.editor.get().unsaved.map((one) => one.text), ["{one", "{two"]);
  assert.match(page.editor.get().notice!.text, /^2 values .*\{one, \{two/);
  for (const text of ["{one", "{two"]) {
    page.editor.startTyping(page.editor.get().unsaved[0].at, "panel");
    assert.deepEqual([page.editor.get().typing?.text, page.editor.get().typing?.outside], [text, "gone"]);
    page.editor.useNew();
  }
  assert.equal(notSaved(page.editor.get()), "");
});

test("what is deleted here takes its texts along, says so, and undo brings both back", () => {
  const page = open(["set $a as {x: 1}", "log 1"]);
  typeAndLeave(page, { step: page.id("set $a"), key: "value" }, "{one");
  page.editor.remove([page.id("set $a")]);
  assert.deepEqual(page.editor.get().unsaved, []);
  assert.match(page.editor.get().notice!.text, /went with it: \{one/);
  assert.equal(page.editor.get().notice!.undo, true);
  page.editor.undo();
  assert.deepEqual(page.editor.get().unsaved.map((one) => one.text), ["{one"]);
});

/* --------------------------------------------------------- back and on */

test("a text that was put right does not come back as not saved", () => {
  const page = open(["repeat 3", '  log "x"', "endrepeat", 'log "z"']);
  const at = { step: page.id("repeat"), key: "times" };
  typeAndLeave(page, at, "[4");
  page.editor.setValue(page.id('log "z"'), "arg:0", '"zz"');
  typeAndLeave(page, at, "3");
  assert.deepEqual(page.editor.get().unsaved, []);
  page.editor.undo();
  assert.match(page.text(), /log "z"/);
  assert.deepEqual(page.editor.get().unsaved, [], "undo is about the other step");
  while (page.editor.get().undo) page.editor.undo();
  while (page.editor.get().redo) page.editor.redo();
  assert.deepEqual(page.editor.get().unsaved, []);
});

test("what was restored late is not taken back by undo and redo of something else", () => {
  const before = open(["set $a as {x: 1}", "log 1"]);
  typeAndLeave(before, { step: before.id("set $a"), key: "value" }, "{one");
  before.editor.openAdd({ list: "main", at: 2 });
  before.editor.pick("math.add");
  before.editor.choose(null);
  const page = open(["set $a as {x: 1}", "log 1"]);
  page.editor.setValue(page.id("log 1"), "arg:0", "2");
  page.editor.restore(JSON.parse(JSON.stringify(before.editor.kept())));
  // The step with the text was changed by nobody; the kept text is told by its words.
  assert.deepEqual([page.editor.get().unfinished.length, page.editor.get().unsaved.length], [1, 1]);
  page.editor.undo();
  page.editor.redo();
  assert.deepEqual([page.editor.get().unfinished.length, page.editor.get().unsaved.length], [1, 1]);
  assert.deepEqual(page.editor.get().unfinished[0].place, { list: "main", at: 2 });
  check(page.editor);
});

test("the offer in the footer goes when something newer would be undone", () => {
  const page = open(["set $total as 5", "log $total", "math.add 1 2"]);
  page.editor.startTyping({ step: page.id("set"), key: "name" });
  page.editor.type("sum");
  page.editor.take(1);
  assert.ok(page.editor.get().notice?.left);
  const at = { step: page.id("math.add"), key: "arg:0" };
  typeAndLeave(page, at, "[1");
  page.editor.startTyping(at);
  page.editor.cancel();
  assert.equal(page.editor.get().notice, null);
  assert.equal(page.editor.renameLeft(), false);
});

/* ------------------------------------------------------------ at random */

/**
 * Every value is another number, and the text that waits for a value has the same number in it. So one sees
 * at any time whether a text stands at its own value, whatever was done here and elsewhere in between.
 */
test("values, ways and conditions change places at random: a text always waits at its own value, or says that its value is gone", () => {
  let [found, asked, gone] = [0, 0, 0];
  for (let seed = 1; seed <= 60; seed++) {
    const roll = dice(seed * 104729);
    let time = 0;
    const page = open(["math.max 101 102 103", "if $a > 104 && $b < 105", "  log 1", "elseif $c > 106", "  log 2", "elseif $d > 107", "  log 3", "endif"], { now: () => time });
    const { editor } = page;
    const [max, block] = [page.id("math.max"), page.id("if")];
    let next = 108;
    const done: string[] = [];
    const args = () => findStep(editor.get().script, max)!.slots.length;
    const ways = () => findStep(editor.get().script, block)!.ways.length;
    const swapped = (text: string): string => {
      const [a, b] = text.split(" && ");
      return b === undefined ? text : `${b} && ${a}`;
    };
    for (let round = 0; round < 40; round++) {
      const row = roll(args());
      const way = roll(ways());
      const cond = heldAt({ ctx: editor.ctx(), unfinished: [] }, { step: block, key: `${way}:cond` })!.text;
      switch (roll(14)) {
        case 0: case 1: done.push("wait"); typeAndLeave(page, { step: max, key: `arg:${row}` }, `[${heldAt({ ctx: editor.ctx(), unfinished: [] }, { step: max, key: `arg:${row}` })!.text}`); break;
        case 2: case 3: {
          done.push("wait inside");
          const path = cond.includes("&&") ? [roll(2), 1] : [1];
          const at = { step: block, key: `${way}:cond`, path };
          typeAndLeave(page, at, `[${heldAt({ ctx: editor.ctx(), unfinished: [] }, at)!.text}`);
          break;
        }
        case 4: done.push("add"); editor.addValue(max, roll(args() + 1), String(next++)); break;
        case 5: done.push("remove"); if (args() > 1) editor.removeValue(max, `arg:${row}`); break;
        case 6: done.push("move"); editor.moveValue(max, row, roll(args())); break;
        case 7: done.push("move way"); editor.moveWay(block, way, roll(ways())); break;
        case 8: done.push("remove way"); if (way > 0) editor.removeWay(block, way); break;
        case 9: done.push("add way"); if (ways() < 5) editor.addWay(block, "elseif", `$e > ${next++}`); break;
        case 10: done.push("swap"); editor.setValue(block, `${way}:cond`, swapped(cond)); break;
        case 11: done.push("elsewhere"); {
          time += 60_000;
          const text = page.text().split("\n");
          const values = text[0].split(" ").slice(1);
          const kind = roll(4);
          if (kind === 0) values.splice(roll(values.length + 1), 0, String(next++));
          if (kind === 1 && values.length > 1) values.splice(roll(values.length), 1);
          if (kind === 2) values.reverse();
          text[0] = `math.max ${values.join(" ")}`;
          if (kind === 3) text[1] = `if ${swapped(text[1].slice(3).replace(" then", ""))}`;
          editor.receive(text.join("\n"), "elsewhere");
          break;
        }
        case 12: done.push("undo"); if (!editor.undo()) editor.undo(); break;
        case 13: done.push("redo"); editor.redo(); break;
      }
      const said = `seed ${seed}, round ${round}: ${done.slice(-5).join(", ")}\n${page.text()}${JSON.stringify(editor.get().unsaved, null, 1)}`;
      for (const one of editor.get().unsaved) {
        const held = heldAt({ ctx: editor.ctx(), unfinished: [] }, one.at);
        const number = one.text.slice(1);
        if (one.why === GONE) {
          gone++;
          assert.equal(held, null, said);
          assert.ok(!new RegExp(`\\b${number}\\b`).test(page.text()), `its value is there. ${said}`);
        } else if (one.ask || one.now?.guessed) asked++;
        else {
          found++;
          assert.equal(held?.text, number, said);
        }
      }
      try {
        check(editor);
      } catch (error) {
        assert.fail(`${(error as Error).message}. ${said}`);
      }
    }
  }
  // The test would say nothing if nothing had waited.
  assert.ok(found > 2000 && gone > 20, `found ${found}, asked ${asked}, gone ${gone}`);
  assert.ok(asked < found / 10, `one is asked too often: found ${found}, asked ${asked}, gone ${gone}`);
});
