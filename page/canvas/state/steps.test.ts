/** Whole steps: what is copied, cut, moved and deleted is what one sees, also when the clipboard answers late. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { setValue } from "../model/edit.ts";
import { check, open } from "./testing.ts";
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
