/** What comes from the page: the editor's own text that comes back, and what somebody else wrote. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lines } from "../model/edit-testing.ts";
import { open } from "./testing.ts";
import type { Opened } from "./testing.ts";

/** A page that keeps what it gets and hands nothing back by itself. */
function silent(text: string[]): Opened & { clock: { time: number } } {
  const out: string[] = [];
  const clock = { time: 0 };
  const page = open(text, { onChange: (next) => void out.push(next), now: () => clock.time });
  return { ...page, out, clock };
}

test("a page that answers late, but in order, never brings an old text back", () => {
  for (const count of [51, 60, 100]) {
    const page = silent(['log "a"']);
    for (let index = 0; index < count; index++) page.editor.setValue(page.id("log"), "arg:0", `"${index}"`);
    for (const text of [...page.out]) page.editor.receive(text);
    assert.equal(page.text(), lines(`log "${count - 1}"`), `${count} writes`);
  }
  const typed = silent(['log "a"']);
  for (let index = 1; index <= 60; index++) typed.editor.receive(lines(`log "${"x".repeat(index)}"`), "code");
  for (const text of [...typed.out]) typed.editor.receive(text);
  assert.equal(typed.text(), lines(`log "${"x".repeat(60)}"`));
});

test("a page that says where a text comes from is believed", () => {
  const page = silent(["log 1"]);
  const texts = ["log 2\n", "log 3\n", "log 4\n"];
  for (const text of texts) {
    page.editor.setValue(page.id("log"), "arg:0", text.slice(4, 5));
    page.editor.receive(text, "own");
  }
  // Somebody else goes back to what stood there a moment ago.
  page.editor.receive(texts[0], "elsewhere");
  assert.equal(page.text(), texts[0]);
  assert.equal(page.editor.get().undo, "Change made elsewhere");
  // Its own text is never taken for somebody else's, however late it comes.
  page.clock.time = 3_600_000;
  page.editor.receive(texts[1], "own");
  assert.equal(page.text(), texts[0]);
});

test("somebody else brings back what undo took away here", () => {
  const page = silent(['log "a"']);
  page.editor.setValue(page.id("log"), "arg:0", '"b"');
  page.editor.undo();
  page.editor.receive(lines('log "b"'), "elsewhere");
  assert.equal(page.text(), lines('log "b"'));
});

test("a text that is called own though nobody wrote it here is a change made elsewhere", () => {
  const page = silent(["log 1"]);
  page.editor.receive("log 9\n", "own");
  assert.equal(page.text(), "log 9\n");
  assert.equal(page.editor.get().undo, "Change made elsewhere");
});

test("the text before the last own one is an old one, too: the first of all, and one from elsewhere", () => {
  const first = silent(['log "a"']);
  first.editor.setValue(first.id("log"), "arg:0", '"b"');
  first.editor.receive('log "a"\n');
  assert.equal(first.text(), 'log "b"\n');
  const theirs = silent(['log "a"']);
  theirs.editor.receive('log "x"\n');
  theirs.editor.setValue(theirs.id("log"), "arg:0", '"y"');
  theirs.editor.receive('log "x"\n');
  assert.equal(theirs.text(), 'log "y"\n');
  // Long after that somebody really went back.
  theirs.clock.time = 60_000;
  theirs.editor.receive('log "x"\n');
  assert.equal(theirs.text(), 'log "x"\n');
});

test("a page that fails once gets the text with the next thing that happens, and the others hear of it", () => {
  const got: string[] = [];
  let fails = true;
  const page = open(["log 1", "log 2"], {
    onChange(text) {
      if (fails) throw new Error("the disk is full");
      got.push(text);
    },
  });
  let heard = 0;
  page.editor.subscribe(() => void heard++);
  assert.throws(() => page.editor.setValue(page.id("log 1"), "arg:0", "5"), /disk is full/);
  assert.equal(heard, 1);
  fails = false;
  page.editor.choose(page.id("log 2"));
  assert.deepEqual(got, [lines("log 5", "log 2")]);
});

test("a change in the code does not write what is being typed in a field, nor lose it", () => {
  const page = open(["log 1", "log 2"]);
  const step = page.id("log 1");
  page.editor.startTyping({ step, key: "arg:0" }, "panel");
  page.editor.type("hello");
  const code = lines("log 1", "log 2", "log 3");
  page.editor.receive(code, "code");
  assert.equal(page.text(), code);
  assert.deepEqual(page.out, [code], "the page never got a text that was overwritten at once");
  assert.deepEqual([page.editor.get().typing?.text, page.editor.get().typing?.outside], ["hello", null]);
  page.editor.leave();
  assert.equal(page.text(), lines('log "hello"', "log 2", "log 3"));
});
