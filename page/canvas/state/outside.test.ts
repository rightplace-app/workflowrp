import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { markedIn, outsideWords } from "./outside.ts";
import { check, open, said } from "./testing.ts";
import type { Opened } from "./testing.ts";

const FIVE = ['log "a"', 'log "b"', "if $x", '  log "c"', "endif", 'log "d"', 'log "e"'];
const marks = ({ editor }: Opened): string[] => {
  const { elsewhere, script } = editor.get();
  return markedIn(elsewhere, script).map((id) => `${elsewhere!.steps.get(id)!.what}: ${said(editor, id)}`);
};
const words = ({ editor }: Opened): string => (editor.get().elsewhere ? outsideWords(editor.get().elsewhere!) : "");
const change = (opened: Opened, ...text: string[]): void => opened.editor.receive(lines(...text), "elsewhere");
const swap = (from: string, to: string): string[] => FIVE.map((line) => line.replace(from, to));

test("a step that somebody else changed has a mark with what it said before, until one has looked at it", () => {
  const opened = open(FIVE);
  change(opened, ...FIVE.map((line) => (line === 'log "b"' ? 'log "B"' : line === "if $x" ? "if $y" : line)));
  assert.deepEqual(marks(opened), ['changed: log "B"', "changed: if $y"]);
  assert.equal(words(opened), "An agent changed 2 steps");
  const { editor, id } = opened;
  assert.equal(editor.get().elsewhere!.steps.get(id('log "B"'))!.was, `It said: Log "b"`);
  editor.choose(id('log "a"'));
  editor.choose(id('log "B"'));
  assert.equal(marks(opened).length, 2, "while it is chosen one still looks at it");
  editor.choose(id('log "d"'));
  assert.deepEqual(marks(opened), ["changed: if $y"]);
  assert.equal(words(opened), "An agent changed 2 steps", "that is what was done, whatever one has seen of it");
  editor.choose(id("if"));
  editor.choose([]);
  assert.equal(editor.get().elsewhere, null, "with the last mark all of it goes");
  check(editor);
});

test("new, moved and deleted steps are told apart, and a new block has one mark", () => {
  const opened = open(FIVE);
  change(opened, 'log "e"', 'log "a"', "for $i in [1]", '  log "new"', "endfor", "if $x", '  log "c"', "endif", 'log "d"');
  assert.deepEqual(marks(opened), ['moved: log "e"', "new: for $i in [1]"]);
  assert.equal(words(opened), "An agent changed 1, added 2, deleted 1");
  const other = open(FIVE);
  change(other, ...FIVE.slice(0, 5));
  assert.deepEqual([marks(other), words(other)], [[], "An agent deleted 2 steps"]);
  // There is nothing to look at, so it goes when one goes on working.
  other.editor.choose(other.id("log"));
  assert.notEqual(other.editor.get().elsewhere, null);
  other.editor.remove();
  assert.equal(other.editor.get().elsewhere, null);
});

test("an agent that writes many times has done one thing, and what it takes back itself needs no look", () => {
  const opened = open(FIVE);
  change(opened, ...swap('"a"', '"1"'));
  change(opened, ...swap('"a"', '"2"'));
  assert.equal(opened.editor.get().elsewhere!.steps.get(opened.id("log"))!.was, `It said: Log "a"`, "not what stood there for a moment");
  change(opened, ...swap('"a"', '"2"'), 'log "f"');
  assert.deepEqual(marks(opened), ['changed: log "2"', 'new: log "f"']);
  change(opened, ...FIVE);
  assert.equal(opened.editor.get().elsewhere, null);
});

test("who did it: this app in another tab is no agent", () => {
  const opened = open(FIVE);
  opened.editor.receive(lines(...swap('"a"', '"1"')), "tab");
  assert.equal(words(opened), "Another tab changed 1 step");
  change(opened, ...swap('"a"', '"1"'), 'log "f"');
  assert.equal(words(opened), "An agent and another tab changed 1 step, added 1");
  const by = (start: string): string => opened.editor.get().elsewhere!.steps.get(opened.id(start))!.who;
  assert.deepEqual([by('log "1"'), by('log "f"')], ["tab", "agent"], "each step knows its own");
  // Only a comment that belongs to no step.
  const other = open(["# Orders", "", ...FIVE]);
  change(other, "# Invoices", "", ...FIVE);
  assert.deepEqual([marks(other), words(other)], [[], "An agent changed the script"]);
});

test("its Undo asks nothing and takes the marks along, and redo brings them back", () => {
  const opened = open(FIVE);
  const { editor, id, text } = opened;
  change(opened, ...swap('"a"', '"1"'));
  assert.equal(editor.canUndoElsewhere(), true);
  assert.equal(editor.undoElsewhere(), true);
  assert.deepEqual([text(), editor.get().elsewhere, editor.canUndoElsewhere()], [lines(...FIVE), null, false]);
  editor.redo();
  assert.deepEqual(marks(opened), ['changed: log "1"']);
  // Something done here since: only ⌘Z goes back step by step. The mark stays, for nobody has looked at that step.
  editor.choose(id('log "d"'));
  editor.remove();
  assert.equal(editor.undoElsewhere(), false);
  assert.deepEqual(marks(opened), ['changed: log "1"']);
  editor.undo();
  assert.deepEqual(marks(opened), ['changed: log "1"']);
});

test("a mark goes with its step, and what one has looked at gets none again by an undo", () => {
  const opened = open(FIVE);
  const { editor, id } = opened;
  change(opened, ...swap('"a"', '"1"').map((line) => line.replace('"b"', '"2"')));
  editor.choose(id('log "1"'));
  editor.remove();
  assert.deepEqual(marks(opened), ['changed: log "2"']);
  change(opened, ...swap('"a"', '"1"').slice(1).map((line) => line.replace('"b"', '"2"').replace('"e"', '"5"')));
  assert.deepEqual(marks(opened), ['changed: log "2"', 'changed: log "5"']);
  editor.choose(id('log "2"'));
  editor.choose(id('log "d"'));
  editor.undoElsewhere();
  assert.deepEqual(marks(opened), []);
});

test("the footer leads from one mark to the next, and all can be taken away at once", () => {
  const opened = open(FIVE);
  const { editor } = opened;
  change(opened, ...FIVE.map((line) => line.replace(/"([abe])"/, '"$1$1"')));
  const chosen: string[] = [];
  while (chosen.length < 9 && editor.chooseChanged()) chosen.push(...opened.chosen());
  assert.deepEqual(chosen, ['log "aa"', 'log "bb"', 'log "ee"']);
  assert.equal(editor.get().elsewhere, null, "pressed once more at the last one");
  change(opened, ...FIVE);
  editor.lookedAtAll();
  assert.equal(editor.get().elsewhere, null);
});

test("a script that somebody else left broken says so and since when, and has its marks when it can be read again", () => {
  let now = 1000;
  const opened = open(FIVE, { now: () => now });
  const { editor } = opened;
  assert.equal(editor.brokenSince(), null);
  change(opened, ...FIVE.filter((line) => line !== "endif"));
  assert.deepEqual([words(opened), editor.brokenSince(), marks(opened)], ["An agent changed the script", 1000, []]);
  now = 2000;
  change(opened, ...FIVE.filter((line) => line !== "endif"), 'log "f"');
  assert.equal(editor.brokenSince(), 1000, "it is still the same time that it cannot be read");
  change(opened, ...swap('"c"', '"C"'));
  assert.deepEqual([editor.brokenSince(), marks(opened)], [null, ['changed: log "C"']]);
  assert.equal(open(FIVE.filter((line) => line !== "endif")).editor.brokenSince(), null, "nobody knows since when");
});

test("the time since when it cannot be read outlives undo and redo", () => {
  let now = 1000;
  const { editor } = open(FIVE, { now: () => now });
  editor.receive(lines(...FIVE.slice(0, 4)), "code");
  now = 5000;
  editor.goBack();
  assert.equal(editor.brokenSince(), null);
  editor.undo();
  assert.equal(editor.brokenSince(), 1000);
});

test("whoever keeps what was typed has read what the other one wrote", () => {
  const opened = open(["math.multiply $a 2 into $b", 'log "c"']);
  const { editor, id, text } = opened;
  editor.startTyping({ step: id("math.multiply"), key: "arg:1" }, "panel");
  editor.type("3");
  change(opened, "math.multiply $a 4 into $b", 'log "d"');
  assert.deepEqual([marks(opened).length, editor.get().typing!.outside], [2, "changed"]);
  editor.keepTyped();
  assert.equal(text(), lines("math.multiply $a 3 into $b", 'log "d"'));
  assert.deepEqual([marks(opened), editor.canUndoElsewhere()], [['changed: log "d"'], false]);
});

test("what the person changed is not told as the work of somebody else, who had an older script", () => {
  const opened = open(['log "a"', 'log "b"', 'log "c"']);
  const { editor, id } = opened;
  editor.startTyping({ step: id('log "b"'), key: "arg:0" });
  editor.take('"mine"');
  // The other version was made on the script from before that, and changed only the first step.
  editor.receive(lines('log "A"', 'log "b"', 'log "c"'), "elsewhere", lines('log "a"', 'log "b"', 'log "c"'));
  assert.deepEqual([words(opened), marks(opened)], ["An agent changed 1 step", ['changed: log "A"']]);
  editor.undo();
  editor.undo();
  assert.equal(opened.text(), lines('log "a"', 'log "mine"', 'log "c"'), "and one can go back to one's own");
});

test("a script that is broken and repaired to the same words leaves nothing to be told", () => {
  const opened = open(FIVE);
  change(opened, ...FIVE.slice(0, 4), ...FIVE.slice(5));
  assert.equal(words(opened), "An agent changed the script");
  change(opened, ...FIVE);
  assert.equal(opened.editor.get().elsewhere, null);
});

test("somebody else writes the same value: there is nothing to choose between, and nothing left to save", () => {
  const opened = open(['log "a"', "log 1"]);
  const { editor, id } = opened;
  editor.startTyping({ step: id("log 1"), key: "arg:0" });
  editor.type("5");
  change(opened, 'log "a"', "log 5");
  assert.equal(editor.get().typing?.outside, null);
  editor.leave();
  assert.deepEqual([opened.text(), editor.get().unsaved], [lines('log "a"', "log 5"), []]);

  editor.startTyping({ step: id("log 5"), key: "arg:0" });
  editor.type("6");
  change(opened, 'log "a"', "log 7");
  editor.choose(id('log "a"'));
  assert.equal(editor.get().unsaved.length, 1);
  change(opened, 'log "a"', "log 6");
  assert.deepEqual(editor.get().unsaved, []);
});
