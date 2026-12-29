/** The card for a new step, and steps that wait for a script that can be read. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { findStep } from "../model/read.ts";
import { whyApart } from "./statement.ts";
import { open } from "./testing.ts";

const PLACE = { list: "main", at: 1 };

test("what was typed in the card for a new step is there again after a press elsewhere", () => {
  const page = open(["log 1", "log 2"]);
  page.editor.openAdd(PLACE);
  page.editor.typeAdd('log "a long line');
  page.editor.choose(page.id("log 1"));
  assert.equal(page.editor.get().adding, null);
  assert.match(page.editor.get().notice!.text, /log "a long line/);
  // A line above it changes the number of the place.
  page.editor.receive(lines("log 0", "log 1", "log 2"));
  page.editor.openAdd({ list: "main", at: 0 });
  assert.equal(page.editor.get().adding?.text, "", "another place has an empty card");
  page.editor.cancel();
  page.editor.openAdd({ list: "main", at: 2 });
  assert.equal(page.editor.get().adding?.text, 'log "a long line');
  // "Esc" throws it away.
  page.editor.cancel();
  page.editor.openAdd({ list: "main", at: 2 });
  assert.equal(page.editor.get().adding?.text, "");
});

test("the card outlives a reload and a script that is broken for a moment", () => {
  const page = open(["log 1", "log 2"]);
  page.editor.openAdd(PLACE);
  page.editor.typeAdd("send a mail");
  const again = open(["log 1", "log 2"], { kept: JSON.parse(JSON.stringify(page.editor.kept())) as unknown });
  again.editor.openAdd(PLACE);
  assert.equal(again.editor.get().adding?.text, "send a mail");

  page.editor.receive(lines("log 0", "if $a", "log 1", "log 2"));
  assert.equal(page.editor.get().adding?.text, "send a mail");
  page.editor.receive(lines("log 0", "log 1", "log 2"));
  assert.deepEqual([page.editor.get().adding?.text, page.editor.get().adding?.place], ["send a mail", { list: "main", at: 2 }]);
});

test("the last value of a step while the script can not be read: nothing is promised that does not happen", () => {
  const page = open(["log 1", "log 2"]);
  page.editor.openAdd(PLACE);
  page.editor.pick("math.add");
  const { id } = page.editor.get().unfinished[0];
  page.editor.setValue(id, "arg:1", "5");
  page.editor.startTyping({ step: id, key: "arg:0" });
  page.editor.type("7");
  page.editor.receive(lines("if $a", "log 1", "log 2"));
  assert.equal(page.editor.take(), false);
  const { why } = page.editor.get().unsaved[0];
  assert.match(why, /press Enter here again/);
  page.editor.receive(lines("log 1", "log 2"));
  assert.equal(page.text(), lines("log 1", "log 2"));
  assert.match(page.editor.get().unsaved[0].why, /Press Enter to write it/, "that it can not be read is no longer true");
  if (!page.editor.get().typing) page.editor.startTyping({ step: id, key: "arg:0" });
  assert.equal(page.editor.take(), true);
  assert.equal(page.text(), lines("log 1", "math.add 7 5 into $sum", "log 2"));
});

test("a value that can not be written waits at its own field, and the step goes on without it", () => {
  const page = open(["log 1"]);
  page.editor.openAdd(PLACE);
  page.editor.pick("http.post");
  const { id } = page.editor.get().unfinished[0];
  const fill = (key: string, text: string) => {
    page.editor.startTyping({ step: id, key }, "panel");
    page.editor.type(text);
    page.editor.leave();
  };
  fill("arg:2", "{a: 1}");
  assert.equal(page.text(), lines("log 1"));
  fill("arg:0", "https://x.y");
  assert.equal(page.text(), lines("log 1", 'http.post "https://x.y"'));
  const { unsaved, unfinished } = page.editor.get();
  assert.deepEqual([unfinished.length, unsaved.map((one) => [one.at.key, one.text])], [0, [["arg:2", "{a: 1}"]]]);
  assert.match(unsaved[0].why, /still empty/);
  assert.equal(unsaved[0].at.step, page.id("http.post"));
});

test("a heading before the first step is what the workflow is for, and the first card is chosen", () => {
  const page = open(["log 1"]);
  page.editor.openAdd({ list: "main", at: 0 });
  page.editor.pick("heading");
  page.editor.type("My heading");
  page.editor.take();
  assert.equal(page.text(), lines("# My heading", "", "log 1"));
  assert.deepEqual(page.editor.get().chosen, [page.editor.get().script.parts[0].id]);
  assert.match(page.editor.get().notice!.text, /no heading/);
});

/* -------------------------------------------- steps into a function */

test("steps go into a new function: until it has a name they stay as they were, and one goes on where one was", () => {
  const page = open(["set $total as 5", "math.multiply $total 2 into $tax", "log $tax"]);
  const { editor } = page;
  const before = page.text();
  assert.equal(editor.wrap("def", [page.id("math.multiply")]), true);
  assert.deepEqual([page.text(), page.chosen()], [before, ["? def"]]);
  assert.deepEqual([editor.get().typing?.at.key, editor.get().notice?.text], ["name", "Put step 2 into a new function"]);
  editor.type("taxOf");
  editor.take();
  assert.equal(page.text(), lines("def taxOf $total", "  math.multiply $total 2 into $tax", "  return $tax", "enddef", "", "set $total as 5", "taxOf $total into $tax", "log $tax"));
  assert.deepEqual([page.chosen(), editor.get().part, editor.get().adding, editor.get().unfinished], [["taxOf $total into $tax"], "main", null, []]);
  assert.match(editor.get().notice!.text, /^Put step 2 into the function "taxOf"/);
  editor.undo();
  assert.equal(page.text(), before);
});

test("what can not be a function is said at once, and nothing is begun", () => {
  const page = open(["set $a as 1", "set $b as 2", "log $a $b"]);
  assert.equal(page.editor.wrap("def", [page.id("set $a"), page.id("set $b")]), false);
  assert.match(page.editor.get().notice!.text, /only one value/);
  assert.deepEqual([page.editor.get().unfinished, page.editor.get().typing], [[], null]);
});

test("a name that a function has already is refused at its field, and the name stays there", () => {
  const page = open(["def greet", "  log 1", "enddef", "", "log 2"]);
  const { editor } = page;
  const before = page.text();
  editor.openAdd({ list: "main", at: 2 });
  editor.pick("def");
  editor.type("greet");
  assert.equal(editor.take(), false);
  assert.deepEqual([page.text(), editor.get().typing?.text], [before, "greet"]);
  assert.match(editor.get().unsaved[0].why, /There is a function "greet" already/);
  editor.type("greetAll");
  assert.equal(editor.take(), true);
  assert.equal(editor.get().unfinished.length, 0);
});

test("a new function and a new event open at once and ask for their first step", () => {
  for (const [entry, name, kind] of [["def", "greet", "def"], ["on", "orders.invoiced", "on"]] as const) {
    const page = open(["log 1"]);
    const { editor } = page;
    editor.openAdd(PLACE);
    editor.pick(entry);
    editor.type(name);
    assert.equal(editor.take(), true, name);
    const { script, part, chosen, adding, typing } = editor.get();
    const made = script.parts.find((one) => one.kind === kind)!;
    assert.deepEqual([part, chosen, adding?.place, adding?.text, typing], [made.id, [made.id], { list: made.list.id, at: 0 }, "", null], name);
    // "Esc" closes the card, and what was chosen with it stays so.
    editor.cancel();
    assert.deepEqual([editor.get().adding, editor.get().chosen], [null, [made.id]]);
  }
});

/* ------------------------------------------------- from gap to gap */

test("Tab behind the last value of a new step opens the card for the next one below it", () => {
  const page = open(["log 1", "log 2"]);
  const { editor } = page;
  editor.openAdd(PLACE);
  editor.pick("math.add");
  editor.type("7");
  editor.take(undefined, "next");
  assert.equal(editor.get().typing?.at.key, "arg:0", "the sentence says what is added first");
  editor.type("5");
  editor.take(undefined, "next");
  while (editor.get().typing) editor.take(undefined, "next");
  assert.equal(page.text(), lines("log 1", "math.add 5 7 into $sum", "log 2"));
  assert.deepEqual(editor.get().adding?.place, { list: "main", at: 2 });
});

test("Tab behind the condition of a new block opens the card inside of it, and nowhere for steps that were put into one", () => {
  const page = open(["log 1", "log 2"]);
  const { editor } = page;
  editor.openAdd(PLACE);
  editor.pick("if");
  editor.type("true");
  editor.take(undefined, "next");
  while (editor.get().typing) editor.take(undefined, "next");
  const block = editor.get().script.parts[0].list.items[1];
  assert.deepEqual(editor.get().adding?.place, { list: block.type === "step" ? block.ways[0].list.id : "", at: 0 });
  editor.cancel();
  editor.wrap("if", [page.id("log 2")]);
  editor.type("false");
  editor.take(undefined, "next");
  while (editor.get().typing) editor.take(undefined, "next");
  assert.equal(editor.get().adding, null);
});

test("Tab in a step that was there already ends at its last value", () => {
  const page = open(["math.add 1 2", "log 2"]);
  const { editor } = page;
  editor.startTyping({ step: page.id("math.add"), key: "arg:1" });
  while (editor.get().typing) editor.take(undefined, "next");
  assert.equal(editor.get().adding, null);
});

test("steps that do not follow each other can not be put into anything, and it says why before one tries", () => {
  const page = open(["log 1", "if $a", "  log 2", "  log 3", "endif", "log 4"]);
  const { editor } = page;
  const why = (...texts: string[]) => whyApart(editor.get().script, texts.map((text) => page.id(text)));
  assert.equal(why("log 2", "log 3"), "");
  assert.equal(why("log 3", "log 2"), "", "in whatever order they were chosen");
  assert.equal(why("log 1", "if $a", "log 2"), "", "a step inside of a chosen block goes with it");
  assert.equal(why("log 1", "log 4"), "Choose steps that follow each other.");
  assert.equal(why("log 1", "log 2"), "Choose steps that follow each other.");
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("math.add");
  const draft = editor.get().unfinished[0].id;
  assert.match(whyApart(editor.get().script, [page.id("log 1"), draft]), /^Finish the step first/);
});

test("taking back a new step brings back what was chosen before its card was opened, finished or not", () => {
  const page = open(["log 1", "log 2", "log 3"]);
  const { editor } = page;
  for (const [entry, value] of [["log", '"x"'], ["math.add", ""]] as const) {
    editor.choose(page.id("log 1"));
    editor.openAdd(PLACE);
    editor.pick(entry);
    if (value) {
      editor.type(value);
      editor.take(undefined, "stay");
    } else editor.cancel();
    while (editor.get().undo !== null) editor.undo();
    assert.deepEqual([page.text(), page.chosen(), editor.get().unfinished], [lines("log 1", "log 2", "log 3"), ["log 1"], []], entry);
  }
});

test("a new loop: Enter takes the list that is marked, and a reopened one asks for the list again", () => {
  const page = open(["$orders = [1, 2]", "log 1"]);
  const { editor } = page;
  editor.openAdd(PLACE);
  editor.pick("for");
  editor.cancel();
  const [draft] = editor.get().unfinished;
  editor.startGap(draft.id);
  assert.equal(editor.get().typing?.at.key, "list");
  const marked = editor.rows()[editor.get().typing!.row];
  assert.ok(marked && "text" in marked && marked.text === "$orders", JSON.stringify(marked));
  editor.take();
  assert.match(page.text(), /^for \$order in \$orders$/m);
});

test("a step that only gives something back keeps it under a name, and one that changes a list under the name of the list", () => {
  const page = open(["$text = 1", "$list = [1]", "log 1"]);
  const { editor } = page;
  const place = { list: "main", at: 2 };
  editor.openAdd(place);
  editor.pick("file.read");
  assert.equal(editor.get().unfinished[0].result, "$text2", "the name is taken already");
  editor.remove([editor.get().unfinished[0].id]);
  editor.openAdd(place);
  editor.pick("array.push");
  const [draft] = editor.get().unfinished;
  editor.setValue(draft.id, "arg:1", "2");
  editor.setValue(draft.id, "arg:0", "$list");
  assert.match(page.text(), /^array\.push \$list 2 into \$list$/m);
});

test("a condition of two empty places is filled in one place at a time, or typed as a whole", () => {
  const page = open(["$a = 1", "log 1", "log 2"]);
  const { editor } = page;
  editor.wrap("if", [page.id("log 1")]);
  assert.deepEqual(editor.get().typing?.at.path, [0]);
  editor.type("$a");
  editor.take();
  assert.deepEqual(editor.get().typing?.at.path, [1]);
  assert.equal(page.text(), lines("$a = 1", "log 1", "log 2"), "nothing is written before both are there");
  editor.type("3");
  editor.take();
  assert.match(page.text(), /^if \$a == 3( then)?\n {2}log 1\nendif/m);
  editor.wrap("while", [page.id("log 2")]);
  editor.type("$a < 9 and $a != 4");
  editor.take();
  assert.match(page.text(), /^while \$a < 9 and \$a != 4( do)?\n {2}log 2\nendwhile/m);
});

test("an unfinished If has one way, and asks for its condition before it gets another one", () => {
  const page = open(["log 1"]);
  const { editor } = page;
  editor.wrap("if", [page.id("log 1")]);
  editor.leave();
  assert.equal(editor.addWay(editor.get().unfinished[0].id, "else"), false);
  assert.equal(editor.get().typing?.at.key, "0:cond");
  assert.match(editor.get().notice!.text, /First say when/);
});

test("what is said about steps that can not be a function does not speak of a name nobody gave", () => {
  const page = open(["for $x in [1, 2]", "  log $x", "  if $x == 2", "    break", "  endif", "endfor"]);
  page.editor.wrap("def", [page.id("if")]);
  assert.match(page.editor.get().notice!.text, /^The function can not/);
  assert.doesNotMatch(page.editor.get().notice!.text, /theseSteps/);
});

test("the steps that are not finished keep the order one saw, whichever of them is finished first", () => {
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const [text, at] of [[["log 8", "log 9"], 0], [["log 8", "log 9"], 1], [["log 8", "log 9"], 2], [[], 0]] as [string[], number][]) {
    for (const order of orders) {
      const { editor } = open(text);
      const list = editor.get().script.parts[0].list.id;
      const ids = [0, 1, 2].map(() => {
        editor.openAdd({ list, at });
        editor.pick("log");
        editor.leave();
        return editor.get().unfinished.at(-1)!.id;
      });
      for (const which of order) {
        editor.startTyping({ step: ids[which], key: "arg:0" });
        editor.take(String(which + 1));
        editor.cancel();
      }
      assert.equal(editor.get().script.text, lines(...text.slice(0, at), "log 1", "log 2", "log 3", ...text.slice(at)), `at ${at}, in the order ${order}`);
    }
  }
});

test("a step that comes complete at a place among unfinished ones stands where its card stood", () => {
  for (const before of [0, 1, 2]) {
    const { editor } = open(["log 9"]);
    const list = editor.get().script.parts[0].list.id;
    for (let count = 0; count < 2; count++) {
      editor.openAdd({ list, at: 0 });
      editor.pick("log");
      editor.leave();
    }
    const ids = editor.get().unfinished.map((one) => one.id);
    editor.openAdd({ list, at: 0, ...(ids[before] ? { before: ids[before] } : {}) });
    editor.pick("group");
    for (const [index, id] of ids.entries()) {
      editor.startTyping({ step: id, key: "arg:0" });
      editor.take(String(index + 1));
      editor.cancel();
    }
    const expected = ["log 1", "log 2"];
    expected.splice(before, 0, "do\n\nenddo");
    assert.equal(editor.get().script.text, lines(...expected, "log 9"), `above number ${before}`);
  }
});

test("one goes on in a block that was just added, and behind it when there is a step in it", () => {
  const { editor, id, text } = open("log 1\nlog 2\n");
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("group", "more");
  const { ways } = findStep(editor.get().script, id("do"))!;
  assert.deepEqual(editor.get().adding?.place, { list: ways[0].list.id, at: 0 });
  editor.typeAdd("log 3");
  editor.pick(undefined, "more");
  assert.match(text(), /^log 1\ndo\n\s*log 3\nenddo\nlog 2\n$/);
  assert.equal(editor.get().adding?.place.at, 1, "still in the block, below its first step");
});
