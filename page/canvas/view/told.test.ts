import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../state/testing.ts";
import { toldOf } from "./told.ts";

const opened = (script: string) => {
  const at = open(script);
  /** What is said when this is done. */
  const said = (run: () => unknown): string | null => {
    const before = at.editor.get();
    run();
    return toldOf(before, at.editor.get());
  };
  return { ...at, said };
};

test("a step that was moved says where it stands now", () => {
  const { editor, id, said } = opened("log 1\nlog 2\nlog 3\nif $a\n  log 4\nendif\n");
  editor.choose(id("log 3"));
  assert.equal(said(() => editor.nudge(-1)), "Moved up, step 2 of 5");
  assert.equal(said(() => editor.nudge(1)), "Moved down, step 3 of 5");
  assert.equal(said(() => editor.nudge(1)), "Moved down, into a block, step 4 of 5");
  editor.choose(id("log 4"));
  assert.equal(said(() => editor.nudge(1)), "Moved out of a block, step 5 of 5");
  editor.choose([id("log 1"), id("log 2")]);
  assert.match(said(() => editor.nudge(1))!, /^2 steps moved down, .*step 2 of 5$/);
});

test("everything else says what the footer says", () => {
  const { editor, id, said } = opened("log 1\nlog 2\n");
  editor.choose(id("log 1"));
  assert.equal(said(() => editor.duplicate()), editor.get().notice!.text);
  assert.match(said(() => editor.undo())!, /^Undone: /);
  assert.match(said(() => editor.remove())!, /^Deleted /);
});

test("folding, choosing several and another part are said, one other step that is chosen is not", () => {
  const { editor, id, said } = opened("if $a\n  log 1\nendif\nif $b\n  log 2\nendif\ndef other\n  log 3\nenddef\n");
  assert.equal(said(() => editor.fold(id("if $a"))), "1 block folded");
  assert.equal(said(() => editor.foldAll(false)), "1 block opened");
  assert.equal(said(() => editor.foldAll(true)), "2 blocks folded");
  assert.equal(said(() => editor.choose(id("if $a"))), null);
  assert.equal(said(() => editor.chooseNext("range")), "4 steps chosen");
  assert.equal(said(() => editor.openPart(editor.get().script.parts[1].id)), "other, 1 step");
  assert.equal(said(() => editor.setList(true)), "Step list opened");
  assert.equal(said(() => editor.find("$a")), null);
});

test("what was said while something was dragged is not true any more when the drag is over", () => {
  const { editor, said } = opened("log 1\nlog 2\n");
  editor.say("Moving step 2. Esc puts it back");
  assert.equal(said(() => editor.hush()), "");
  editor.say("Nothing to undo");
  assert.equal(said(() => editor.hush()), null);
});
