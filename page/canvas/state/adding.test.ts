/** The card for a new step, and steps that wait for a script that can be read. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { open } from "./testing.ts";

const PLACE = { list: "main", at: 1 };

test("what was typed in the card for a new step is there again after a press elsewhere", () => {
  const page = open(["log 1", "log 2"]);
  page.editor.openAdd(PLACE);
  page.editor.typeAdd('log "a long line');
  page.editor.choose(page.id("log 1"));
  assert.equal(page.editor.get().adding, null);
  assert.match(page.editor.get().notice!.text, /log "a long line/);
  // A line above it changes the number of the place.
  page.editor.receive(lines("log 0", "log 1", "log 2"));
  page.editor.openAdd({ list: "main", at: 0 });
  assert.equal(page.editor.get().adding?.text, "", "another place has an empty card");
  page.editor.cancel();
  page.editor.openAdd({ list: "main", at: 2 });
  assert.equal(page.editor.get().adding?.text, 'log "a long line');
  // "Esc" throws it away.
  page.editor.cancel();
  page.editor.openAdd({ list: "main", at: 2 });
  assert.equal(page.editor.get().adding?.text, "");
});

test("the card outlives a reload and a script that is broken for a moment", () => {
  const page = open(["log 1", "log 2"]);
  page.editor.openAdd(PLACE);
  page.editor.typeAdd("send a mail");
  const again = open(["log 1", "log 2"], { kept: JSON.parse(JSON.stringify(page.editor.kept())) as unknown });
  again.editor.openAdd(PLACE);
  assert.equal(again.editor.get().adding?.text, "send a mail");

  page.editor.receive(lines("log 0", "if $a", "log 1", "log 2"));
  assert.equal(page.editor.get().adding?.text, "send a mail");
  page.editor.receive(lines("log 0", "log 1", "log 2"));
  assert.deepEqual([page.editor.get().adding?.text, page.editor.get().adding?.place], ["send a mail", { list: "main", at: 2 }]);
});

test("the last value of a step while the script can not be read: nothing is promised that does not happen", () => {
  const page = open(["log 1", "log 2"]);
  page.editor.openAdd(PLACE);
  page.editor.pick("math.add");
  const { id } = page.editor.get().unfinished[0];
  page.editor.setValue(id, "arg:1", "5");
  page.editor.startTyping({ step: id, key: "arg:0" });
  page.editor.type("7");
  page.editor.receive(lines("if $a", "log 1", "log 2"));
  assert.equal(page.editor.take(), false);
  const { why } = page.editor.get().unsaved[0];
  assert.match(why, /press Enter here again/);
  page.editor.receive(lines("log 1", "log 2"));
  assert.equal(page.text(), lines("log 1", "log 2"));
  if (!page.editor.get().typing) page.editor.startTyping({ step: id, key: "arg:0" });
  assert.equal(page.editor.take(), true);
  assert.equal(page.text(), lines("log 1", "math.add 7 5", "log 2"));
});
