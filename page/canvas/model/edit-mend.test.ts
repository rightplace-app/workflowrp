import assert from "node:assert/strict";
import { test } from "node:test";
import { canMend, mendStep } from "./edit-mend.ts";
import { idOf, lines, read, take, undone, whyOf } from "./edit-testing.ts";
import { findStep, readScript } from "./read.ts";
import { stopsOf } from "./runner.ts";

/** The script after its first step was written as the language wants it. */
const mended = (...all: string[]): string => {
  const script = read(...all);
  const id = script.parts[0].list.items[0].id;
  assert.equal(canMend(script, findStep(script, id)!), true, all[0]);
  const edit = mendStep(script, id);
  const after = take(script, edit);
  assert.equal(undone(script, edit), script.text);
  assert.deepEqual(stopsOf(after.text), [], after.text);
  assert.equal(canMend(after, findStep(after, id)!), false, "once is enough");
  return after.text;
};

test("what is told to the model gets lines of its own and an end word", () => {
  assert.equal(mended('think "Write a line." into $s', "log 1"), lines("think into $s", "  Write a line.", "endthink", "log 1"));
  assert.equal(mended('think "Say $s" as json into $z # why'), lines("think as json into $z # why", "  Say $s", "endthink"));
});

test("remember and unremember get only the end word they miss", () => {
  assert.equal(mended('remember "k"', "log 1"), lines('remember "k"', "endremember", "log 1"));
  assert.equal(mended('unremember "k"', "log 1"), lines('unremember "k"', "endunremember", "log 1"));
});

test("a const has nothing between its name and its value", () => {
  assert.equal(mended("const $s as 4"), lines("const $s 4"));
  assert.equal(mended("const $s = 4"), lines("const $s 4"));
});

test("the end word stands as far in as its step, with the line ends of the script", () => {
  const script = readScript('if $a then\r\n\tremember "k"\r\nendif\r\n');
  assert.equal(take(script, mendStep(script, idOf(script, "remember"))).text, 'if $a then\r\n\tremember "k"\r\n\tendremember\r\nendif\r\n');
});

test("a step that is right is left alone", () => {
  const script = read("const $a 1", 'remember "k"', "  a text", "endremember", "log 1");
  for (const start of ["const", "remember", "log"]) {
    const id = idOf(script, start);
    assert.equal(canMend(script, findStep(script, id)!), false, start);
    assert.match(whyOf(mendStep(script, id)), /the way the language wants it/);
  }
});
