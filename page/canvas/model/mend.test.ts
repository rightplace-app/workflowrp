import assert from "node:assert/strict";
import { test } from "node:test";
import { missingEnd } from "./mend.ts";
import { readScript } from "./read.ts";

const mend = (text: string) => missingEnd(readScript(text));

test("the end of an inner block belongs behind its last line, also when an outer one closes there", () => {
  const found = mend('for $a in $b\n  if $a.ok\n    log 1\n  else\n    log 2\n\nendfor\nlog "x"\n')!;
  assert.deepEqual([found.word, found.end, found.line, found.after, found.next], ["if", "endif", 2, 5, 7]);
  assert.equal(found.text, 'for $a in $b\n  if $a.ok\n    log 1\n  else\n    log 2\n  endif\n\nendfor\nlog "x"\n');
  assert.equal(found.why, "Line 7 closes the loop round it, but no “endif” comes before that.");
});

test("what stands beside the block stays outside of it", () => {
  assert.equal(mend("if $a\n  log 1\n\n# Next\n\nlog 2\n")!.text, "if $a\n  log 1\nendif\n\n# Next\n\nlog 2\n");
  assert.equal(mend("def f $x\n  return $x\n\nf 1\n")!.text, "def f $x\n  return $x\nenddef\n\nf 1\n");
});

test("at the end of the script, with and without a last line break, and with those of Windows", () => {
  const found = mend("for $a in $b\n  log $a")!;
  assert.deepEqual([found.text, found.next, found.why], ["for $a in $b\n  log $a\nendfor", null, "The script ends, and no “endfor” comes before that."]);
  assert.equal(mend("if $a\r\n  log 1\r\nlog 2\r\n")!.text, "if $a\r\n  log 1\r\nendif\r\nlog 2\r\n");
});

test("where it is not certain, nothing is offered", () => {
  // Nothing is indented: the block could end anywhere.
  assert.equal(mend("if $a\nlog 1\nlog 2\n"), null);
  // Two things are wrong, or another thing.
  assert.equal(mend("if $a\n  log 1\n\nfor $b in $c\n  log 2\n"), null);
  assert.equal(mend('log "a\nlog 2\n'), null);
  // "else if" as two words needs a decision.
  assert.equal(mend("if $a\n  log 1\nelse if $b\n  log 2\nendif\n"), null);
  assert.equal(mend("log 1\n"), null);
});
