import assert from "node:assert/strict";
import { test } from "node:test";
import { check, open } from "../../state/testing.ts";
import { foldLong, opensFolded } from "./first-opening.ts";

const long = (count: number): string => `${Array.from({ length: count / 4 }, (_, at) => `for $x in $list${at}\n  if $x\n    log ${at}\n  endif\nendfor\nlog "end ${at}"`).join("\n")}\n`;
const now = (editor: ReturnType<typeof open>["editor"]) => ({ part: editor.get().script.parts[0], folds: editor.get().folds });

test("only a long part in which nothing is folded yet", () => {
  const short = now(open(long(60)).editor);
  assert.equal(opensFolded(short.part, short.folds), false, "60 steps are open");
  const { editor, id } = open(long(64));
  assert.equal(opensFolded(now(editor).part, now(editor).folds), true);
  editor.fold(id("for $x in $list3"));
  assert.equal(opensFolded(now(editor).part, now(editor).folds), false, "the person has folds of its own");
});

test("what is chosen stays chosen and can be seen", () => {
  const { editor, id, chosen } = open(long(64));
  editor.choose(id("log 5"));
  assert.equal(foldLong(editor), true);
  check(editor);
  assert.deepEqual(chosen(), ["log 5"]);
  const { folds } = editor.get();
  assert.equal(folds.has(id("for $x in $list5")), false);
  assert.equal(folds.has(id("for $x in $list4")), true);
});

test("a long part without blocks has nothing to fold", () => {
  assert.equal(foldLong(open(Array.from({ length: 70 }, (_, at) => `log ${at}`).join("\n")).editor), false);
});
