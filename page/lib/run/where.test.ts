import assert from "node:assert/strict";
import { test } from "node:test";
import { readScript, stepsOf, textOf, walk } from "../../canvas/model/read.ts";
import type { Step } from "../../canvas/model/types.ts";
import { positionOf, stepAt } from "./where.ts";

/** The text of the step at this place. */
const at = (text: string, line: number, column: number): string | null => {
  const script = readScript(text);
  const id = stepAt(script, line, column);
  let found: Step | null = null;
  for (const part of script.parts) walk(part, (step) => { if (step.id === id) found = step; });
  return found && textOf(script, (found as Step).text);
};

test("columns count bytes, and the letters before are longer than one", () => {
  const text = 'log "한국어 😀é" $x';
  assert.equal(positionOf(text, 1, 1), 0);
  assert.equal(text.slice(positionOf(text, 1, new TextEncoder().encode('log "한국어 😀é" ').length + 1)!), "$x");
  assert.equal(positionOf("a\r\n한b\r\n", 2, 4), 4);
  assert.equal(positionOf("a\nb", 2, 99), 3); // After the end of the line: its end.
  assert.equal(positionOf("a\nb", 3, 1), null);
  assert.equal(positionOf("a", 0, 0), null);
});

test("the innermost step, in the main steps, in a function and in an event", () => {
  const text = 'log 1\nfor $i in [1, 2]\n  if $i == 2\n    nosuch $i\n  endif\nendfor\n\ndef greet $a\n  log $a\n  nosuch $a\nenddef\n\non "order.saved"\n  nosuch $1\nendon\n';
  assert.equal(at(text, 1, 1), "log 1");
  assert.equal(at(text, 4, 5), "nosuch $i");
  assert.equal(at(text, 3, 3)?.startsWith("if $i == 2"), true);
  assert.equal(at(text, 10, 3), "nosuch $a");
  assert.equal(at(text, 14, 3), "nosuch $1");
  assert.equal(at(text, 7, 1), null);
  // Without a column it is the step that begins there, and not the block around it.
  assert.equal(at(text, 4, 0), "nosuch $i");
  assert.equal(at(text, 10, 0), "nosuch $a");
  assert.equal(at(text, 7, 0), null);
});

test("windows line ends and Korean before the step", () => {
  assert.equal(at('# 한국어 설명\r\nlog "김"\r\nnosuch 1\r\n', 3, 1), "nosuch 1");
});

test("the step keeps its id while the text stays", () => {
  const script = readScript("log 1\nnosuch 2\n");
  assert.equal(stepAt(script, 2, 1), stepsOf(script.parts[0].list)[1].id);
});

test("a step with @ lines fails at the first of them", () => {
  const text = 'for $i in [1, 2]\n  if $i == 2\n    log $i\n    # Half\n    @title "Half of it"\n    @desc "x"\n    math.divide 1 0\n  endif\nendfor\n@title "T"\nlog 1\n@disabled\nif true\n  log 2\nendif\n';
  assert.equal(at(text, 5, 5), "math.divide 1 0");
  assert.equal(at(text, 5, 0), "math.divide 1 0");
  assert.equal(at(text, 6, 5), "math.divide 1 0");
  assert.equal(at(text, 10, 1), "log 1");
  assert.equal(at(text, 12, 1)?.startsWith("if true"), true);
  assert.equal(at(text, 14, 3), "log 2");
});
