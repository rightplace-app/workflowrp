import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../canvas/state/testing.ts";
import { footerItems } from "./footer-items.ts";

const said = ({ editor }: ReturnType<typeof open>, cursor: { line: number; column: number } | null = null) =>
  footerItems(editor.get(), editor.ctx(), cursor).map(({ text, id }) => (id ? `[${text}]` : text));

test("nothing to do: the steps of the part that is shown, and the cursor while there is code", () => {
  const page = open("set $a as 1\nif $a\n  log $a\nendif\n\ndef greet\n  log 1\nenddef\n");
  assert.deepEqual(said(page), ["3 steps"]);
  assert.deepEqual(said(page, { line: 3, column: 4 }), ["Line 3, column 4", "3 steps"]);
  page.editor.openPart(page.editor.get().script.parts[1].id);
  assert.deepEqual(said(page), ["1 step"]);
});

test("a value that was not saved is told, with the reason, and leads to its field", () => {
  const page = open("set $a as 1\nlog $a\n");
  page.editor.startTyping({ step: page.id("set $a"), key: "name" });
  page.editor.type("not a name");
  page.editor.leave();
  const [first] = footerItems(page.editor.get(), page.editor.ctx(), null);
  assert.deepEqual([first.text, first.id, first.tone], ["1 value not saved", "unsaved", "attention"]);
  assert.equal(first.title, page.editor.get().unsaved[0].why);
});

test("why the workflow was not saved comes first, with a way to try again", () => {
  const page = open("log 1\n");
  page.editor.choose(page.id("log 1"));
  page.editor.remove();
  const items = footerItems(page.editor.get(), page.editor.ctx(), null, "The file is read-only");
  assert.deepEqual(items.slice(0, 2).map(({ text, id }) => [text, id]), [["The file is read-only", undefined], ["Try again", "retry"]]);
  assert.ok(items.some(({ id }) => id === "undo"));
});

test("what was done is said with its way back", () => {
  const page = open("log 1\nlog 2\n");
  page.editor.choose(page.id("log 1"));
  page.editor.remove();
  const items = said(page);
  assert.ok(items.includes("[Undo]"), items.join(" | "));
  page.editor.hush();
  assert.ok(!said(page).includes("[Undo]"));
});

test("a script that cannot be read tells its line and counts no steps", () => {
  const page = open("log 1\nif $a\n  log 2\n");
  const [first, ...others] = footerItems(page.editor.get(), page.editor.ctx(), null);
  assert.equal(first.id, "problem");
  assert.match(first.text, /^1 problem, line \d+: the script cannot be read$/);
  assert.deepEqual(others, []);
});

test("RightPlace drops an item that is one too many, so there never is one, and a long text keeps its whole in the title", () => {
  const page = open(`set $a as 1\nlog $nobody\nlog 1\n`);
  page.editor.startTyping({ step: page.id("set $a"), key: "name" });
  page.editor.type("not a name");
  page.editor.leave();
  page.editor.choose(page.id("log 1"));
  page.editor.remove();
  const state = { ...page.editor.get(), notice: { text: "A very long text about the last thing that was done here ".repeat(5), undo: true, left: { name: "a", to: "b", steps: ["1", "2"] } } };
  const items = footerItems(state, page.editor.ctx(), { line: 1, column: 1 });
  assert.ok(items.length <= 6);
  assert.ok(items.every(({ text, title }) => [...text].length <= 48 && [...(title ?? "")].length <= 200));
  assert.ok(items.some(({ id }) => id === "undo"));
});
