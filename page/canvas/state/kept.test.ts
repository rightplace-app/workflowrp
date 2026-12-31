import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { notSaved } from "./editor.ts";
import { check, open } from "./testing.ts";

const again = (kept: unknown, ...text: string[]) => open(text, { kept: JSON.parse(JSON.stringify(kept)) as unknown });

test("what is kept holds no line of the script", () => {
  const { editor, id } = open(['log "a secret word"', "if $a", "  log 1", "endif"]);
  editor.fold(id("if"));
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("math.add");
  assert.ok(!JSON.stringify(editor.kept()).includes("secret"));
});

test("two steps with the same words are told apart", () => {
  const { editor, id } = open(["set $o as {a: 1}", "set $o as {a: 1}"]);
  editor.startTyping({ step: id("set", 1), key: "value" });
  editor.type("{a: ");
  editor.leave();
  const next = again(editor.kept(), "set $o as {a: 1}", "set $o as {a: 1}");
  assert.deepEqual(next.editor.get().unsaved.map((one) => one.at.step), [next.id("set", 1)]);
});

test("a word one is in the middle of is kept, too, and is asked about when the step changed meanwhile", () => {
  const { editor, id } = open(["log 1", "log 2"]);
  editor.startTyping({ step: id("log 2"), key: "arg:0" });
  editor.type("hal");
  const kept = editor.kept();
  const same = again(kept, "log 0", "log 1", "log 2");
  same.editor.startTyping({ step: same.id("log 2"), key: "arg:0" });
  assert.deepEqual([same.editor.get().typing?.text, same.editor.get().typing?.outside], ["hal", null]);
  same.editor.leave();
  assert.equal(same.text(), lines("log 0", "log 1", 'log "hal"'));
  // The step itself says something else by now. Its neighbours tell that it is the one, and nothing is written unasked.
  const other = again(kept, "log 1", "log 9");
  other.editor.startTyping({ step: other.id("log 9"), key: "arg:0" });
  assert.deepEqual([other.editor.get().typing?.text, other.editor.get().typing?.outside], ["hal", "changed"]);
  other.editor.leave();
  assert.equal(other.text(), lines("log 1", "log 9"));
  // Nobody can say which step it was: the text is there all the same.
  const gone = again(kept, "math.add 1 2");
  assert.equal(notSaved(gone.editor.get()), "1 value not saved");
  gone.editor.startTyping(gone.editor.get().unsaved[0].at);
  assert.deepEqual([gone.editor.get().typing?.text, gone.editor.get().typing?.outside], ["hal", "gone"]);
  check(gone.editor);
});

test("a value that could not be written into an unfinished step comes back with it", () => {
  const { editor } = open(["log 1"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("if");
  editor.type("$a >");
  editor.leave();
  const { editor: next } = again(editor.kept(), "log 1");
  const [draft] = next.get().unfinished;
  assert.deepEqual(next.get().unsaved.map((one) => [one.at.step, one.at.key, one.text]), [[draft.id, "0:cond", "$a >"]]);
  next.startTyping({ step: draft.id, key: "0:cond", path: [0] });
  assert.deepEqual([next.get().typing?.text, next.get().typing?.outside], ["$a >", null]);
});

test("while half a block is typed in the code nothing of what is kept is lost", () => {
  const { editor, id } = open(["log 1", "set $o as {a: 1}", "log 3"]);
  editor.startTyping({ step: id("set"), key: "value" });
  editor.type("{a: ");
  editor.leave();
  editor.openAdd({ list: "main", at: 2 });
  editor.pick("math.add");
  editor.choose(null);
  const before = JSON.stringify(editor.kept());
  editor.receive(lines("if $a", "log 1", "set $o as {a: 1}", "log 3"), "code");
  const kept = editor.kept();
  assert.equal(JSON.stringify(kept), before);

  // Opened again while it is still broken, and repaired only then.
  const next = again(kept, "if $a", "log 1", "set $o as {a: 1}", "log 3");
  assert.deepEqual(next.editor.get().unfinished, []);
  assert.deepEqual(JSON.stringify(next.editor.kept()), before);
  next.editor.receive(lines("if $a", "log 1", "endif", "set $o as {a: 1}", "log 3"), "code");
  const state = next.editor.get();
  assert.deepEqual(state.unfinished.map((one) => one.place), [{ list: "main", at: 2 }]);
  assert.deepEqual(state.unsaved.map((one) => one.at.step), [next.id("set")]);
  check(next.editor);

  // Back into the broken script and out again.
  editor.receive(lines("if $a", "log 1", "endif", "set $o as {a: 1}", "log 3"), "code");
  editor.undo();
  editor.undo();
  assert.equal(JSON.stringify(editor.kept()), before);
  editor.redo();
  assert.equal(JSON.stringify(editor.kept()), before);
  editor.receive(lines("log 1", "set $o as {a: 1}", "log 3"), "code");
  assert.deepEqual([editor.get().unfinished[0].place, editor.get().unsaved.length], [{ list: "main", at: 2 }, 1]);
});

test("a value that waits, a fold and a step that is not finished find the right one of two equal steps", () => {
  const { editor, id } = open(['log "x"', 'log "y"']);
  editor.startTyping({ step: id('log "x"'), key: "note" });
  editor.type("Why this is here");
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("math.add");
  // The note stands in the script now, so another text waits there.
  editor.startTyping({ step: id('log "x"'), key: "arg:0" });
  editor.type("half");
  const kept = editor.kept();
  const words = ["# Why this is here", 'log "x"'];
  const next = again(kept, ...words, 'log "q"', ...words, 'log "y"');
  const [first] = next.editor.get().unsaved;
  assert.deepEqual([first.text, first.at.step], ["half", next.id('log "x"', 1)]);
  assert.deepEqual(next.editor.get().unfinished[0].place, { list: "main", at: 3 });
  check(next.editor);
});

test("when nobody can say which one of equal steps it was, leaving the field writes nothing", () => {
  const { editor, id } = open(["break", "log 5", "log 5", "log 5", "log 5"]);
  editor.startTyping({ step: id("log 5", 1), key: "arg:0" });
  editor.type("half");
  const kept = editor.kept();
  const same = again(kept, "break", "log 5", "log 5", "log 5", "log 5");
  assert.deepEqual([same.editor.get().unsaved[0].at.step, same.editor.get().unsaved[0].ask], [same.id("log 5", 1), undefined], "there are as many as there were");
  const text = ["break", "log 5", "log 5", "log 5", "log 5", "log 5"];
  const more = again(kept, ...text);
  const [one] = more.editor.get().unsaved;
  assert.equal(one.ask, true);
  more.editor.startTyping(one.at);
  more.editor.leave();
  assert.equal(more.text(), lines(...text));
  assert.equal(more.editor.get().unsaved.length, 1);
});

test("a step that was changed before the workflow was opened again is asked about", () => {
  for (const [before, after] of [[["repeat 3", '  log "x"', "endrepeat"], ["repeat 4", '  log "x"', "endrepeat"]], [["log 1", "repeat 3", "endrepeat", "log 2"], ["log 1", "repeat 4", "endrepeat", "log 2"]]]) {
    const { editor, id } = open(before);
    editor.startTyping({ step: id("repeat"), key: "times" });
    editor.type("[4");
    editor.leave();
    const next = again(editor.kept(), ...after);
    assert.equal(next.editor.startTyping({ step: next.id("repeat"), key: "times" }), true);
    assert.deepEqual([next.editor.get().typing?.text, next.editor.get().typing?.outside], ["[4", "changed"], after[0]);
  }
});

test("what was kept by an earlier version, or is damaged, is read as far as it goes", () => {
  const { editor, id } = open(["log 1", "log 2"]);
  editor.startTyping({ step: id("log 2"), key: "arg:0" });
  editor.type("hal");
  const kept = JSON.parse(JSON.stringify(editor.kept())) as { unsaved: Record<string, unknown>[] };
  const [one] = kept.unsaved;
  for (const wrong of [{ stood: undefined, near: undefined }, { stood: { key: 1 }, near: 5 }, { stood: { key: "arg:0", text: "2", beside: [3] }, near: { above: 4, kind: null } }]) {
    const next = again({ ...kept, unsaved: [{ ...one, ...wrong }] }, "log 1", "log 2");
    next.editor.startTyping({ step: next.id("log 2"), key: "arg:0" });
    assert.deepEqual([next.editor.get().typing?.text, next.editor.get().typing?.outside], ["hal", null]);
    next.editor.leave();
    assert.equal(next.text(), lines("log 1", 'log "hal"'));
  }
});

test("what was chosen is chosen again, in the part that is shown, as long as it is still there", () => {
  const { editor, id } = open(["log 1", "do", "  log 2", "enddo", "log 3"]);
  editor.choose([id("log 2"), id("log 3")]);
  const kept = editor.kept();
  const next = again(kept, "log 0", "log 1", "do", "  log 2", "enddo", "log 3");
  next.editor.chooseKept(kept);
  assert.deepEqual(next.editor.get().chosen, [next.id("log 2"), next.id("log 3")]);
  const less = again(kept, "log 1", "log 3");
  less.editor.chooseKept(kept);
  assert.deepEqual(less.editor.get().chosen, [less.id("log 3")]);
  // The start card, and nothing of another part.
  const part = open(["log 1", "def greet", "  log 2", "enddef"]);
  part.editor.choose(part.editor.get().script.parts[0].id);
  const start = part.editor.kept();
  const there = again(start, "log 1", "def greet", "  log 2", "enddef");
  there.editor.chooseKept(start);
  assert.deepEqual(there.editor.get().chosen, [there.editor.get().script.parts[0].id]);
  there.editor.choose(null);
  there.editor.openPart(there.editor.get().script.parts[1].id);
  there.editor.chooseKept(start);
  assert.deepEqual(there.editor.get().chosen, []);
  for (const bad of [null, {}, { chosen: "x" }, { chosen: [1, "nobody 0"] }]) there.editor.chooseKept(bad);
  assert.deepEqual(there.editor.get().chosen, []);
});
