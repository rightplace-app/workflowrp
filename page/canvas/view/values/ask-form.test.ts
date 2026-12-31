import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../../state/testing.ts";
import { chooseForm, formatOf } from "./ask-form.ts";

const ASK = 'ask "Name some dishes" from "Kai"';

test("a list is JSON with a list as its example, and each form leaves nothing of the one before", () => {
  const { editor, id, text } = open([`${ASK} into $a`]);
  const step = id("ask");
  const like = () => /like (.*) into/.exec(text())?.[1] ?? "";
  const choose = (format: string) => (chooseForm(editor, step, like(), format), text().trim());
  assert.equal(choose("list"), `${ASK} as json like ["a text"] into $a`);
  assert.equal(choose("json"), `${ASK} as json into $a`);
  assert.equal(choose("list"), `${ASK} as json like ["a text"] into $a`);
  assert.equal(choose("number"), `${ASK} as number into $a`);
  assert.equal(choose("text"), `${ASK} into $a`);
});

test("a new step that has no prompt yet gets it, too", () => {
  const { editor } = open(["log 1"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("ask");
  const [{ id }] = editor.get().unfinished;
  chooseForm(editor, id, "", "list");
  assert.deepEqual(editor.get().unfinished[0].values, { as: "json", like: '["a text"]' });
});

test("the button that is pressed in", () => {
  assert.deepEqual([["", ""], ["json", ""], ["json", '{"a": 1}'], ["json", ' ["x"]'], ["boolean", ""]].map(([as, like]) => formatOf(as, like)), ["text", "json", "json", "list", "boolean"]);
});
