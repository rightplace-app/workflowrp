import assert from "node:assert/strict";
import { test } from "node:test";
import { lines, SAMPLE } from "../model/edit-testing.ts";
import { follow, thingsOf } from "../model/identity.ts";
import { readScript } from "../model/read.ts";
import { added, back, EMPTY, forgotten, memoOf, on, recall, waitingAfter } from "./history.ts";
import type { Entry, Moment } from "./history.ts";
import type { Unsaved } from "./types.ts";

const moment = (text: string): Moment => ({ memo: memoOf(readScript(text)), part: "main", chosen: [], unfinished: [], unsaved: [] });
const entry = (before: string, after: string, by: Entry["by"] = "canvas"): Entry => ({ label: `${before.length} to ${after.length}`, by, before: moment(before), after: moment(after) });

test("a script comes back with the same ids, also those it got from an earlier one", () => {
  const first = readScript(SAMPLE);
  const second = follow(first, readScript(`log "new"\n${SAMPLE}`));
  const again = recall(memoOf(second));
  assert.equal(again.text, second.text);
  assert.deepEqual(thingsOf(again).map((one) => [one.id, one.lines.from]), thingsOf(second).map((one) => [one.id, one.lines.from]));
});

test("letters typed in the code at one place are one entry, at two places two", () => {
  const [a, b, c] = ["log 1\nlog 2\n", "log 12\nlog 2\n", "log 123\nlog 2\n"];
  const typed = added(added(EMPTY, entry(a, b, "code")), entry(b, c, "code"));
  assert.equal(typed.past.length, 1);
  assert.deepEqual([typed.past[0].before.memo.text, typed.past[0].after.memo.text], [a, c]);
  assert.equal(added(typed, entry(c, "log 123\nlog 25\n", "code")).past.length, 2);
});

test("each line typed in the code is taken back on its own, and letters that are gone again leave nothing", () => {
  const texts = ["log 1\n", "log 1\nl\n", "log 1\nlo\n", "log 1\nlo\n\n", "log 1\nlo\nx\n"];
  let all = EMPTY;
  for (const [index, text] of texts.slice(1).entries()) all = added(all, entry(texts[index], text, "code"));
  assert.deepEqual(all.past.map((one) => one.after.memo.text), ["log 1\nlo\n", "log 1\nlo\nx\n"]);
  const typed = added(added(EMPTY, entry("log 1\n", "log 12\n", "code")), entry("log 12\n", "log 1\n", "code"));
  assert.deepEqual(typed, EMPTY);
});

test("an edit on the canvas in between ends the entry of somebody else", () => {
  let all = added(EMPTY, entry("log 1\n", "log 2\n", "elsewhere"));
  all = added(all, entry("log 2\n", "log 3\n", "elsewhere"));
  assert.equal(all.past.length, 1);
  all = added(all, entry("log 3\n", "log 4\n"));
  all = added(all, entry("log 4\n", "log 5\n", "elsewhere"));
  assert.equal(all.past.length, 3);
});

test("back and on, and a new thing drops what could be done again", () => {
  const all = added(added(EMPTY, entry("log 1\n", "log 2\n")), entry("log 2\n", "log 3\n"));
  const one = back(all)!;
  assert.equal(one.entry.before.memo.text, "log 2\n");
  assert.equal(on(one.history)!.entry.after.memo.text, "log 3\n");
  assert.deepEqual(added(one.history, entry("log 2\n", "log 9\n")).future, []);
  assert.equal(back(EMPTY), null);
  assert.equal(on(EMPTY), null);
});

test("the list has an end: the oldest entry goes first", () => {
  let all = EMPTY;
  for (let index = 0; index < 230; index++) all = added(all, entry(lines(`log ${index}`), lines(`log ${index + 1}`)));
  assert.equal(all.past.length, 200);
  assert.equal(all.past[199].after.memo.text, "log 230\n");
});

test("an entry changes only what it is about: what came or went since without one is left alone", () => {
  const go = (from: string, to: string, now: string) => waitingAfter([...from], [...to], [...now], (one) => one, (one) => one).join("");
  assert.equal(go("ab", "a", "ab"), "a", "what the entry brought goes");
  assert.equal(go("a", "ab", "a"), "ab", "what the entry took comes back");
  assert.equal(go("a", "a", "ax"), "ax", "what was restored since stays");
  assert.equal(go("ab", "ab", "b"), "b", "what was put right since does not come back");
});

test("a text that was put right leaves the history, and an entry that was only about it goes", () => {
  const text: Unsaved = { at: { step: "s1", key: "arg:0" }, text: "[4", why: "", was: "3", statement: "", id: "t1" };
  const [plain, waits] = [moment("log 1\n"), { ...moment("log 1\n"), unsaved: [text] }];
  const all = added(added(EMPTY, { label: "What was typed", by: "canvas", before: plain, after: waits }), { label: "Changed", by: "canvas", before: waits, after: { ...moment("log 2\n"), unsaved: [text] } });
  const clean = forgotten(all, (one) => one.id === "t1");
  assert.deepEqual(clean.past.map((one) => [one.label, one.before.unsaved, one.after.unsaved]), [["Changed", [], []]]);
});

test("a change made elsewhere is an entry of its own when something came to wait in between", () => {
  const text: Unsaved = { at: { step: "s1", key: "arg:0" }, text: "[4", why: "", was: "3", statement: "" };
  const first = entry("log 1\n", "log 2\n", "elsewhere");
  const second = { ...entry("log 2\n", "log 3\n", "elsewhere"), before: { ...moment("log 2\n"), unsaved: [text] } };
  assert.equal(added(added(EMPTY, first), second).past.length, 2);
});
