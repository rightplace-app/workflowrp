import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../canvas/state/testing.ts";
import { footerItems, runItem } from "./footer-items.ts";
import type { Run } from "./run/types.ts";

const said = ({ editor }: ReturnType<typeof open>, cursor: { line: number; column: number } | null = null) =>
  footerItems(editor.get(), editor.ctx(), cursor).map(({ text, id }) => (id ? `[${text}]` : text));

test("nothing to do: the steps of the part that is shown, and the cursor while there is code", () => {
  const page = open("set $a as 1\nif $a\n  log $a\nendif\n\ndef greet\n  log 1\nenddef\n");
  assert.deepEqual(said(page), ["3 steps"]);
  assert.deepEqual(said(page, { line: 3, column: 4 }), ["Line 3, column 4", "3 steps"]);
  page.editor.openPart(page.editor.get().script.parts[1].id);
  assert.deepEqual(said(page), ["1 step"]);
});

test("so many steps are chosen as are deleted then, those in a block too, and while a box is drawn those under it", () => {
  const page = open("log 0\nif $a\n  log 1\n  log 2\nendif\nlog 3\n");
  page.editor.choose([page.id("if"), page.id("log 3")]);
  assert.deepEqual(said(page), ["4 steps chosen"]);
  page.editor.choose(null);
  page.editor.box([page.id("log 0")]);
  assert.deepEqual(said(page), ["1 step chosen"]);
  page.editor.box([page.id("log 0"), page.id("if")]);
  assert.deepEqual(said(page), ["4 steps chosen"]);
  page.editor.box(null);
  assert.deepEqual(said(page), ["5 steps"]);
});

test("a value that was not saved is told, with the reason, and leads to its field", () => {
  const page = open("set $a as 1\nlog $a\n");
  page.editor.startTyping({ step: page.id("set $a"), key: "name" });
  page.editor.type("not a name");
  page.editor.leave();
  const [first] = footerItems(page.editor.get(), page.editor.ctx(), null);
  assert.deepEqual([first.text, first.id, first.tone], ["1 value not saved", "unsaved", "attention"]);
  // Which value it is: the field may be far away, or gone.
  assert.equal(first.title, `not a name: ${page.editor.get().unsaved[0].why}`);
});

test("why the workflow was not saved comes first, with a way to try again", () => {
  const page = open("log 1\n");
  page.editor.choose(page.id("log 1"));
  page.editor.remove();
  const items = footerItems(page.editor.get(), page.editor.ctx(), null, "The file is read-only");
  assert.deepEqual(items.slice(0, 2).map(({ text, id }) => [text, id]), [["The file is read-only", undefined], ["Try again", "retry"]]);
  assert.ok(items.some(({ id }) => id === "undo"));
});

test("what somebody else changed is told, leads to each step, and has a way back while nothing was done since", () => {
  const page = open("log 1\nlog 2\nlog 3\n");
  page.editor.receive("log 1\nlog 20\nlog 30\n", "elsewhere");
  const outside = (may: boolean) => footerItems(page.editor.get(), page.editor.ctx(), null, null, null, may);
  const [told, undo] = outside(page.editor.canUndoElsewhere());
  assert.match(told.text, /^An agent changed 2 steps, .*\d:\d\d$/);
  assert.deepEqual([told.id, undo.text, undo.id], ["changed", "Undo", "undo-elsewhere"]);
  assert.match(told.title!, /next step that you have not looked at/);
  // It has come back: nobody is told of it any more.
  page.editor.undoElsewhere();
  assert.equal(page.editor.get().script.text, "log 1\nlog 2\nlog 3\n");
  assert.deepEqual(said(page).filter((text) => /agent/.test(text)), []);
});

test("after one's own next step the change by somebody else has no Undo of its own any more", () => {
  const page = open("log 1\nlog 2\nlog 3\n");
  page.editor.receive("log 1\nlog 20\nlog 3\n", "elsewhere");
  page.editor.choose(page.id("log 1"));
  page.editor.remove();
  assert.equal(page.editor.canUndoElsewhere(), false);
  const items = footerItems(page.editor.get(), page.editor.ctx(), null, null, null, page.editor.canUndoElsewhere());
  assert.deepEqual(items.filter(({ text }) => text === "Undo").map(({ id }) => id), ["undo"]);
  assert.ok(items.some(({ text }) => text.startsWith("An agent changed 1 step")));
});

test("a value that was typed is not told again below, a name that was given to three steps is", () => {
  const page = open("json.parse \"[]\" into $orders\narray.length $orders into $count\nlog $orders 1\n");
  page.editor.startTyping({ step: page.id("log"), key: "arg:1" });
  page.editor.type("2");
  page.editor.take();
  assert.equal(page.editor.get().script.text.split("\n")[2], "log $orders 2");
  assert.deepEqual(said(page), ["3 steps"]);
  assert.match(page.editor.get().notice!.text, /changed$/, "a screen reader says it");
  page.editor.startTyping({ step: page.id("json.parse"), key: "result" });
  page.editor.type("dayOrders");
  page.editor.take();
  assert.deepEqual(said(page).slice(0, 2), ["Renamed $orders to $dayOrders in 3 steps", "[Undo]"]);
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
  const items = footerItems(state, page.editor.ctx(), { line: 1, column: 1 }, null, { text: "Stopped", id: "run" });
  assert.ok(items.length <= 6);
  assert.ok(items.every(({ text, title }) => [...text].length <= 48 && [...(title ?? "")].length <= 200));
  assert.ok(items.some(({ id }) => id === "undo"));
});

test("the last run stands before what was done and what is counted, and says at which step it failed", () => {
  const page = open("log 0\nlog 1\nmath.divide 1 0\n");
  const { script } = page.editor.get();
  const run: Run = {
    id: "a-1", workflow: "w", state: "running", script: script.text, leftOut: { steps: 0, values: 0 }, startedAt: 0, endedAt: null, lines: [], hidden: 0, result: null, problem: null,
  };
  const item = (more: Partial<Run> = {}, isOwn = true) => runItem({ ...run, ...more }, page.editor.get(), isOwn, 12_400);
  assert.deepEqual(item(), { id: "run", text: "Running, 12 s" });
  const problem = { code: "script_error", message: "Division by zero", line: 3, column: 1, step: page.id("math.divide") };
  const failed: Partial<Run> = { state: "failed", endedAt: 2_100, problem };
  assert.deepEqual(item(failed), { id: "run", text: "Failed at step 3, after 2.1 s", tone: "attention", icon: "CircleX", title: "Division by zero" });

  page.editor.choose(page.id("log 0"));
  page.editor.remove();
  // It is the second step now, and the failure is one of an earlier script.
  assert.deepEqual(item(failed), { id: "run", text: "Failed at step 2, after 2.1 s", title: "Division by zero. Changed since this run" });
  assert.equal(item(failed, false).text, "Failed, after 2.1 s");
  const words = footerItems(page.editor.get(), page.editor.ctx(), null, null, item(failed)).map(({ text }) => text);
  assert.equal(words[0], "Failed at step 2, after 2.1 s");
  assert.equal(words.at(-1), "2 steps");
});

test("a run that failed in a function says in which one, for every part counts its steps from 1", () => {
  const page = open("def half $n\n  $x = 1\n  math.divide $n 0\nenddef\n\nhalf 4\n");
  const run: Run = {
    id: "a-1", workflow: "w", state: "failed", script: page.editor.get().script.text, leftOut: { steps: 0, values: 0 }, startedAt: 0, endedAt: 2_100, lines: [], hidden: 0, result: null,
    problem: { code: "script_error", message: "Division by zero", line: 3, column: 3, step: null },
  };
  assert.equal(runItem(run, page.editor.get(), false, 0).text, "Failed at step 2 in half, after 2.1 s");
  page.editor.openPart(page.editor.get().script.parts.find((part) => part.name === "half")!.id);
  assert.equal(runItem(run, page.editor.get(), false, 0).text, "Failed at step 2, after 2.1 s");
});
