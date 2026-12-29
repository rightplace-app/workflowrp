import assert from "node:assert/strict";
import { test } from "node:test";
import { draftAt } from "../layout/layout-testing.ts";
import { idOf, lines, read } from "../model/edit-testing.ts";
import { remove } from "../model/edit.ts";
import { follow } from "../model/identity.ts";
import { heldAfterMove, heldBetween, inOrder, nudgedTo, placeAbove, placeBelow, putAmong } from "./drafts.ts";

const script = read(lines("log 1", "log 2", "log 3", "log 4"));
const id = (start: string) => idOf(script, start);
/** Two wait above "log 2", one above "log 3". */
const some = [draftAt("a", "log", "main", 1), draftAt("b", "log", "main", 1), draftAt("c", "log", "main", 2)];
const names = (all: readonly { id: string }[]) => all.map((one) => one.id).join(" ");
const NONE = new Set<string>();

test("between two steps that are not finished there is a place, and above the first one and below the last", () => {
  assert.deepEqual(placeBelow(script, some, id("log 1")), { list: "main", at: 1, before: "a" });
  assert.deepEqual(placeAbove(script, some, "a"), { list: "main", at: 1, before: "a" });
  assert.deepEqual(placeBelow(script, some, "a"), { list: "main", at: 1, before: "b" });
  assert.deepEqual(placeBelow(script, some, "b"), { list: "main", at: 1 });
  assert.deepEqual(placeAbove(script, some, id("log 2")), { list: "main", at: 1 });
});

test("a new one goes above the one it was put above, else below all at its place", () => {
  const one = draftAt("x", "log", "main", 1);
  assert.equal(names(putAmong(some, [one], "a")), "x a b c");
  assert.equal(names(putAmong(some, [one], "b")), "a x b c");
  assert.equal(names(putAmong(some, [one])), "a b x c");
  assert.equal(names(putAmong(some, [some[0]], "b")), "a b c", "it stands there already");
  assert.equal(names(putAmong(some, [some[1]], "a")), "b a c");
});

test("two that come to one place keep the order one saw", () => {
  const late = [some[2], some[0]];
  assert.equal(names(inOrder(late)), "a c");
  assert.equal(inOrder(some), some, "nothing to do is no change");
});

test("a key goes past one unfinished step at a time, also with a step of the script", () => {
  const go = (ids: string[], by: 1 | -1) => nudgedTo(script, some, ids, by, NONE);
  assert.deepEqual(go(["a"], 1), { list: "main", at: 1 });
  assert.deepEqual(go(["b"], -1), { list: "main", at: 1, before: "a" });
  assert.deepEqual(go(["b"], 1), { list: "main", at: 2, before: "c" });
  assert.deepEqual(go(["a"], -1), { list: "main", at: 0 });
  assert.deepEqual(go([id("log 1")], 1), { list: "main", at: 1, before: "b" });
  assert.deepEqual(go([id("log 2")], -1), { list: "main", at: 1, before: "b" });
  assert.deepEqual(go([id("log 4")], 1), null);
});

test("a block that waits round steps holds what is put between them, and lets go of what is taken out", () => {
  const draft = draftAt("if", "if", "main", 0, [id("log 1"), id("log 2"), id("log 3")]);
  const order = (...starts: string[]) => {
    const text = lines(...starts);
    const after = read(text);
    const ids = new Map(after.parts[0].list.items.map((item, index) => [item.id, id(starts[index])]));
    return { ...after, parts: after.parts.map((part) => ({ ...part, list: { ...part.list, items: part.list.items.map((item) => ({ ...item, id: ids.get(item.id)! })) } })) } as typeof script;
  };
  const held = (after: typeof script, at: number, moved: string) => heldAfterMove(script, after, { list: "main", at }, [id(moved)], draft);
  assert.deepEqual(held(order("log 1", "log 4", "log 2", "log 3"), 1, "log 4"), [id("log 1"), id("log 4"), id("log 2"), id("log 3")]);
  assert.deepEqual(held(order("log 1", "log 3", "log 4", "log 2"), 4, "log 2"), [id("log 1"), id("log 3")]);
  assert.deepEqual(held(order("log 2", "log 1", "log 3", "log 4"), 0, "log 2"), [id("log 1"), id("log 3")]);
  const edit = remove(script, [id("log 2")]);
  assert.ok(edit.ok);
  const after = follow(script, read(edit.text), edit);
  assert.deepEqual(heldBetween(script, after, draft.around), [id("log 1"), id("log 3")]);
});
