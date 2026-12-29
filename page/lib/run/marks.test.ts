import assert from "node:assert/strict";
import { test } from "node:test";
import { idOf } from "../../canvas/model/edit-testing.ts";
import { findStep, placeOfStep, readScript, textOf } from "../../canvas/model/read.ts";
import type { Script } from "../../canvas/model/types.ts";
import { open } from "../../canvas/state/testing.ts";
import { failedStep, hasChanged, marksOf } from "./marks.ts";
import type { Run } from "./types.ts";
import { stepAt } from "./where.ts";

const run = (script: Script, line: number, more: Partial<Run> = {}): Run => ({
  id: "a-1", workflow: "w", state: "failed", script: script.text, leftOut: { steps: 0, values: 0 }, startedAt: 0, endedAt: 1, lines: [], hidden: 0, result: null,
  problem: { code: "script_error", message: "Division by zero", line, column: 0, step: line > 0 ? stepAt(script, line, 3) : null }, ...more,
});
const words = (script: Script, id: string | null): string | null => id && textOf(script, findStep(script, id)!.head);

const SCRIPT = `set $a as 0
if $a == 0
  for $i in [1]
    math.divide 1 $a
  endfor
else
  log "no"
endif
`;

test("the step that failed, and every block and way around it", () => {
  const script = readScript(SCRIPT);
  const { step, around, line, words: said } = marksOf(run(script, 4), script)!;
  assert.deepEqual([words(script, step), line, said], ["math.divide 1 $a", 4, "Division by zero"]);
  const [loop, choice] = [idOf(script, "for $i"), idOf(script, "if $a")];
  assert.deepEqual(around, new Set([loop, findStep(script, loop)!.ways[0].list.id, choice, findStep(script, choice)!.ways[0].list.id]));
  // The other way of the same block has nothing to do with it.
  assert.ok(!around.has(placeOfStep(script, idOf(script, 'log "no"'))!.list.id));
  assert.deepEqual(marksOf(run(script, 1), script)!.around, new Set());
});

test("nothing is marked without a place, for a run without an error, and after a change", () => {
  const script = readScript(SCRIPT);
  assert.equal(marksOf(null, script), null);
  assert.equal(marksOf(run(script, 0), script), null);
  for (const state of ["running", "done", "stopped", "refused"] as const) assert.equal(marksOf(run(script, 4, { state, problem: null }), script), null);
  // Nothing of it ran, but its line is known.
  assert.equal(marksOf(run(script, 4, { state: "refused" }), script)!.line, 4);
  assert.equal(marksOf(run(script, 4), readScript(`# new\n${SCRIPT}`)), null);
  // A line that belongs to no step is still marked in the code.
  const two = readScript("log 1\n\nlog 2\n");
  assert.deepEqual([marksOf(run(two, 2), two)!.step, marksOf(run(two, 2), two)!.line], [null, 2]);
});

test("after a change the step is only found when it is the same one, not at its old line", () => {
  const page = open("log 1\nlog 2\nmath.divide 1 0\n");
  const ran = page.editor.get().script;
  const failed = run(ran, 3);
  const step = page.id("math.divide");
  assert.equal(failedStep(failed, ran, true), step);

  page.editor.choose(page.id("log 1"));
  page.editor.remove();
  const now = page.editor.get().script;
  assert.ok(hasChanged(failed, now));
  assert.equal(failedStep(failed, now, true), step);
  // An editor that was opened anew has other names for its steps.
  assert.equal(failedStep(failed, now, false), null);

  page.editor.choose(step);
  page.editor.remove();
  assert.equal(failedStep(failed, page.editor.get().script, true), null);
  // Taken back, the script is the one that ran, and the step is marked again.
  page.editor.undo();
  page.editor.undo();
  assert.equal(marksOf(failed, page.editor.get().script)!.step, page.id("math.divide"));
});

test("the same script, read again under other names, has the mark at the same step", () => {
  const page = open("log 0\nlog 1\nmath.divide 1 0\n");
  page.editor.choose(page.id("log 0"));
  page.editor.remove();
  const failed = run(page.editor.get().script, 2);
  const again = readScript(page.text());
  assert.equal(words(again, marksOf(failed, again)!.step), "math.divide 1 0");
});
