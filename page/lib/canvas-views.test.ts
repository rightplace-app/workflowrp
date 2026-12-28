import assert from "node:assert/strict";
import { test } from "node:test";
import { CanvasViews, keyOf, readKept, setBlocks, setParts, setView, setWorkflows, type AllKept, type StateRow } from "./canvas-views.ts";
import { MAIN, type Part } from "./workflow-parts.ts";

const at = (x: number) => ({ x, y: 0, zoom: 1 });
const fn = (label: string, id = "root-1"): Part => ({ id, kind: "function", label });
const on = (label: string): Part => ({ id: "root-9", kind: "event", label: `on ${label}` });
const block = (id: string): Part => ({ id, kind: "block", label: "for", type: "forLoop" });
const kept = (): AllKept => ({
  a: { views: { main: at(1), "function greet": at(2), "event on x": at(3), "root-4": at(4) }, blocks: [block("root-4")] },
  b: { views: { main: at(5) }, blocks: [] },
});
const keys = (all: AllKept, id = "a") => Object.keys(all[id]?.views ?? {});

test("a function is known by its name, a block by its place", () => {
  assert.equal(keyOf(MAIN), "main");
  assert.equal(keyOf(fn("greet", "root-1")), keyOf(fn("greet", "root-7")));
  assert.equal(keyOf(block("root-4")), "root-4");
});

test("closing a block takes its view away, and only that", () => {
  assert.deepEqual(keys(setBlocks("a", [])(kept())), ["main", "function greet", "event on x"]);
  assert.deepEqual(setBlocks("a", [block("root-4")])(kept()), kept());
});

test("a function or an event that is gone from the script loses its view", () => {
  assert.deepEqual(keys(setParts("a", [MAIN, fn("greet")])(kept())), ["main", "function greet", "root-4"]);
  assert.deepEqual(keys(setParts("a", [MAIN])(kept())), ["main", "root-4"]);
});

test("a function that gets another name keeps its view", () => {
  const all = setParts("a", [MAIN, fn("gre"), on("x")], [MAIN, fn("greet"), on("x")])(kept());
  assert.deepEqual(all.a.views["function gre"], at(2));
  assert.equal(all.a.views["function greet"], undefined);
  // A function put in the place of another one is not that one.
  assert.deepEqual(keys(setParts("a", [MAIN, fn("other")], [MAIN, fn("greet"), on("x")])(kept())), ["main", "root-4"]);
});

test("two events of one name each keep their own view", () => {
  const [first, second] = [on("x"), on("x")];
  assert.equal(keyOf(first, 0), "event on x");
  assert.equal(keyOf(second, 1), "event 2 on x");
  assert.notEqual(keyOf(second, 1), keyOf(on("2 on x")));
  const both = setView("a", keyOf(second, 1), at(9))(kept());
  const views = (now: Part[], before?: Part[]) => setParts("a", now, before)(both).a.views;
  assert.deepEqual(views([MAIN, first, fn("greet"), second]), both.a.views);
  // One of them is gone: there is no second one.
  assert.deepEqual(views([MAIN, first, fn("greet")], [MAIN, first, fn("greet"), second]), kept().a.views);
  // Another name for the first or the second: each view stays with its event.
  const { "event on x": x, "event 2 on x": x2, ...others } = both.a.views;
  assert.deepEqual(views([MAIN, on("y"), fn("greet"), second], [MAIN, first, fn("greet"), second]), { ...others, "event on y": x, "event on x": x2 });
  assert.deepEqual(views([MAIN, first, fn("greet"), on("y")], [MAIN, first, fn("greet"), second]), { ...others, "event on x": x, "event on y": x2 });
  // The page in a second tab writes the same change after this one.
  const rename = setParts("a", [MAIN, on("y"), fn("greet"), second], [MAIN, first, fn("greet"), second]);
  assert.deepEqual(rename(rename(both)), rename(both));
});

test("what is kept of a deleted workflow goes, and an empty entry too", () => {
  assert.deepEqual(Object.keys(setWorkflows(new Set(["b", "c"]))(kept())), ["b"]);
  assert.deepEqual(Object.keys(setView("b", "main", null)(kept())), ["a"]);
});

test("a stored row that is not right is read as far as it is", () => {
  assert.deepEqual(readKept("{oops"), {});
  assert.deepEqual(readKept("[1]"), {});
  assert.deepEqual(readKept(JSON.stringify({ a: { views: { main: at(1), bad: { x: "1" } }, blocks: [{}, null] }, b: null })), { a: { views: { main: at(1) }, blocks: [] } });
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
  assert.deepEqual(readKept(stored), { b: { views: { main: at(2) }, blocks: [] } });
});
