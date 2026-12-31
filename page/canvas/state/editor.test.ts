import assert from "node:assert/strict";
import { test } from "node:test";
import { lines, SAMPLE } from "../model/edit-testing.ts";
import { notFinished, notSaved } from "./editor.ts";
import { check, open } from "./testing.ts";

const ABC = ['log "a"', 'log "b"', 'log "c"'];

/* ------------------------------------------------------ findings of the audit */

test("A1: a step is added at the place that was pressed, also in a block and before the first line", () => {
  const { editor, id, text, chosen } = open(["if $a > 1", "  log 1", "endif", "log 2"]);
  const way = editor.get().script.parts[0].list.items[0];
  assert.ok(way.type === "step");
  editor.openAdd({ list: way.ways[0].list.id, at: 1 });
  editor.pick("break");
  assert.equal(text(), lines("if $a > 1", "  log 1", "  break", "endif", "log 2"));
  assert.deepEqual(chosen(), ["break"]);
  editor.openAdd({ list: "main", at: 0 });
  editor.pick("log");
  editor.type("first");
  editor.take();
  assert.equal(text().split("\n")[0], 'log "first"');
  assert.equal(editor.openAdd({ list: "nowhere", at: 0 }), false, "a place that is not there writes nothing");
  assert.match(editor.get().notice!.text, /not there any more/);
  assert.equal(id("log 2").length > 0, true);
});

test("A2: moving a step changes the script, and it stays chosen", () => {
  const { editor, id, text, chosen, out } = open(["log 1", "log 2", "log 3", "log 4"]);
  const four = id("log 4");
  editor.choose(four);
  editor.move([four], { list: "main", at: 1 });
  assert.equal(text(), lines("log 1", "log 4", "log 2", "log 3"));
  assert.deepEqual([editor.get().chosen, chosen(), out.length], [[four], ["log 4"], 1]);
  editor.move([four], { list: "main", at: 1 });
  assert.equal(out.length, 1, "nothing changed, so nothing is written");
});

test("A3: cut and paste takes the note, the title and the mark along", async () => {
  const { editor, id, text, chosen, clip } = open(["# Why this is here", '@title "One"', "@disabled", "log 1", "log 2", "log 3"]);
  editor.choose(id("log 1"));
  assert.equal(await editor.cut(), true);
  assert.equal(text(), lines("log 2", "log 3"));
  assert.match(clip.text, /Why this is here/);
  assert.deepEqual(chosen(), ["log 2"], "the next step is chosen");
  editor.choose(id("log 3"));
  assert.equal(await editor.paste(), true);
  assert.equal(text(), lines("log 2", "log 3", "# Why this is here", '@title "One"', "@disabled", "log 1"));
  assert.deepEqual(chosen(), ["log 1"]);
});

test("A3: a clipboard that does not work deletes nothing", async () => {
  const { editor, id, text } = open(ABC, { clipboard: { read: () => Promise.reject(new Error()), write: () => Promise.reject(new Error()) } });
  editor.choose(id('log "a"'));
  assert.equal(await editor.cut(), false);
  assert.equal(text(), lines(...ABC));
  assert.match(editor.get().notice!.text, /could not be used/);
});

test("A4: a line that an agent adds above moves neither the typing nor the selection", () => {
  const { editor, id, text, chosen } = open(ABC);
  const b = id('log "b"');
  editor.startTyping({ step: b, key: "arg:0" });
  editor.type("b, typed");
  editor.receive(lines('log "new"', ...ABC));
  assert.deepEqual([editor.get().typing?.at.step, editor.get().typing?.text, editor.get().typing?.outside], [b, "b, typed", null]);
  assert.deepEqual(chosen(), ['log "b"']);
  editor.leave();
  assert.equal(text(), lines('log "new"', 'log "a"', 'log "b, typed"', 'log "c"'));
});

test("A4: when the step itself was changed elsewhere nothing is written until one decides", () => {
  const start = () => {
    const opened = open(ABC);
    opened.editor.startTyping({ step: opened.id('log "b"'), key: "arg:0" });
    opened.editor.type("mine");
    opened.editor.receive(lines('log "a"', 'log "theirs"', 'log "c"'));
    assert.equal(opened.editor.get().typing?.outside, "changed");
    opened.editor.leave(); // the press on a button of the bar
    assert.equal(opened.editor.get().typing?.text, "mine");
    assert.equal(opened.text(), lines('log "a"', 'log "theirs"', 'log "c"'));
    return opened;
  };
  const mine = start();
  assert.equal(mine.editor.keepTyped(), true);
  assert.equal(mine.text(), lines('log "a"', 'log "mine"', 'log "c"'));
  assert.equal(mine.editor.get().typing, null);

  const theirs = start();
  theirs.editor.useNew();
  assert.deepEqual([theirs.editor.get().typing?.text, theirs.editor.get().typing?.outside, theirs.editor.get().typing?.fresh], ["theirs", null, true]);
  theirs.editor.leave();
  assert.equal(theirs.text(), lines('log "a"', 'log "theirs"', 'log "c"'));

  // Going to another step is no answer: the text is kept, and the question comes again.
  const later = start();
  later.editor.choose(later.id('log "c"'));
  assert.equal(later.text(), lines('log "a"', 'log "theirs"', 'log "c"'));
  assert.equal(notSaved(later.editor.get()), "1 value not saved");
  later.editor.startTyping({ step: later.id('log "theirs"'), key: "arg:0" });
  assert.deepEqual([later.editor.get().typing?.text, later.editor.get().typing?.outside], ["mine", "changed"]);
});

test("A4: when the step is gone, what was typed can be copied and goes nowhere", async () => {
  const { editor, id, text, clip } = open(ABC);
  editor.startTyping({ step: id('log "b"'), key: "arg:0" }, "panel");
  editor.type("a long text");
  editor.receive(lines('log "a"', 'log "c"'));
  assert.equal(editor.get().typing?.outside, "gone");
  editor.leave();
  assert.equal(await editor.copyTyped(), true);
  assert.equal(clip.text, "a long text");
  assert.equal(editor.keepTyped(), false);
  editor.useNew();
  assert.equal(editor.get().typing, null);
  assert.equal(text(), lines('log "a"', 'log "c"'));
  check(editor);
});

test("A4: the same change of another field of the step asks, too; an untouched field just shows the new value", () => {
  const { editor, id } = open(["math.add 1 2 into $a"]);
  editor.startTyping({ step: id("math.add"), key: "arg:0" });
  editor.receive(lines("math.add 7 2 into $a"));
  assert.deepEqual([editor.get().typing?.text, editor.get().typing?.was, editor.get().typing?.outside], ["7", "7", null]);
  editor.type("8");
  editor.receive(lines("math.add 7 3 into $a"));
  assert.equal(editor.get().typing?.outside, "changed");
  editor.receive(lines("math.add 7 2 into $a"));
  assert.equal(editor.get().typing?.outside, null, "it says again what it said");
});

test("A5: a value is written to its own step when one goes to another at once", () => {
  const { editor, id, text, out } = open(["math.add 1 2", "log 5"]);
  const [add, log] = [id("math.add"), id("log 5")];
  editor.startTyping({ step: add, key: "arg:1" });
  editor.type("20");
  editor.startTyping({ step: log, key: "arg:0" });
  assert.equal(text(), lines("math.add 1 20", "log 5"));
  editor.type("50");
  editor.choose(add);
  assert.equal(text(), lines("math.add 1 20", "log 50"));
  assert.equal(out.length, 2);
});

test("A5: closing the panel, another part, deleting, undoing: all write first", () => {
  const { editor, id, text } = open(["def f", "  log 9", "enddef", "log 1", "log 2"]);
  const type = (what: string) => {
    editor.startTyping({ step: id("log ", 1), key: "arg:0" }, "panel");
    editor.type(what);
  };
  type("10");
  editor.setPanel(false);
  assert.match(text(), /log 10\n/);
  type("11");
  editor.openPart(id("def f"));
  assert.match(text(), /log 11\n/);
  type("12");
  editor.remove([id("log 2")]);
  assert.equal(text(), lines("def f", "  log 9", "enddef", "log 12"));
});

test("A6: nothing chosen, or only the start card: Delete deletes nothing", () => {
  const { editor, text, out } = open(ABC);
  assert.equal(editor.remove(), false);
  editor.choose("main");
  assert.equal(editor.remove(), false);
  assert.match(editor.get().notice!.text, /start stays/);
  assert.deepEqual([text(), out], [lines(...ABC), []]);
});

test("A7: deleting the first step leaves the heading", () => {
  const { editor, id, text, chosen } = open(["# My workflow", "", "log 1", "log 2"]);
  editor.choose(id("log 1"));
  editor.remove();
  assert.equal(text(), lines("# My workflow", "", "log 2"));
  assert.deepEqual(chosen(), ["log 2"]);
  editor.remove();
  assert.deepEqual(editor.get().chosen, ["main"], "nothing is left but the start card");
});

test("A8: one number in a condition changes nothing else in it; further values stay", () => {
  const { editor, id, text } = open(["if $a > 1 && ($b > 1 || $c > 1)", "  log 1", "endif", "math.multiply 100 1.1 2 into $x"]);
  editor.startTyping({ step: id("if"), key: "0:cond", path: [1, 0, 0, 1] });
  assert.deepEqual([editor.get().typing?.text, editor.get().typing?.was], ["1", "1"]);
  editor.type("5");
  editor.leave();
  assert.equal(text().split("\n")[0], "if $a > 1 && ($b > 5 || $c > 1)");
  editor.startTyping({ step: id("math.multiply"), key: "arg:0" });
  editor.type("200");
  editor.leave();
  assert.match(text(), /math\.multiply 200 1\.1 2 into \$x/);
});

test("A9: the last step of a loop can be deleted, and the loop can still be read", () => {
  const { editor, id, text, chosen } = open(["for $a in $list", "  log $a", "endfor"]);
  editor.choose(id("log"));
  editor.remove();
  assert.equal(text(), lines("for $a in $list", "", "endfor"));
  assert.deepEqual(chosen(), ["for $a in $list"], "the block around it is chosen");
  assert.deepEqual(editor.get().script.problems, []);
});

test("A10: the first step of an empty script can be undone", () => {
  const { editor, text, out } = open("");
  editor.openAdd({ list: "main", at: 0 });
  editor.pick("log");
  editor.type("Hello");
  editor.take();
  assert.equal(text(), 'log "Hello"\n');
  editor.undo();
  assert.equal(text(), "");
  assert.equal(out.at(-1), "");
  assert.deepEqual(editor.get().unfinished.length, 1, "the step is unfinished again");
  editor.undo();
  assert.deepEqual([editor.get().unfinished, editor.get().undo], [[], null]);
  editor.redo();
  editor.redo();
  assert.equal(text(), 'log "Hello"\n');
});

test("A10: one word typed is one entry, with its name, and undo brings the selection back", () => {
  const { editor, id, text, chosen } = open(ABC);
  editor.startTyping({ step: id('log "a"'), key: "arg:0" });
  for (const letters of ["H", "He", "Hel", "Hell", "Hello"]) editor.type(letters);
  editor.leave();
  assert.match(editor.get().undo!, /Value of Log changed/);
  editor.choose(id('log "c"'));
  editor.undo();
  assert.equal(text(), lines(...ABC));
  assert.deepEqual([chosen(), editor.get().undo], [['log "a"'], null]);
  assert.match(editor.get().notice!.text, /^Undone: Value of Log/);
  editor.redo();
  assert.match(text(), /Hello/);
});

test("A10: an open field follows the script; what was just typed is taken back with undo", () => {
  const { editor, id, text } = open(ABC);
  editor.startTyping({ step: id('log "a"'), key: "arg:0" });
  editor.type("x");
  editor.undo();
  assert.deepEqual([text(), editor.get().typing], [lines(...ABC), null]);
  editor.redo();
  assert.equal(text(), lines('log "x"', 'log "b"', 'log "c"'));
});

test("A10: undo asks before it takes back what somebody else changed", () => {
  const { editor, id, text } = open(ABC);
  editor.choose(id('log "a"'));
  editor.remove();
  editor.receive(lines('log "b"', 'log "agent"', 'log "c"'));
  editor.receive(lines('log "b"', 'log "agent 2"', 'log "c"'));
  assert.equal(editor.undo(), false);
  assert.match(text(), /agent 2/);
  assert.match(editor.get().notice!.text, /not yours. Undo it, too/);
  assert.equal(editor.undo(), true);
  assert.equal(text(), lines('log "b"', 'log "c"'), "all that was changed elsewhere in a row is one entry");
  assert.equal(editor.undo(), true);
  assert.equal(text(), lines(...ABC));
  editor.redo();
  editor.redo();
  assert.match(text(), /agent 2/);
});

test("A11: a half-typed object stays in its field, is counted, and comes back", () => {
  const { editor, id, text } = open(["set $o as {id: 1}", "log 1"]);
  const at = { step: id("set"), key: "value" };
  editor.startTyping(at, "panel");
  editor.type("{id: 1, name: ");
  assert.equal(editor.take(), false);
  assert.equal(editor.get().typing?.text, "{id: 1, name: ", "one stays in the field");
  editor.choose(id("log"));
  assert.equal(text(), lines("set $o as {id: 1}", "log 1"));
  const [unsaved] = editor.get().unsaved;
  assert.equal(unsaved.text, "{id: 1, name: ");
  assert.match(unsaved.why, /not closed|missing/);
  assert.equal(notSaved(editor.get()), "1 value not saved");
  editor.startTyping(at);
  assert.equal(editor.get().typing?.text, "{id: 1, name: ");
  editor.type('{id: 1, name: "a"}');
  editor.leave();
  assert.match(text(), /\{id: 1, name: "a"\}/);
  assert.equal(notSaved(editor.get()), "");

  // Choosing in the panel what stands there already is an answer, too.
  editor.startTyping(at);
  editor.type("{");
  editor.leave();
  assert.equal(notSaved(editor.get()), "1 value not saved");
  editor.setValue(at.step, at.key, '{id: 1, name: "a"}');
  assert.equal(notSaved(editor.get()), "");
});

test("A11: a text stays a text, whatever is typed into it, also with quotes in it", () => {
  const { editor, id, text } = open(ABC);
  const written = (typed: string) => {
    editor.startTyping({ step: id("log"), key: "arg:0" });
    editor.type(typed);
    editor.leave();
    return text().split("\n")[0];
  };
  assert.equal(written("[draft]"), 'log "[draft]"');
  assert.equal(written("12"), 'log "12"');
  assert.equal(written('say "yes"'), 'log "say \\"yes\\""');
  assert.equal(written('"yes"'), 'log "\\"yes\\""');
  assert.equal(written("{id: 1}"), 'log "{id: 1}"');
  assert.deepEqual(editor.get().unsaved, []);
});

test("A12: every action works on a row of the shared Set card, for it is a step of its own", async () => {
  const { editor, id, text, chosen, clip } = open(["set $a as 1", "set $b as 2", "set $c as 3"]);
  editor.choose(id("set $b"));
  assert.equal(await editor.copy(), true);
  assert.equal(clip.text, "set $b as 2\n");
  editor.duplicate();
  assert.equal(text(), lines("set $a as 1", "set $b as 2", "set $b as 2", "set $c as 3"));
  assert.deepEqual(chosen(), ["set $b as 2"]);
  assert.notEqual(editor.get().chosen[0], id("set $b"), "the copy is chosen");
  editor.remove();
  assert.equal(text(), lines("set $a as 1", "set $b as 2", "set $c as 3"));
});

/* ----------------------------------------------------------- from the page */

test("what the editor wrote and what comes back late is no change from elsewhere", () => {
  const out: string[] = [];
  let time = 0;
  const { editor, id, text } = open(["log 1"], { onChange: (next) => void out.push(next), now: () => time });
  for (const value of ["2", "3", "4"]) {
    editor.startTyping({ step: id("log"), key: "arg:0" });
    editor.type(value);
    editor.leave();
  }
  assert.deepEqual(out, ["log 2\n", "log 3\n", "log 4\n"]);
  editor.receive(out[0]);
  editor.receive(out[1]);
  assert.equal(text(), "log 4\n");
  editor.receive(out[2]);
  time = 2000;
  editor.receive(out[1]); // the save of the second one, read from the disk
  assert.equal(text(), "log 4\n");
  assert.equal(editor.get().undo, "Value of Log changed");
  time = 60_000;
  editor.receive(out[1]); // a minute later somebody really went back to it
  assert.equal(text(), "log 3\n");
  assert.equal(editor.get().undo, "Change made elsewhere");
});

test("a page that never answers late scripts does not lose a change made elsewhere", () => {
  const { editor, id, text } = open(["log 1"], { onChange: () => {} });
  editor.setValue(id("log"), "arg:0", "2");
  editor.receive(lines("log 2", "log 3"));
  assert.equal(text(), lines("log 2", "log 3"));
});

test("the state is the same object while nothing changed, and the page hears of one thing once", () => {
  const { editor, id, out } = open(ABC);
  const [first] = [editor.get()];
  let heard = 0;
  editor.subscribe(() => void heard++);
  editor.leave();
  editor.receive(first.script.text);
  editor.find(null);
  assert.equal(editor.get(), first);
  assert.equal(heard, 0);
  editor.startTyping({ step: id("log"), key: "arg:0" });
  editor.type("x");
  heard = 0;
  editor.remove([id('log "b"')]);
  assert.equal(heard, 1);
  assert.deepEqual(out, [lines('log "x"', 'log "c"')], "the typed value and the deletion reach the page together");
});

test("while half a block is typed in the code nothing lets go of its step", () => {
  const { editor, id, chosen, out, text } = open(["log 1", "log 2"]);
  const two = id("log 2");
  editor.choose(two);
  editor.openAdd({ list: "main", at: 2 });
  editor.pick("math.add");
  editor.choose(two);
  editor.receive(lines("if $a", "log 1", "log 2"), "code");
  assert.equal(out.length, 1, "the code view hands its text on through the editor");
  assert.equal(editor.remove([two]), false);
  assert.match(editor.get().notice!.text, /repaired in the code first/);
  editor.receive(lines("if $a", "log 1", "endif", "log 2"), "code");
  assert.deepEqual([chosen(), editor.get().chosen, editor.get().unfinished[0].place], [["log 2"], [two], { list: "main", at: 2 }]);
  editor.undo();
  editor.undo();
  assert.equal(text(), lines("log 1", "log 2"));
  assert.deepEqual([editor.get().chosen, editor.get().unfinished.length], [[two], 1]);
  for (const letters of ["l", "lo", "log", "log 3"]) editor.receive(lines("log 1", "log 2", letters), "code");
  editor.undo();
  assert.equal(text(), lines("log 1", "log 2"), "letters typed in the code at one place are one entry");
  check(editor);
});

/* ------------------------------------------------------------- choosing */

test("choosing: one, more, a range, everything, and always in reading order", () => {
  const { editor, id, chosen } = open(["log 1", "if $a", "  log 2", "endif", "log 3"]);
  editor.choose(id("log 3"));
  editor.choose(id("log 1"), "add");
  assert.deepEqual(chosen(), ["log 1", "log 3"]);
  editor.choose(id("log 1"), "add");
  assert.deepEqual(chosen(), ["log 3"]);
  editor.choose(id("log 1"));
  editor.choose(id("log 2"), "range");
  assert.deepEqual(chosen(), ["log 1", "if $a", "log 2"]);
  editor.choose(id("if"), "range");
  assert.deepEqual(chosen(), ["log 1", "if $a"]);
  editor.chooseAll();
  assert.equal(chosen().length, 4);
  editor.choose(null);
  editor.chooseNext();
  assert.deepEqual(editor.get().chosen, ["main"]);
  editor.chooseNext();
  editor.chooseNext("range");
  assert.deepEqual(chosen(), ["log 1", "if $a"]);
  editor.choosePrevious("range");
  editor.choosePrevious();
  editor.choosePrevious();
  assert.deepEqual(editor.get().chosen, ["main"]);
});

test("a folded block hides its steps from the keys, and folding chooses the block", () => {
  const { editor, id, chosen } = open(["if $a", "  log 1", "endif", "log 2"]);
  editor.choose(id("log 1"));
  editor.fold(id("if"));
  assert.deepEqual(chosen(), ["if $a"]);
  editor.chooseNext();
  assert.deepEqual(chosen(), ["log 2"]);
  editor.choose(id("log 1"));
  assert.equal(editor.get().folds.size, 0, "a step that is chosen has to be in sight");
  editor.foldAll(true);
  assert.deepEqual([chosen(), editor.get().folds.size], [["if $a"], 1]);
  editor.foldAll(false);
  assert.equal(editor.get().folds.size, 0);
});

test("the panel opens with the first chosen step, and then stays as it was left", () => {
  const { editor, id } = open(ABC);
  assert.equal(editor.get().panel, false);
  editor.choose(id("log"));
  assert.equal(editor.get().panel, true);
  editor.setPanel(false);
  editor.choose(id("log", 1));
  assert.equal(editor.get().panel, false);
  assert.equal(open(ABC, { panel: false }).editor.get().panel, false);
});

test("a step in another part opens that part", () => {
  const { editor, id } = open(["def f", "  log 1", "enddef", "f"]);
  editor.choose(id("log 1"));
  assert.equal(editor.get().part, id("def f"));
  editor.receive("log 5\n");
  assert.equal(editor.get().part, "main", "the function is gone");
  const named = open(["def f", "  log 1", "enddef", "f"], { part: "f" });
  assert.equal(named.editor.get().part, named.id("def f"));
});

/* ------------------------------------------------------------ unfinished */

test("a picked step is not in the script before its last value is there; Enter goes from gap to gap", () => {
  const { editor, text, chosen, out } = open(["log 1"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("math.add");
  assert.deepEqual([chosen(), editor.get().typing?.at.key, out], [["? math.add"], "arg:1", []], "the sentence is: Add {1} to {0}");
  assert.equal(notFinished(editor.get()), "1 step not finished");
  editor.type("5");
  editor.take();
  assert.deepEqual([editor.get().typing?.at.key, out], ["arg:0", []]);
  editor.type("7");
  editor.take();
  assert.equal(text(), lines("log 1", "math.add 7 5 into $sum"));
  assert.deepEqual([chosen(), editor.get().typing, editor.get().unfinished], [["math.add 7 5 into $sum"], null, []]);
});

test("an unfinished step holds its place, stays when one goes away, and can be deleted", () => {
  const { editor, id, text } = open(["log 1", "log 2", "log 3"]);
  editor.openAdd({ list: "main", at: 2 });
  editor.pick("math.add");
  editor.type("5");
  editor.choose(id("log 1"));
  const [draft] = editor.get().unfinished;
  assert.deepEqual(draft.values, { "arg:1": "5" });
  editor.receive(lines("log 0", "log 1", "log 2", "log 3"));
  assert.deepEqual(editor.get().unfinished[0].place, { list: "main", at: 3 });
  editor.startTyping({ step: draft.id, key: "arg:0" });
  editor.type("6");
  editor.leave();
  assert.equal(text(), lines("log 0", "log 1", "log 2", "math.add 6 5 into $sum", "log 3"));

  editor.openAdd({ list: "main", at: 0 });
  editor.pick("math.add");
  editor.remove();
  assert.deepEqual(editor.get().unfinished, []);
  editor.undo();
  assert.equal(editor.get().unfinished.length, 1);
});

test("a new loop: the list first, and the item gets its name from it", () => {
  const { editor, text, chosen } = open(["$orders = [1, 2]"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.typeAdd("for each");
  editor.take();
  assert.equal(editor.get().typing?.at.key, "list");
  editor.type("$orders");
  editor.take();
  assert.equal(text(), lines("$orders = [1, 2]", "for $order in $orders", "", "endfor"));
  assert.deepEqual(chosen(), ["for $order in $orders"]);
});

test("put into: the steps stay in the script as they were until the condition is there", () => {
  const { editor, id, text, out, chosen } = open(["log 1", "log 2", "log 3"]);
  editor.choose([id("log 1"), id("log 2")]);
  assert.equal(editor.wrap("if"), true);
  assert.deepEqual([out, chosen(), editor.get().typing?.at.key], [[], ["? if"], "0:cond"]);
  editor.type("$a >");
  editor.leave();
  assert.deepEqual([out, editor.get().unsaved.length], [[], 1]);
  editor.startTyping({ step: editor.get().unfinished[0].id, key: "0:cond" });
  editor.type("$a > 1");
  editor.take();
  assert.equal(text(), lines("if $a > 1 then", "  log 1", "  log 2", "endif", "log 3"));
  assert.deepEqual([chosen(), editor.get().unsaved], [["if $a > 1 then"], []]);
  editor.undo();
  assert.equal(text(), lines("log 1", "log 2", "log 3"));
  assert.equal(editor.get().unfinished.length, 1);
  assert.equal(editor.wrap("while", [id("log 1"), id("log 3")]), false, "only neighbours");
  assert.equal(editor.wrap("group", [id("log 3")]), true);
  assert.match(text(), /do\n {2}log 3\nenddo/);
});

test("what is not finished and not saved survives a reload", () => {
  const { editor, id } = open(["log 1", "if $a", "  log 2", "endif", "set $n as {a: 1}"]);
  const way = editor.get().script.parts[0].list.items[1];
  assert.ok(way.type === "step");
  editor.fold(id("if"));
  editor.openAdd({ list: way.ways[0].list.id, at: 1 });
  editor.pick("math.add");
  editor.type("5");
  editor.startTyping({ step: id("set"), key: "value" });
  editor.type("{a: ");
  editor.fold(id("if"));
  editor.leave();
  editor.choose(id("log 1"));
  editor.fold(id("if"));
  const kept = JSON.parse(JSON.stringify(editor.kept())) as unknown;

  // A line was added in the meantime.
  const again = open(["log 0", "log 1", "if $a", "  log 2", "endif", "set $n as {a: 1}"], { kept });
  const state = again.editor.get();
  const block = state.script.parts[0].list.items[2];
  assert.ok(block.type === "step");
  assert.deepEqual([...state.folds], [block.id]);
  assert.deepEqual(state.unfinished.map(({ place, values, entry }) => ({ place, values, entry })), [{ place: { list: block.ways[0].list.id, at: 1 }, values: { "arg:1": "5" }, entry: "math.add" }]);
  assert.deepEqual(state.unsaved.map((one) => [one.at.step, one.text]), [[again.id("set"), "{a: "]]);
  again.editor.startTyping({ step: again.id("set"), key: "value" });
  assert.equal(again.editor.get().typing?.outside, null);
  for (const wrong of [null, 5, "x", {}, { version: 2 }, { version: 1, folds: 3, unfinished: [{}], unsaved: [{ step: 9 }, null] }]) check(open(ABC, { kept: wrong }).editor);
});

test("an unfinished step goes up and down with the keys, also into a block", () => {
  const { editor, text } = open(["log 1", "if $a", "  log 2", "endif"]);
  editor.openAdd({ list: "main", at: 0 });
  editor.pick("math.add");
  const at = () => editor.get().unfinished[0].place;
  assert.equal(editor.nudge(1), true);
  assert.deepEqual(at(), { list: "main", at: 1 });
  editor.nudge(1);
  assert.notEqual(at().list, "main", "into the block below");
  editor.nudge(-1);
  editor.nudge(-1);
  assert.deepEqual(at(), { list: "main", at: 0 });
  assert.equal(editor.nudge(-1), false);
  editor.undo();
  assert.deepEqual(at(), { list: "main", at: 1 });
  assert.equal(text(), lines("log 1", "if $a", "  log 2", "endif"));
});

test("two steps picked one after the other at the same place are written in that order", () => {
  const { editor, text } = open(["log 1", "log 9"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("math.add", "more");
  editor.pick("math.subtract");
  const [first, second] = editor.get().unfinished;
  for (const [draft, value] of [[first, "1"], [second, "5"]] as const) for (const key of ["arg:0", "arg:1"]) editor.setValue(draft.id, key, value);
  assert.equal(text(), lines("log 1", "math.add 1 1 into $sum", "math.subtract 5 5 into $difference", "log 9"));
  assert.deepEqual(editor.get().unfinished, []);
});

test("leaving the last empty value writes the step, and what one pressed still reaches it", () => {
  const { editor, text, chosen } = open(["log 1"]);
  const start = () => {
    editor.openAdd({ list: "main", at: 1 });
    editor.pick("math.add");
    const { id } = editor.get().unfinished[0];
    editor.setValue(id, "arg:0", "1");
    editor.startTyping({ step: id, key: "arg:1" });
    editor.type("5");
    return id;
  };
  // The button was drawn with the first id of the step. The press leaves the field, which writes the step.
  editor.setNote(start(), "Why");
  assert.equal(text(), lines("log 1", "# Why", "math.add 1 5 into $sum"));
  editor.remove([start()]);
  assert.equal(text(), lines("log 1", "# Why", "math.add 1 5 into $sum"));
  editor.choose(start());
  assert.deepEqual(chosen(), ["math.add 1 5 into $sum2"], "$sum is taken by then");
  assert.equal(editor.get().unfinished.length, 0);
});

test("Tab goes on to the next value, and writes the one it leaves", () => {
  const { editor, id, text } = open(["math.add 1 2 into $sum"]);
  editor.startTyping({ step: id("math.add"), key: "arg:1" });
  editor.type("20");
  editor.take(undefined, "next");
  assert.equal(editor.get().typing?.at.key, "arg:0", "the sentence is: Add 2 to 1");
  editor.take(undefined, "next");
  assert.equal(editor.get().typing?.at.key, "result");
  editor.take(undefined, "next");
  assert.equal(editor.get().typing, null);
  assert.equal(text(), lines("math.add 1 20 into $sum"));
});

test("Tab after a value was taken away goes to the one behind it, and skips none", () => {
  const { editor, id, text } = open(["log 1 2 3"]);
  const at = (index: number) => ({ step: id("log"), key: `arg:${index}` });
  editor.startTyping(at(0));
  editor.type("");
  editor.take(undefined, "next");
  assert.equal(text(), lines("log 2 3"));
  assert.deepEqual([editor.get().typing?.at.key, editor.get().typing?.text], ["arg:0", "2"]);
  // The panel says itself which field is the next one that a person sees.
  editor.type("");
  editor.take(undefined, "next", at(1));
  assert.equal(text(), lines("log 3"));
  assert.deepEqual([editor.get().typing?.at.key, editor.get().typing?.text], ["arg:0", "3"]);
  // Nothing was taken away, so the last one is left.
  editor.take(undefined, "next", null);
  assert.equal(editor.get().typing, null);
});

test("nothing can be put into a block that is not there yet, and it says so", () => {
  const { editor, text } = open(["log 1"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("if");
  const { id } = editor.get().unfinished[0];
  assert.equal(editor.openAdd({ list: id, at: 0 }), false);
  assert.match(editor.get().notice!.text, /not finished yet/);
  assert.equal(editor.get().typing?.at.step, id, "it leads to what is missing");
  assert.equal(editor.move([editor.get().script.parts[0].list.items[0].id], { list: id, at: 0 }), false);
  assert.equal(text(), "log 1\n");
});

test("the card for a new step: Escape brings back what was chosen, and nothing to put together says why", () => {
  const { editor, id, chosen } = open(["log 1"]);
  editor.choose(id("log 1"));
  editor.openAdd({ list: "main", at: 0 });
  assert.deepEqual(chosen(), []);
  assert.equal(editor.cancel(), true);
  assert.deepEqual(chosen(), ["log 1"]);
  assert.equal(editor.cancel(), false);
  assert.equal(editor.wrap("if", []), false);
  assert.equal(editor.wrap("if", ["main"]), false);
  assert.ok(editor.get().notice);
});

test("a script that can not be read is not written to, and what was typed is kept", () => {
  const { editor, id, out, text } = open(["log 1", "log 2"]);
  const one = id("log 1");
  editor.receive(lines("if $a", "log 1", "log 2"));
  for (const run of [
    () => editor.remove([one]), () => editor.setValue(one, "arg:0", "5"), () => editor.openAdd({ list: "main", at: 0 }), () => editor.wrap("group", [one]), () => editor.duplicate([one]),
    () => editor.move([one], { list: "main", at: 2 }), () => editor.setNote(one, "x"), () => editor.addPart("def", "f"), () => editor.startTyping({ step: one, key: "arg:0" }),
  ]) assert.equal(run(), false, String(run));
  assert.deepEqual([text(), out], [lines("if $a", "log 1", "log 2"), []]);

  const other = open(["log 1", "log 2"]);
  other.editor.startTyping({ step: other.id("log 1"), key: "arg:0" });
  other.editor.type("5");
  other.editor.receive(lines("if $a", "log 1", "log 2"));
  other.editor.choose(null);
  assert.equal(other.text(), lines("if $a", "log 1", "log 2"));
  other.editor.receive(lines("if $a", "log 1", "endif", "log 2"));
  assert.deepEqual(other.editor.get().unsaved.map((one) => one.text), ["5"]);
});

test("folds hold on to their blocks when somebody else adds one above", () => {
  const { editor, id } = open(["if $a", "  log 1", "endif"]);
  const block = id("if $a");
  editor.fold(block);
  editor.receive(lines("if $new", "  log 0", "endif", "if $a", "  log 1", "endif"));
  assert.deepEqual([...editor.get().folds], [block]);
  assert.equal(id("if $a"), block);
});

/* -------------------------------------------------------- names and edits */

test("another name goes to every step that uses it; only here says who still reads the old one", () => {
  const start = ["set $total as 5", "log $total", "math.add $total 1 into $x"];
  const { editor, id, text } = open(start);
  editor.startTyping({ step: id("set"), key: "name" });
  editor.type("sum");
  assert.deepEqual(editor.rows().slice(0, 2).map((row) => [row.kind, row.label]), [["rename", "Rename in all 3 steps"], ["here", "Use another name, only here"]]);
  editor.leave();
  assert.equal(text(), lines("set $sum as 5", "log $sum", "math.add $sum 1 into $x"));
  editor.undo();
  editor.startTyping({ step: id("set"), key: "name" });
  editor.type("sum");
  editor.take(1);
  assert.equal(text(), lines("set $sum as 5", "log $total", "math.add $total 1 into $x"));
  assert.match(editor.get().notice!.text, /2 steps still read \$total/);
  assert.equal(editor.renameLeft(), true);
  assert.equal(text(), lines("set $sum as 5", "log $sum", "math.add $sum 1 into $x"));
  editor.undo();
  assert.equal(text(), lines(...start), "that was one thing");
  editor.startTyping({ step: id("set"), key: "name" });
  editor.type("x");
  editor.leave();
  assert.match(editor.get().unsaved[0].why, /used already/);
});

test("what the model refuses changes nothing, and the footer says why", () => {
  const { editor, id, text, out } = open(["set $a as 1"]);
  assert.equal(editor.removeValue(id("set"), "value"), false);
  assert.match(editor.get().notice!.text, /can not do without/);
  assert.deepEqual([text(), out, editor.get().undo], ["set $a as 1\n", [], null]);
});

test("a note, a title, a way, a function: all through the same door", () => {
  const { editor, id, text } = open(["if $a > 1", "  log 1", "endif"]);
  editor.setNote(id("if"), "Why");
  editor.setTitle(id("if"), "Check");
  editor.addWay(id("if"), "elseif");
  assert.equal(editor.get().typing?.at.key, "elseif");
  editor.type("$a > 0");
  editor.take();
  assert.equal(text(), lines("# Why", '@title "Check"', "if $a > 1", "  log 1", "elseif $a > 0 then", "", "endif"));
  editor.addPart("def", "helper", ["$x"]);
  assert.equal(editor.get().part, id("def helper"));
  editor.startTyping({ step: id("def helper"), key: "param:0" });
  editor.type("y");
  editor.leave();
  assert.match(text(), /def helper \$y\n/);
  check(editor);
});

test("the sample of the design goes through a day of work and back", () => {
  const { editor, id, text } = open(SAMPLE);
  editor.setValue(id("log \"A busy day\""), "arg:0", '"Busy"');
  editor.choose(id("math.add $nextNumber"));
  editor.nudge(-1);
  editor.nudge(-1);
  editor.wrap("group", [id("log \"Done\"")]);
  editor.remove([id("together")]);
  assert.deepEqual(editor.get().script.problems, []);
  while (editor.get().undo) editor.undo();
  assert.equal(text(), SAMPLE);
});

/* ------------------------------------------- a script that cannot be read */

test("the missing end of a block is added with one press, and what waited for its step is there again", () => {
  const { editor, id, text, out } = open(["if $a > 1", "  log 1", "endif", "log 2"]);
  const step = id("log 1");
  editor.choose(step);
  editor.receive(lines("if $a > 1", "  log 1", "log 2"), "elsewhere");
  assert.notEqual(editor.versionBefore(), null);
  assert.equal(editor.closeBlock(), true);
  assert.equal(text(), lines("if $a > 1", "  log 1", "endif", "log 2"));
  assert.deepEqual([editor.get().chosen, out.length, editor.versionBefore(), editor.closeBlock()], [[step], 1, null, false]);
  editor.undo();
  assert.equal(text(), lines("if $a > 1", "  log 1", "log 2"), "and it can be taken back");
});

test("back to the last script that could be read, but only when there was one", () => {
  const { editor, text } = open(["if $a > 1", "  log 1", "endif"]);
  editor.receive('if $a > 1\n  log "one\nendif\n', "elsewhere");
  assert.equal(editor.closeBlock(), false, "something else is wrong");
  assert.equal(editor.goBack(), true);
  assert.equal(text(), lines("if $a > 1", "  log 1", "endif"));
  assert.equal(editor.goBack(), false);
  assert.equal(open(["if $a > 1", "  log 1"]).editor.versionBefore(), null);
});

test("back to the version from before the line that is typed now, and it says when somebody else's change goes, too", () => {
  const { editor, text } = open(["log 1", "log 2"]);
  const typed = "if $a == 0";
  for (let at = 1; at <= typed.length; at++) editor.receive(lines("log 1", typed.slice(0, at), "log 2"), "code");
  assert.deepEqual([editor.versionBefore()?.text, editor.versionBefore()?.others], [lines("log 1", "log 2"), false]);
  editor.goBack();
  assert.equal(text(), lines("log 1", "log 2"));
  editor.undo();
  assert.equal(text(), lines("log 1", typed, "log 2"), "the half line comes back");
  editor.receive(lines("log 1", typed, "log 3"), "elsewhere");
  assert.equal(editor.versionBefore()?.others, true);
  // What somebody else broke goes back to what it was before that.
  const other = open(["log 1"]).editor;
  other.receive(lines("log 2"), "elsewhere");
  other.receive(lines("if $a", "  log 2"), "elsewhere");
  assert.deepEqual([other.versionBefore()?.text, other.versionBefore()?.others], [lines("log 2"), true]);
  // It could not be read from the start. Somebody else repaired it, and broke it again.
  const late = open(["if $a", "  log 1"]).editor;
  late.receive(lines("log 2"), "elsewhere");
  late.receive(lines("if $a", "  log 2"), "elsewhere");
  assert.deepEqual([late.versionBefore()?.text, late.versionBefore()?.others], [lines("log 2"), true]);
});

test("the steps that are taken out of a block are chosen, so that one goes on with them", () => {
  const { editor, id, chosen } = open(["log 1", "if $a > 1", "  log 2", "  log 3", "endif", "log 4"]);
  editor.choose(id("if $a"));
  assert.ok(editor.unwrap(id("if $a")));
  assert.deepEqual(chosen(), ["log 2", "log 3"]);
  const empty = open(["do", "enddo", "log 4"]);
  assert.ok(empty.editor.unwrap(empty.id("do")));
  assert.deepEqual(empty.chosen(), ["log 4"]);
});

/* ------------------------------------------- one value inside of another */

test("one entry of a list in a step that is not finished is changed, and the others stay", () => {
  const { editor } = open(["log 1"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("array.push");
  const [{ id }] = editor.get().unfinished;
  editor.setValue(id, "arg:0", '["a", "b"]');
  editor.startTyping({ step: id, key: "arg:0", path: [0] }, "panel");
  editor.type("c");
  editor.leave();
  assert.deepEqual(editor.get().unfinished[0].values, { "arg:0": '["c", "b"]' });
});

test("only what the language takes is offered and written", () => {
  const { editor, id, text } = open(['crypto.hash "abc" "sha1" into $h', 'ask "Which?" into $r', "set $on as true"]);
  editor.startTyping({ step: id("crypto"), key: "arg:1" }, "panel");
  editor.type("md");
  assert.deepEqual(editor.rows().map((row) => row.text), ['"md5"']);
  editor.type("nothing like it");
  assert.equal(editor.take(), false);
  editor.cancel();
  // A prompt is text, whatever is typed.
  editor.startTyping({ step: id("ask"), key: "question" }, "panel");
  editor.type("$h");
  editor.take(undefined, "stay");
  assert.match(text(), /ask "\$h" into/);
  editor.startTyping({ step: id("set"), key: "value" }, "panel");
  assert.deepEqual(editor.rows().slice(0, 2).map((row) => row.label), ["Yes", "No"]);
});

test("a name that was refused does not come back when the others get the new one", () => {
  const { editor, id, text } = open(["set $total as 1", "set $count as 2", "math.add $total 1 into $total", "log $total"]);
  const at = { step: id("math.add"), key: "result" };
  editor.startTyping(at, "panel");
  editor.type("count");
  assert.equal(editor.take(), false);
  editor.type("sum");
  editor.take(1);
  assert.equal(editor.renameLeft(), true);
  assert.equal(text(), lines("set $total as 1", "set $count as 2", "math.add $total 1 into $sum", "log $sum"), "what the first step made keeps its name");
  assert.deepEqual(editor.get().unsaved, []);
});

/* ------------------------------------------------------------- while it runs */

test("while it runs nothing can be changed, and one can still look around", () => {
  const { editor, id, text, chosen } = open(ABC);
  const [a, b] = [id('log "a"'), id('log "b"')];
  editor.choose(a);
  editor.duplicate();
  const was = text();
  editor.setRunning(true);
  editor.choose(b);
  assert.deepEqual(chosen(), ['log "b"']);
  editor.remove();
  editor.cut();
  editor.nudge(1);
  editor.wrap("group");
  assert.equal(editor.undo(), false);
  assert.equal(editor.redo(), false);
  assert.equal(editor.openAdd({ list: "main", at: 0 }), false);
  assert.equal(editor.startTyping({ step: b, key: "arg:0" }), false);
  assert.equal(text(), was);
  assert.match(editor.get().notice!.text, /is running/);
  editor.setRunning(false);
  assert.equal(editor.undo(), true);
  assert.equal(text(), lines(...ABC));
});

test("what is being typed when it begins to run is kept as not saved", () => {
  const { editor, id, text } = open(['log "a"', 'log "b"']);
  const b = id('log "b"');
  const key = "arg:0";
  assert.equal(editor.startTyping({ step: b, key }), true);
  editor.type("hello world");
  editor.setRunning(true);
  editor.leave();
  assert.equal(text(), lines('log "a"', 'log "b"'));
  assert.deepEqual(editor.get().unsaved.map((one) => one.text), ["hello world"]);
  assert.match(editor.get().unsaved[0].why, /is running/);
  editor.setRunning(false);
  assert.match(editor.get().unsaved[0].why, /was running/);
  assert.equal(editor.startTyping({ step: b, key }), true);
  assert.equal(editor.get().typing!.text, "hello world");
  editor.take();
  assert.equal(text(), lines('log "a"', 'log "hello world"'));
});
