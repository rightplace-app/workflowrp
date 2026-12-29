import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "../../layout/layout-testing.ts";
import { open } from "../../state/testing.ts";
import type { Opened } from "../../state/testing.ts";
import { headOf, neededWords, shownOf } from "./shown.ts";

const headFor = ({ editor }: Opened, ...ids: string[]) => {
  editor.choose(ids);
  const shown = shownOf(editor.ctx(), editor.get());
  return shown && [shown.is, headOf(shown, editor.ctx()).title, headOf(shown, editor.ctx()).sub];
};

test("every kind of thing that can be chosen has a head of its own", () => {
  const at = open(["# All of it", "", "def greet $who", "  log $who", "enddef", "", "on \"a.b\"", "  log 1", "endon", "", "# A heading", "", "set $x as 1", "@title \"Say it\"", "log $x", "ask \"q\" with 1 into $y"]);
  const [main, greet, event] = at.editor.get().script.parts.map((part) => part.id);
  assert.deepEqual(headFor(at, at.id("set $x")), ["step", "Set $x", "step 1"]);
  assert.deepEqual(headFor(at, at.id("log $x")), ["step", "Say it", "step 2"]);
  assert.deepEqual(headFor(at, at.id("ask")), ["step", "A piece of script", "step 3"]);
  assert.deepEqual(headFor(at, main)?.slice(0, 1), ["part"]);
  assert.deepEqual(headFor(at, greet), ["part", "greet", "function"]);
  assert.deepEqual(headFor(at, event), ["part", "a.b", "event"]);
  assert.deepEqual(headFor(at, at.id("# A heading")), ["section", "A heading", "heading"]);
  assert.deepEqual(headFor(at, at.id("set $x"), at.id("log $x")), ["several", "2 steps chosen", ""]);
});

test("nothing is shown when nothing is chosen, or when it is gone", () => {
  const { editor } = open(["log 1"]);
  assert.equal(shownOf(editor.ctx(), { chosen: [], unfinished: [] }), null);
  assert.equal(shownOf(editor.ctx(), { chosen: ["s99"], unfinished: [] }), null);
});

test("a new step has the name it has in the list, and a loop needs only its list", () => {
  const at = open(["log 1"]);
  at.editor.openAdd({ list: "main", at: 1 });
  at.editor.pick("array.push");
  const shown = shownOf(at.editor.ctx(), at.editor.get())!;
  assert.deepEqual([headOf(shown, at.editor.ctx()).title, headOf(shown, at.editor.ctx()).sub], [catalog.byId.get("array.push")!.name, "new step"]);
  assert.equal(neededWords(catalog.byId.get("for")!, {}).match(/item|called/i), null);
});

test("an unfinished step names what it still needs, with the words of its fields", () => {
  const push = catalog.byId.get("array.push")!;
  assert.equal(neededWords(push, {}), "Still needed: Value and List.");
  assert.equal(neededWords(push, { "arg:0": "$list" }), "Still needed: Value.");
  assert.equal(neededWords(push, { "arg:0": "$list", "arg:1": "1" }), "");
});
