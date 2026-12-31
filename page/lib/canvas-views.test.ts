import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../canvas/state/testing.ts";
import { CanvasViews, readKept, setEditor, setParts, setPlace, setView, setWorkflows, writeKept, type AllKept, type StateRow } from "./canvas-views.ts";
import { MAIN, type Part } from "./workflow-parts.ts";

const at = (x: number) => ({ x, y: 0, zoom: 1 });
const fn = (name: string): Part => ({ id: `function ${name}`, kind: "function", label: name });
const on = (name: string, nth = ""): Part => ({ id: `event ${nth}on ${name}`, kind: "event", label: `on ${name}` });
const kept = (): AllKept => ({
  a: { views: { main: at(1), "function greet": at(2), "event on x": at(3) } },
  b: { views: { main: at(5) } },
});
const ids = (all: AllKept, id = "a") => Object.keys(all[id]?.views ?? {});

test("a function or an event that is gone from the script loses its view", () => {
  assert.deepEqual(ids(setParts("a", [MAIN, fn("greet")])(kept())), ["main", "function greet"]);
  assert.deepEqual(ids(setParts("a", [MAIN])(kept())), ["main"]);
});

test("a function that gets another name keeps its view", () => {
  const all = setParts("a", [MAIN, fn("gre"), on("x")], [MAIN, fn("greet"), on("x")])(kept());
  assert.deepEqual(all.a.views["function gre"], at(2));
  assert.equal(all.a.views["function greet"], undefined);
  // A function put in the place of another one is not that one.
  assert.deepEqual(ids(setParts("a", [MAIN, fn("other")], [MAIN, fn("greet"), on("x")])(kept())), ["main"]);
});

test("two events of one name each keep their own view", () => {
  const [first, second] = [on("x"), on("x", "2 ")];
  const both = setView("a", second.id, at(9))(kept());
  const views = (now: Part[], before?: Part[]) => setParts("a", now, before)(both).a.views;
  assert.deepEqual(views([MAIN, first, fn("greet"), second]), both.a.views);
  // One of them is gone: there is no second one.
  assert.deepEqual(views([MAIN, first, fn("greet")], [MAIN, first, fn("greet"), second]), kept().a.views);
  // Another name for the first or the second: each view stays with its event.
  const { "event on x": x, "event 2 on x": x2, ...others } = both.a.views;
  assert.deepEqual(views([MAIN, on("y"), fn("greet"), first], [MAIN, first, fn("greet"), second]), { ...others, "event on y": x, "event on x": x2 });
  assert.deepEqual(views([MAIN, first, fn("greet"), on("y")], [MAIN, first, fn("greet"), second]), { ...others, "event on x": x, "event on y": x2 });
  // The page in a second tab writes the same change after this one.
  const rename = setParts("a", [MAIN, on("y"), fn("greet"), first], [MAIN, first, fn("greet"), second]);
  assert.deepEqual(rename(rename(both)), rename(both));
});

test("what is kept of a deleted workflow goes, and an empty entry too", () => {
  assert.deepEqual(Object.keys(setWorkflows(new Set(["b", "c"]))(kept())), ["b"]);
  assert.deepEqual(Object.keys(setView("b", "main", null)(kept())), ["a"]);
});

test("a fold and a value that was not saved are there again, and go when nothing is left", () => {
  const script = "set $a as 1\nif $a\n  log 1\nendif\n";
  const first = open(script);
  first.editor.fold(first.id("if $a"));
  first.editor.startTyping({ step: first.id("set $a"), key: "name" });
  first.editor.type("not a name");
  const stored = writeKept(setEditor("a", first.editor.kept())(kept()));
  const again = open(script, { kept: readKept(stored).a.editor });
  assert.deepEqual([...again.editor.get().folds], [again.id("if $a")]);
  assert.equal(again.editor.get().unsaved[0].text, "not a name");
  assert.deepEqual(setEditor("a", open(script).editor.kept())(readKept(stored)), kept());
  // Also when it was all there was.
  assert.deepEqual(setEditor("c", open(script).editor.kept())({}), {});
});

test("a stored row that is not right is read as far as it is", () => {
  assert.deepEqual(readKept("{oops"), {});
  assert.deepEqual(readKept("[1]"), {});
  assert.deepEqual(readKept(JSON.stringify({ a: { picture: 2, views: { main: at(1), bad: { x: "1" } }, editor: { folds: 1 } }, b: null, c: 3 })), { a: { views: { main: at(1) } } });
});

test("a row of the editor before this one is read without failing, and its places are not taken over", () => {
  const old = JSON.stringify({ a: { views: { main: at(1), "root-4": at(4) }, blocks: [{ id: "root-4", kind: "block", label: "for", type: "forLoop" }] } });
  assert.deepEqual(readKept(old), {});
});

test("two pages change the same row without losing each other's change", async () => {
  let stored: string | null = null;
  let lost = 1;
  const row: StateRow = {
    read: async () => {
      const value = stored;
      return { value, replace: async (next) => (value === stored && lost-- <= 0 ? ((stored = next), true) : false) };
    },
  };
  const [one, two] = [new CanvasViews(row), new CanvasViews(row)];
  await Promise.all([one.load(), two.load()]);
  one.change(setView("a", "main", at(1)));
  two.change(setView("b", "main", at(2)));
  await Promise.all([one.flush(), two.flush()]);
  assert.deepEqual(Object.keys(readKept(stored)).sort(), ["a", "b"]);
  two.change(setWorkflows(new Set(["b"])), { stored: true });
  await two.flush();
  assert.deepEqual(readKept(stored), { b: { views: { main: at(2) } } });
});

test("a word in the card for a new step is kept, also when it is all there is", () => {
  const script = "log 1\n";
  const first = open(script);
  first.editor.openAdd({ list: "main", at: 1 });
  first.editor.typeAdd("add the");
  const stored = writeKept(setEditor("a", first.editor.kept())({}));
  assert.equal(readKept(stored).a?.editor?.begun?.[0]?.text, "add the");
});

test("how a workflow was left is kept beside its views, and what is as usual is not", () => {
  let all = setPlace("a", { mode: "code", part: "function greet", run: true, full: false })(kept());
  assert.deepEqual(all.a.place, { mode: "code", part: "function greet", run: true });
  all = setPlace("a", { run: false })(all);
  assert.deepEqual(readKept(writeKept(all)).a, { ...kept().a, place: { mode: "code", part: "function greet" } });
  const { editor, id } = open(["log 1"]);
  editor.choose(id("log 1"));
  all = setEditor("a", editor.kept())(all);
  assert.deepEqual([all.a.place?.mode, all.a.editor?.chosen?.length], ["code", 1]);
  editor.choose(null);
  assert.equal(setEditor("a", editor.kept())(all).a.editor, undefined);
  assert.equal(setPlace("c", { agents: false })(kept()).c, undefined);
  assert.equal(readKept(JSON.stringify({ a: { picture: 2, views: {}, place: { mode: "node", run: "yes" } } })).a, undefined);
});
