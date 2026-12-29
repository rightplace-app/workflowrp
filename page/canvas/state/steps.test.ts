/** Whole steps: what is copied, cut, moved and deleted is what one sees, also when the clipboard answers late. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { setValue } from "../model/edit.ts";
import type { Step } from "../model/types.ts";
import { countChosen, orderOf } from "./places.ts";
import { check, open, said } from "./testing.ts";
import type { Opened } from "./testing.ts";

/** Puts an unfinished step at a place, and leaves it. */
function draftAt({ editor }: Opened, at: number, list = "main", entry = "math.add"): string {
  editor.openAdd({ list, at });
  editor.pick(entry);
  editor.choose(null);
  return editor.get().unfinished.at(-1)!.id;
}

/** A clipboard that answers only when it is told to. */
function slow(text = ""): { clipboard: { read(): Promise<string>; write(text: string): Promise<void> }; answer(): void } {
  let go = (): void => {};
  const gate = new Promise<void>((resolve) => (go = resolve));
  return { clipboard: { read: () => gate.then(() => text), write: () => gate }, answer: () => go() };
}

/* ------------------------------------------------------- unfinished steps */

test("cut takes only what the clipboard has, and says what was left out", async () => {
  const page = open(['log "a"', 'log "b"']);
  const draft = draftAt(page, 1);
  assert.equal(await page.editor.cut([page.id('log "a"'), draft]), true);
  assert.equal(page.clip.text, 'log "a"\n');
  assert.deepEqual(page.editor.get().unfinished.map((one) => one.id), [draft]);
  assert.match(page.editor.get().notice!.text, /1 step that is not finished was left out/);
  assert.equal(await page.editor.copy([page.id('log "b"'), draft]), true);
  assert.match(page.editor.get().notice!.text, /^1 step copied.*left out/);
  assert.equal(page.editor.duplicate([page.id('log "b"'), draft]), true);
  assert.match(page.editor.get().notice!.text, /left out/);
});

test("an unfinished step in a block that is cut stays where the block was", async () => {
  const page = open(["if $a", "  log 1", "endif", "log 2"]);
  const block = page.editor.get().script.parts[0].list.items[0];
  assert.ok(block.type === "step");
  const draft = draftAt(page, 1, block.ways[0].list.id);
  assert.equal(await page.editor.cut([block.id]), true);
  assert.equal(page.text(), lines("log 2"));
  assert.deepEqual(page.editor.get().unfinished.map((one) => [one.id, one.place]), [[draft, { list: "main", at: 0 }]]);
  assert.match(page.editor.get().notice!.text, /left out/);
  check(page.editor);
});

test("an unfinished step behind a block that is moved stands behind it, not in it", () => {
  const page = open(["if $a", "  log 1", "endif", "log 2", "log 3"]);
  const draft = draftAt(page, 1);
  const [block, inner] = [page.id("if"), page.id("log 1")];
  assert.equal(page.editor.move([block, inner, draft], { list: "main", at: 3 }), true);
  assert.equal(page.text(), lines("log 2", "log 3", "if $a", "  log 1", "endif"));
  assert.deepEqual(page.editor.get().unfinished[0].place, { list: "main", at: 3 });
});

test("an unfinished step between two steps that are moved stays between them", () => {
  const page = open(["log 1", "log 2", "log 3"]);
  const draft = draftAt(page, 1);
  page.editor.move([page.id("log 1"), draft, page.id("log 2")], { list: "main", at: 3 });
  assert.equal(page.text(), lines("log 3", "log 1", "log 2"));
  assert.deepEqual(page.editor.get().unfinished[0].place, { list: "main", at: 2 });
});

/* ---------------------------------------------- the clipboard answers late */

test("what is pasted goes where one was when one pressed the key", async () => {
  const wait = slow("log 9\n");
  const front = open(["log 1", "log 2"], { clipboard: wait.clipboard });
  const done = front.editor.paste({ list: "main", at: 1 });
  front.editor.receive(lines("log 0", "log 1", "log 2"));
  wait.answer();
  assert.equal(await done, true);
  assert.equal(front.text(), lines("log 0", "log 1", "log 9", "log 2"));

  const later = slow("log 9\n");
  const removed = open(["log 1", "log 2", "log 3"], { clipboard: later.clipboard });
  const second = removed.editor.paste({ list: "main", at: 2 });
  removed.editor.remove([removed.id("log 1")]);
  later.answer();
  await second;
  assert.equal(removed.text(), lines("log 2", "log 9", "log 3"));

  const last = slow("log 9\n");
  const other = open(["log 1", "log 2", "def f", "  log 3", "enddef"], { clipboard: last.clipboard });
  other.editor.choose(other.id("log 1"));
  const third = other.editor.paste();
  other.editor.openPart(other.id("def f"));
  last.answer();
  await third;
  assert.equal(other.text(), lines("log 1", "log 9", "log 2", "def f", "  log 3", "enddef"));
  assert.equal(other.editor.get().part, other.id("def f"), "one stays on the page one went to");
});

test("a field that was opened while the clipboard was asked stays open with its text", async () => {
  const wait = slow("log 9\n");
  const page = open(['log "a"', 'log "b"'], { clipboard: wait.clipboard });
  const done = page.editor.paste();
  page.editor.startTyping({ step: page.id('log "b"'), key: "arg:0" });
  page.editor.type("Hel");
  wait.answer();
  await done;
  assert.deepEqual([page.editor.get().typing?.text, page.editor.get().typing?.outside], ["Hel", null]);
  assert.equal(page.text(), lines('log "a"', 'log "b"', "log 9"));

  const later = slow();
  const cut = open(['log "a"', 'log "b"'], { clipboard: later.clipboard });
  const second = cut.editor.cut([cut.id('log "a"')]);
  cut.editor.startTyping({ step: cut.id('log "b"'), key: "arg:0" });
  cut.editor.type("half");
  later.answer();
  assert.equal(await second, true);
  assert.equal(cut.text(), lines('log "b"'));
  assert.equal(cut.editor.get().typing?.text, "half");

  // Somebody begins to type into the very step that is being cut: that is not thrown away.
  const third = slow();
  const same = open(['log "a"', 'log "b"'], { clipboard: third.clipboard });
  const last = same.editor.cut([same.id('log "a"')]);
  same.editor.startTyping({ step: same.id('log "a"'), key: "arg:0" });
  same.editor.type("half");
  third.answer();
  assert.equal(await last, false);
  assert.equal(same.text(), lines('log "a"', 'log "b"'));
  assert.equal(same.editor.get().typing?.text, "half");
});

/* -------------------------------------------------------- what is refused */

test("an edit that was made from an older script does not write over what came since", () => {
  const page = open(["log 1", "log 2"]);
  const edit = setValue(page.editor.get().script, page.id("log 1"), "arg:0", "5");
  page.editor.receive(lines("log 1", "log 22"));
  assert.equal(page.editor.apply(edit), false);
  assert.equal(page.text(), lines("log 1", "log 22"));
  assert.match(page.editor.get().notice!.text, /has changed since/);
  assert.equal(page.editor.apply((script) => setValue(script, page.id("log 1"), "arg:0", "5")), true);
  assert.equal(page.text(), lines("log 5", "log 22"));
});

test("while a block is not closed every action says so, and none of them fails", async () => {
  const said = /^This has to be repaired in the code first/;
  const tried = async (text: string[], run: (page: Opened) => unknown, name: string) => {
    const page = open(text);
    const result = await run(page);
    assert.equal(result, false, name);
    assert.match(page.editor.get().notice?.text ?? "", said, name);
    assert.deepEqual([page.text(), page.out], [lines(...text), []], name);
  };
  const lanes = ["together", '  log "a"', '  log "b"', 'log "z"'];
  await tried(lanes, (page) => page.editor.remove([page.id('log "a"')]), "remove");
  await tried(lanes, (page) => page.editor.cut([page.id('log "a"')]), "cut");
  await tried(lanes, (page) => page.editor.move([page.id('log "a"')], { list: "main", at: 0 }), "move");
  await tried(lanes, (page) => page.editor.addWay(page.id("together"), "lane"), "a lane more");
  const open2 = ["together", "  do", '    log "a"', "  enddo", "  do", '    log "b"', "  enddo"];
  await tried(open2, (page) => page.editor.removeWay(page.id("together"), 0), "a lane less");
  const half = ["if $x", '  log "b"'];
  for (const kind of ["else", "elseif"] as const) await tried(half, (page) => page.editor.addWay(page.id("if"), kind, "$y"), kind);
  await tried(half, (page) => page.editor.unwrap(page.id("if")), "unwrap");
  await tried(half, (page) => page.editor.duplicate([page.id("log")]), "duplicate");
  await tried(half, (page) => page.editor.rename("$x", "$y"), "rename");
  await tried(half, (page) => page.editor.addPart("def", "f"), "a function");
  await tried(half, (page) => page.editor.paste({ list: "main", at: 0 }, "log 1\n"), "paste");
});

test("only steps of the part that is shown are chosen together", () => {
  const page = open(['log "a"', "def f", '  log "b"', "enddef"]);
  page.editor.choose([page.id('log "a"'), page.id('log "b"')]);
  assert.deepEqual(page.chosen(), ['log "b"']);
  assert.equal(page.editor.get().part, page.id("def f"));
});

/* ----------------------------------------------- what the footer says then */

test("what was done to a step is told with its number, for a step called \"Read the file\" can not be \"Read the file deleted\"", () => {
  const page = open(['file.read "a" into $a', "log 1", "log 2", "def f", "  log 3", "  log 4", "enddef"]);
  const said = () => page.editor.get().notice!.text;
  const told = (does: () => unknown): string => {
    does();
    const text = said();
    assert.equal(page.editor.get().undo, text);
    page.editor.undo();
    assert.equal(said(), `Undone: ${text}`);
    return text;
  };
  assert.equal(told(() => page.editor.remove([page.id("file.read")])), "Deleted step 1");
  assert.equal(told(() => page.editor.remove([page.id("log 1"), page.id("log 2")])), "Deleted 2 steps");
  assert.equal(told(() => page.editor.remove([page.id("log 4")])), "Deleted step 2", "as the number is counted in its function");
  assert.equal(told(() => page.editor.duplicate([page.id("log 2")])), "Duplicated step 3");
  assert.equal(told(() => page.editor.move([page.id("log 2")], { list: "main", at: 0 })), "Moved step 3", "the number it had, for that one was seen");

  const draft = draftAt(page, 1);
  assert.equal(said(), "Added “Add numbers”");
  page.editor.remove([draft]);
  assert.equal(said(), "Deleted “Add numbers”");
});

test("what is pasted in the place of steps stands where they stood, and one undo brings them back", async () => {
  const page = open(["log 1", "# why", "log 2", "log 3", "log 4"]);
  const { editor } = page;
  const before = page.text();
  page.clip.text = "math.add 1 2 into $sum\nlog $sum\n";
  editor.choose([page.id("log 2"), page.id("log 3")]);
  assert.equal(await editor.pasteOver(), true);
  assert.equal(page.text(), lines("log 1", "math.add 1 2 into $sum", "log $sum", "log 4"));
  assert.deepEqual(page.chosen(), ["math.add 1 2 into $sum", "log $sum"]);
  assert.match(editor.get().notice!.text, /^Replaced 2 steps/);
  editor.undo();
  assert.equal(page.text(), before);
});

test("the only step of a block is replaced inside of it, and an unfinished step by what is pasted", async () => {
  const page = open(["if true", "  log 1", "endif"]);
  const { editor } = page;
  editor.choose(page.id("log 1"));
  assert.equal(await editor.pasteOver(undefined, "log 5"), true);
  assert.equal(page.text(), lines("if true", "  log 5", "endif"));
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("math.add");
  editor.cancel();
  assert.equal(await editor.pasteOver(undefined, "log 6"), true);
  assert.deepEqual([page.text(), editor.get().unfinished], [lines("if true", "  log 5", "endif", "log 6"), []]);
});

test("nothing is pasted in the place of nothing, nor of what was changed in the meantime", async () => {
  const page = open(["log 1", "log 2"]);
  const { editor } = page;
  editor.choose(null);
  assert.equal(await editor.pasteOver(undefined, "log 5"), false);
  assert.match(editor.get().notice!.text, /Choose the step/);
  page.clip.text = "log 5";
  editor.choose(page.id("log 2"));
  const answer = editor.pasteOver();
  editor.receive(lines("log 1", "log 2 3"));
  assert.equal(await answer, false);
  assert.equal(page.text(), lines("log 1", "log 2 3"));
  page.clip.text = "just some words";
  editor.choose(page.id("log 1"));
  assert.equal(await editor.pasteOver(), false);
});

test("the steps inside of a block count, before and after: so many are said to be deleted, copied and moved", async () => {
  const page = open(["log 0", "if $a", "  log 1", "  log 2", "else", "  log 3", "endif", "log 4"]);
  const { editor } = page;
  const said = () => editor.get().notice!.text;
  editor.choose([page.id("if"), page.id("log 1"), page.id("log 2"), page.id("log 3"), page.id("log 4")]);
  assert.equal(countChosen(editor.get().script, editor.get().chosen), 5);
  await editor.copy();
  assert.equal(said(), "5 steps copied");
  editor.duplicate();
  assert.equal(said(), "Duplicated 5 steps");
  editor.undo();
  editor.remove([page.id("if"), page.id("log 4")]);
  assert.equal(said(), "Deleted 5 steps");
  editor.undo();
  editor.remove([page.id("if"), page.id("log 1")]);
  assert.equal(said(), "Deleted step 2 with its 3 steps");
  editor.undo();
  await editor.cut([page.id("log 4")]);
  assert.equal(said(), "Cut step 6");
  editor.undo();
  const draft = draftAt(page, 1);
  editor.remove([page.id("if"), draft]);
  assert.equal(said(), "Deleted 5 steps");
});

test("a step that is pasted over itself stays chosen, and it says that nothing has changed", async () => {
  const page = open(["log 1", "log 2"]);
  const { editor } = page;
  editor.choose(page.id("log 1"));
  await editor.copy();
  assert.equal(await editor.pasteOver(), false);
  assert.deepEqual([page.chosen(), editor.get().undo], [["log 1"], null]);
  assert.match(editor.get().notice!.text, /Nothing was changed/);
});

/* ------------------------------------------ among steps that are not finished */

/** Two unfinished steps above "log 2", and the order in which all is read. */
const between = () => {
  const page = open(["log 1", "log 2"]);
  const [first, second] = [draftAt(page, 1), draftAt(page, 1)];
  const order = () => orderOf(page.editor.get().script, "main", new Set(), page.editor.get().unfinished).slice(1).map((id) => (id === first ? "first" : id === second ? "second" : said(page.editor, id)));
  assert.deepEqual(order(), ["log 1", "first", "second", "log 2"]);
  return { page, editor: page.editor, first, second, order };
};

test("between two steps that are not finished one can add, paste and drop", async () => {
  const { page, editor, second, order } = between();
  const place = { list: "main", at: 1, before: second };
  editor.openAdd(place);
  editor.pick("math.add");
  editor.choose(null);
  assert.deepEqual(order(), ["log 1", "first", "? math.add", "second", "log 2"]);
  editor.undo();
  assert.equal(await editor.paste(place, "log 5\nlog 6"), true);
  assert.deepEqual(order(), ["log 1", "first", "log 5", "log 6", "second", "log 2"]);
  editor.undo();
  editor.move([page.id("log 2")], place);
  assert.deepEqual(order(), ["log 1", "first", "log 2", "second"]);
  assert.equal(page.text(), lines("log 1", "log 2"), "the script is the same");
  editor.undo();
  assert.deepEqual(order(), ["log 1", "first", "second", "log 2"]);
  editor.move([page.id("log 1")], place);
  assert.deepEqual(order(), ["first", "log 1", "second", "log 2"]);
  check(editor);
});

test("a step that is not finished is dragged past another one, and copied to a place", () => {
  const { editor, first, second, order } = between();
  editor.move([second], { list: "main", at: 1, before: first });
  assert.deepEqual(order(), ["log 1", "second", "first", "log 2"]);
  assert.equal(editor.duplicate([first], { list: "main", at: 0 }), true);
  assert.deepEqual(order(), ["? math.add", "log 1", "second", "first", "log 2"]);
  check(editor);
});

test("one press goes past one step, whether it is finished or not", () => {
  const { page, editor, second, order } = between();
  editor.choose(page.id("log 1"));
  editor.nudge(1);
  assert.deepEqual(order(), ["first", "log 1", "second", "log 2"]);
  editor.nudge(1);
  assert.deepEqual(order(), ["first", "second", "log 1", "log 2"]);
  editor.nudge(-1);
  assert.deepEqual(order(), ["first", "log 1", "second", "log 2"]);
  editor.choose(second);
  editor.nudge(1);
  assert.deepEqual(order(), ["first", "log 1", "log 2", "second"]);
  check(editor);
});

test("a block that is not finished goes with its steps, takes one in, and lets one out", () => {
  const page = open(["log 1", "log 2", "log 3", "log 4"]);
  const { editor } = page;
  editor.wrap("for", [page.id("log 2"), page.id("log 3")]);
  editor.leave();
  const [block] = editor.get().unfinished;
  const inside = () => editor.get().unfinished[0].around.map((id) => said(editor, id));
  assert.equal(editor.move([block.id], { list: "main", at: 0 }), true);
  assert.equal(page.text(), lines("log 2", "log 3", "log 1", "log 4"));
  assert.deepEqual(inside(), ["log 2", "log 3"]);
  editor.move([page.id("log 4")], { list: "main", at: 1 });
  assert.deepEqual(inside(), ["log 2", "log 4", "log 3"]);
  editor.move([page.id("log 3")], { list: "main", at: 4 });
  assert.deepEqual([page.text(), inside()], [lines("log 2", "log 4", "log 1", "log 3"), ["log 2", "log 4"]]);
  check(editor);
});

/** The steps of the first list with those that are not finished among them, from top to bottom. */
const standing = ({ editor }: Opened, list = editor.get().script.parts[0].list): string[] => {
  const { unfinished } = editor.get();
  const drafts = (at: number) => unfinished.filter((one) => one.place.list === list.id && one.place.at === at).map((one) => said(editor, one.id));
  return [...list.items.flatMap((item, at) => [...drafts(at), said(editor, item.id)]), ...drafts(list.items.length)];
};

test("only the step that is moved changes its place: what is not finished beside it stays between the others", () => {
  const four = ["log 1", "log 2", "log 3", "log 4"];
  const moves: [string, (page: Opened, main: string) => void, string[]][] = [
    ["to the top", ({ editor, id }, main) => editor.move([id("log 2")], { list: main, at: 0 }), ["log 2", "log 1", "? log", "log 3", "log 4"]],
    ["to the end", ({ editor, id }, main) => editor.move([id("log 2")], { list: main, at: 4 }), ["log 1", "? log", "log 3", "log 4", "log 2"]],
    ["the one below it", ({ editor, id }, main) => editor.move([id("log 3")], { list: main, at: 0 }), ["log 3", "log 1", "log 2", "? log", "log 4"]],
    ["one line up", ({ editor, id }) => (editor.choose(id("log 2")), editor.nudge(-1)), ["log 2", "log 1", "? log", "log 3", "log 4"]],
    ["one line down", ({ editor, id }) => (editor.choose(id("log 2")), editor.nudge(1)), ["log 1", "? log", "log 2", "log 3", "log 4"]],
    ["two of them", ({ editor, id }, main) => editor.move([id("log 2"), id("log 3")], { list: main, at: 4 }), ["log 1", "? log", "log 4", "log 2", "log 3"]],
  ];
  for (const [name, move, expected] of moves) {
    const page = open(four);
    const { editor } = page;
    const main = editor.get().script.parts[0].list.id;
    editor.openAdd({ list: main, at: 2 });
    editor.pick("log");
    editor.leave();
    move(page, main);
    assert.deepEqual(standing(page), expected, name);
    editor.undo();
    assert.deepEqual(standing(page), ["log 1", "log 2", "? log", "log 3", "log 4"], `${name}, taken back`);
  }
});

test("the only step of a loop goes out of it, and what is not finished stays inside", () => {
  const page = open(["for $x in $list", "  log $x", "endfor"]);
  const { editor, id } = page;
  const loop = () => editor.get().script.parts[0].list.items.find((item) => item.type === "step" && item.kind === "for") as Step;
  editor.openAdd({ list: loop().ways[0].list.id, at: 1 });
  editor.pick("log");
  editor.leave();
  editor.move([id("log $x")], { list: editor.get().script.parts[0].list.id, at: 0 });
  assert.deepEqual([standing(page), standing(page, loop().ways[0].list)], [["log $x", "for $x in $list"], ["? log"]]);
});
