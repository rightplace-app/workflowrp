import assert from "node:assert/strict";
import { test } from "node:test";
import { idOf, lines } from "../model/edit-testing.ts";
import { follow } from "../model/identity.ts";
import { listsOf, readScript } from "../model/read.ts";
import type { Place, Script } from "../model/types.ts";
import { nudgedTo } from "./drafts.ts";
import { hold, nextTo, orderOf } from "./places.ts";

const NONE = new Set<string>();
/** What stands above and below a place, in words. */
const around = (script: Script, place: Place | null): string => {
  if (!place) return "nowhere";
  const { list, up } = listsOf(script).get(place.list)!;
  const said = (index: number) => (list.items[index]?.type === "step" ? script.text.slice(list.items[index].text.from).split("\n")[0] : "-");
  return `${up ? `${script.text.slice(up.text.from).split("\n")[0]}: ` : ""}${said(place.at - 1)} | ${said(place.at)}`;
};

test("a place stays between its neighbours, whatever happens around them", () => {
  const before = readScript(lines("log 1", "log 2", "log 3"));
  const place = { list: "main", at: 2 };
  const held = (...text: string[]) => {
    const after = follow(before, readScript(lines(...text)));
    return around(after, hold(before, place, after));
  };
  assert.equal(held("log 0", "log 1", "log 2", "log 3"), "log 2 | log 3");
  assert.equal(held("log 1", "log 3"), "log 1 | log 3");
  assert.equal(held("log 1", "log 2"), "log 2 | -");
  assert.equal(held("if $a", "  log 1", "  log 2", "  log 3", "endif"), "if $a: log 2 | log 3");
  assert.equal(held("if $a", "  log 2", "endif", "log 3"), "- | log 3".replace("-", "if $a"));
});

test("a place in a block that is gone is where the block was", () => {
  const before = readScript(lines("log 1", "if $a", "  log 2", "endif", "log 3"));
  const block = listsOf(before).get("main")!.list.items[1];
  assert.ok(block.type === "step");
  const after = follow(before, readScript(lines("log 1", "log 3")));
  assert.equal(around(after, hold(before, { list: block.ways[0].list.id, at: 1 }, after)), "log 1 | log 3");
});

test("after deleting, the next step is chosen, else the one before, else the block, else the start", () => {
  const script = readScript(lines("log 1", "if $a", "  log 2", "endif", "log 3"));
  const id = (start: string) => idOf(script, start);
  assert.equal(nextTo(script, [id("log 1")]), id("if"));
  assert.equal(nextTo(script, [id("log 3")]), id("if"));
  assert.equal(nextTo(script, [id("log 2")]), id("if"));
  assert.equal(nextTo(script, [id("if"), id("log 2")]), id("log 3"));
  assert.equal(nextTo(script, [id("log 1"), id("if"), id("log 3")]), "main");
});

test("one line up or down goes past a step, into a block, through its ways, and out again", () => {
  const script = readScript(lines("log 1", "if $a", "  log 2", "else", "  log 3", "endif", "log 4"));
  const id = (start: string) => idOf(script, start);
  const go = (start: string, by: 1 | -1, folds: ReadonlySet<string> = NONE) => around(script, nudgedTo(script, [], [id(start)], by, folds));
  assert.equal(go("log 1", 1), "if $a: - | log 2");
  assert.equal(go("log 1", 1, new Set([id("if")])), "if $a | log 4", "past a folded block");
  assert.equal(go("log 2", 1), "if $a: - | log 3");
  assert.equal(go("log 3", 1), "if $a | log 4");
  assert.equal(go("log 4", -1), "if $a: log 3 | -");
  assert.equal(go("log 2", -1), "log 1 | if $a");
  assert.equal(go("log 1", -1), "nowhere");
});

test("the order of the keys is the order of reading, without what is folded away", () => {
  const script = readScript(lines("log 1", "if $a", "  log 2", "endif", "log 3"));
  const names = (folds: ReadonlySet<string>) => orderOf(script, "main", folds, []).length;
  assert.equal(names(NONE), 5);
  assert.equal(names(new Set([idOf(script, "if")])), 4);
});
