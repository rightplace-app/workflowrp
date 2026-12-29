import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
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
  assert.deepEqual(again(kept, "log 1", "log 9").editor.get().unsaved, [], "the step is not there any more");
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
  next.startTyping({ step: draft.id, key: "0:cond" });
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
