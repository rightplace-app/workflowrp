import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../../state/testing.ts";
import { signsIn } from "./signs.ts";

const news = (page: ReturnType<typeof open>, words: string, isFolded = false) => signsIn(page.editor.get())(page.id(words), isFolded).news;

test("a step that somebody else changed has a mark with who, when and what it said before", () => {
  const page = open("log 1\nlog 2\n");
  assert.equal(news(page, "log 2"), null);
  page.editor.receive("log 1\nlog 20\nlog 3\n", "elsewhere");
  assert.equal(news(page, "log 1"), null);
  assert.equal(news(page, "log 20")!.word, "changed");
  assert.match(news(page, "log 20")!.tip, /^Changed by an agent, .*\d:\d\d\. It said: Log 2$/);
  assert.equal(news(page, "log 3")!.word, "new");
  assert.match(news(page, "log 3")!.tip, /^Added by an agent, /);
});

test("a folded block says it for the steps inside, an open one does not", () => {
  const page = open("if $a\n  log 1\n  log 2\nendif\n");
  page.editor.receive("if $a\n  log 10\n  log 20\nendif\n", "elsewhere");
  assert.equal(news(page, "if"), null);
  assert.equal(news(page, "if", true)!.word, "changed inside");
  assert.match(news(page, "if", true)!.tip, /^2 steps inside were changed by an agent, /);
});

test("a value that was not taken is said on its step, but not while its field is open", () => {
  const page = open("if $a\n  set $b as 1\nendif\n");
  const at = { step: page.id("set $b"), key: "name" };
  page.editor.startTyping(at);
  page.editor.type("not a name");
  page.editor.leave();
  assert.match(signsIn(page.editor.get())(page.id("set $b")).unsaved, /^Not saved: not a name\. /);
  assert.equal(signsIn(page.editor.get())(page.id("if"), true).unsaved, "A value inside is not saved");
  assert.equal(signsIn(page.editor.get())(page.id("if")).unsaved, "");
  page.editor.startTyping(at);
  assert.equal(signsIn(page.editor.get())(page.id("set $b")).unsaved, "");
});
