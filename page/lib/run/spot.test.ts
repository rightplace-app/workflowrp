import assert from "node:assert/strict";
import { test } from "node:test";
import { readScript } from "../../canvas/model/read.ts";
import { lineNow, spotOf } from "./spot.ts";

const problem = (line: number, column = 1) => ({ code: "script_error", message: "x", line, column, step: null });

test("the line of an error is kept with what it said and the number of its step", () => {
  const text = "log 1\ndef f\n  log `$0.50`\nenddef\nf\n";
  assert.deepEqual(spotOf(text, problem(3, 3)), { line: 3, column: 3, code: "log `$0.50`", step: "1 in f" });
  assert.deepEqual(spotOf(text, problem(5)), { line: 5, column: 1, code: "f", step: "2" });
  assert.deepEqual([spotOf(text, problem(0)), spotOf(text, problem(99)), spotOf(text, null)], [null, null, null]);
});

test("it is found again where it stands now, or nobody claims to know it", () => {
  const at = (text: string) => lineNow(readScript(text), { line: 2, code: "log $a" });
  assert.deepEqual(at("x\n  log $a\n"), { line: 2, isSure: true });
  assert.deepEqual(at("x\ny\nz\nlog $a\n"), { line: 4, isSure: true });
  assert.deepEqual(at("log $a\nx\nlog $a\n"), { line: 2, isSure: false });
  assert.deepEqual(at("x"), { line: 1, isSure: false });
});

test("an error of the first step is shown at the step, and not at the lines above it", () => {
  assert.deepEqual(spotOf('@type string $a "A"\n\nmath.nosuch 1\n', problem(1)), { line: 3, column: 0, code: "math.nosuch 1", step: "2" });
});
