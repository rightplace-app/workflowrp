import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../state/testing.ts";
import { idAtLine, linesOfIds } from "./code-lines.ts";

const SCRIPT = `# A note
log 1

if $a
  log 2

endif
def greet $name
  log $name
enddef
`;

test("a line of the code names its step, the innermost one", () => {
  const at = open(SCRIPT);
  const { script } = at.editor.get();
  const said = (line: number) => idAtLine(script, line);
  assert.equal(said(1), at.id("log 1"));
  assert.equal(said(2), at.id("log 1"));
  assert.equal(said(3), null);
  assert.equal(said(4), at.id("if $a"));
  assert.equal(said(5), at.id("log 2"));
  assert.equal(said(7), at.id("if $a"));
  assert.equal(said(8), at.id("def greet"));
  assert.equal(said(9), at.id("log $name"));
  assert.equal(said(99), null);
});

test("the lines of a step have its note, those of a function only its head", () => {
  const at = open(SCRIPT);
  const { script } = at.editor.get();
  assert.deepEqual(linesOfIds(script, [at.id("def greet"), at.id("log 1"), at.id("if $a")]), [{ from: 1, to: 2 }, { from: 4, to: 7 }, { from: 8, to: 8 }]);
  assert.deepEqual(linesOfIds(script, ["gone", "main"]), []);
});
