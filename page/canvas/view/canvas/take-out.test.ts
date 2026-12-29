import assert from "node:assert/strict";
import { test } from "node:test";
import { findStep } from "../../model/read.ts";
import { open } from "../../state/testing.ts";
import { waysToKeep } from "./take-out.ts";

const keep = (lines: string[], id: string) => {
  const page = open(lines);
  return { page, ways: waysToKeep(page.editor.ctx(), findStep(page.editor.get().script, page.id(id))!) };
};

test("with several ways one chooses whose steps stay, and it is said what goes", () => {
  const { page, ways } = keep(["if $a", "  log 1", "  log 2", "else", "  log 3", "endif"], "if $a");
  assert.deepEqual(ways, [{ way: 0, name: "Then", lost: "Deletes 1 step of “Otherwise”." }, { way: 1, name: "Otherwise", lost: "Deletes 2 steps of “Then”." }]);
  assert.ok(page.editor.unwrap(page.id("if $a"), { way: 1, lose: true }));
  assert.equal(page.editor.get().script.text.trim(), "log 3");
  page.editor.undo();
  assert.match(page.editor.get().script.text, /log 1\n {2}log 2\nelse/);
});

test("one way needs no choice, unless more than the block would be lost", () => {
  assert.deepEqual(keep(["if $a", "  log 1", "else", "endif"], "if $a").ways, [{ way: 0, name: "Then", lost: null }]);
  const [{ lost }] = keep(["@title \"Mine\"", "if $a", "  log 1", "endif"], "if $a").ways;
  assert.match(lost ?? "", /^The line "@title" of this block would be lost\.$/);
  assert.deepEqual(keep(["if $a", "endif"], "if $a").ways, []);
});
