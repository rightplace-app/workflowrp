import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readScript } from "../canvas/model/read.ts";
import { createHistory, endOfLog } from "./run/history.ts";
import { createKeeper } from "./run/keeper.ts";
import type { Store, Waiting } from "./run/keeper.ts";
import type { Run } from "./run/types.ts";
import { fieldsFor, ownOf, readKey, runKey, titled, typedOf, valueOf, valueWords, wantedOf, withKind, withTitles, wrongWith } from "./saved-runs.ts";
import type { TypedValue } from "./saved-runs.ts";

test("a workflow says which values it needs, and which it gives itself", () => {
  const script = readScript("$count = 3\nlog $topic\nfor $a in $list\n  log `$a of $topic`\nendfor\nlog $count\ndef f $x\n  log $inner\nenddef\nf $args");
  assert.deepEqual(wantedOf(script), ["topic", "list"]);
  assert.deepEqual(wantedOf(readScript('$a = 1\napprove "In $docs for $5, $a?" "`$n` words"\nendapprove\nask "What of $topic?" from "Kai" into $b\nlog "$plain"\nlog $b')), ["docs", "n", "topic"]);
  assert.deepEqual([...ownOf(script)].includes("count"), true);
});

test("what is typed becomes a value of its kind, or says why not", () => {
  const one = (kind: TypedValue["kind"], text: string, name = "a"): TypedValue => ({ name, kind, text });
  for (const typed of [one("text", ""), one("text", "é $"), one("number", "-2.5"), one("yesno", "no"), one("resource", "res-1"), one("other", '["a",1]')]) {
    assert.equal(wrongWith(typed, [typed]), "");
    assert.deepEqual(typedOf(valueOf(typed)), typed);
  }
  for (const typed of [one("number", ""), one("number", "3 days"), one("resource", ""), one("other", "[a"), one("other", "null"), one("text", "x", ""), one("text", "x", "1a"), one("text", "x", "a b")]) assert.notEqual(wrongWith(typed, [typed]), "", JSON.stringify(typed));
  assert.match(wrongWith(one("text", "x"), [one("text", "x"), one("number", "1")]), /twice/);
  assert.deepEqual([withKind(one("text", "5"), "number").text, withKind(one("text", "5"), "resource").text, withKind(one("text", "5"), "yesno").text], ["5", "", "yes"]);
  assert.deepEqual(fieldsFor(["b", "a"], [one("number", "1"), one("text", "z", "z")]).map(({ name, kind, text }) => `${name} ${kind} ${text}`), ["b text ", "a number 1", "z text z"]);
  assert.equal(valueWords({ name: "a", kind: "resource", value: "r" }, (id) => (id === "r" ? "Docs" : null)), "Docs");
  const docs = titled([{ name: "a", kind: "resource", value: "d1" }, { name: "b", kind: "text", value: "d1" }], () => "Docs");
  assert.deepEqual([withTitles("Save in d1?", docs), withTitles("Save in d1?", docs.slice(1)), valueWords(docs[0], () => null)], ["Save in Docs?", "Save in d1?", "Docs"]);
  assert.deepEqual([readKey(runKey("w", "s")), readKey("w")], [{ workflow: "w", saved: "s" }, { workflow: "w", saved: null }]);
});

const RUST = readFileSync(new URL("../../backend/src/saved.rs", import.meta.url), "utf8");

/** The database as the backend keeps it. It refuses what the backend refuses. */
function store(): Store {
  const db = new DatabaseSync(":memory:");
  for (const [, sql] of RUST.matchAll(/^ {4}\("\d+", "(CREATE .*)"\),$/gm)) db.exec(sql);
  const known = new Set([...RUST.slice(RUST.indexOf("const STATEMENTS")).matchAll(/^ {4}"(.*)",$/gm)].map(([, sql]) => sql));
  assert.equal(known.size, 13);
  const check = (sql: string) => assert.ok(known.has(sql), `the backend refuses: ${sql}`);
  return {
    query: async <T>(sql: string, params: unknown[] = []) => (check(sql), db.prepare(sql).all(...(params as string[])) as T[]),
    execute: async (sql, params = []) => (check(sql), Number(db.prepare(sql).run(...(params as string[])).changes)),
    migrate: async () => undefined,
  };
}

const run = (id: string, saved: string, endedAt: number, more: Partial<Run> = {}): Run => ({
  id, workflow: runKey("w", saved), state: "done", script: "1", leftOut: { steps: 0, values: 0 }, startedAt: endedAt - 5, endedAt, lines: [{ number: 1, kind: "log", text: id, isCut: false }], hidden: 0, result: null, problem: null, values: [{ name: "a", kind: "text", value: "x" }], by: "page", ...more,
});

test("the history keeps the last hundred of each saved run, with their logs", async () => {
  const history = createHistory(store());
  for (let at = 1; at <= 103; at++) await history.add(run(`r${at}`, "one", at));
  await history.add(run("other", "two", 50));
  await history.add(run("editor", "x", 60, { workflow: "w" }));
  await history.add(run("no", "one", 999, { state: "refused" }));
  const all = await history.of("one");
  assert.deepEqual([all.length, all[0].id, all.at(-1)!.id, "lines" in all[0], all[0].values], [100, "r103", "r4", false, [{ name: "a", kind: "text", value: "x" }]]);
  assert.equal((await history.whole("r103"))!.lines[0].text, "r103");
  assert.deepEqual([...(await history.last())].map(([saved, one]) => `${saved} ${one.id}`).sort(), ["one r103", "two other"]);
  await history.forget("one");
  assert.deepEqual([(await history.of("one")).length, (await history.of("two")).length], [0, 1]);
  assert.equal(await history.whole("r103"), null);
});

test("of a long log its end is kept", () => {
  const lines = Array.from({ length: 1_000 }, (_, at) => ({ number: at + 1, kind: "log" as const, text: "x".repeat(at === 900 ? 99_990 : 1), isCut: false }));
  assert.deepEqual([endOfLog({ lines: lines.slice(0, 800), hidden: 7 }).lines.length, endOfLog({ lines: lines.slice(0, 800), hidden: 7 }).hidden], [300, 507]);
  assert.equal(endOfLog({ lines, hidden: 0 }).lines[0].number, 902 - 0);
});

test("a run that waits is kept with the same statements", async () => {
  const keeper = createKeeper({ store: store(), bell: null });
  const record: Waiting = { id: "r", workflow: "w#s", script: "1", leftOut: { steps: 0, values: 0 }, startedAt: 1, seed: "0", past: [], open: { mark: "m", clock: [] }, question: { text: "Go?", detail: "", askedAt: 5, to: { agent: "Kai", format: "text", like: null } }, lines: [], hidden: 0, values: [], by: "widget" };
  await keeper.save(record);
  keeper.ring([record]);
  assert.equal(await keeper.change({ ...record, question: { ...record.question, to: { ...record.question.to!, turn: 1 } } }), true);
  assert.equal(await keeper.take("r", { askedAt: 5, turn: 1 }, "x"), true);
  for (let look = 0; look < 15; look++) await keeper.load();
  assert.equal(await (await keeper.load()).left[0].claim(), true);
  await keeper.drop("r", 5);
  await keeper.drop("r");
  assert.deepEqual(await keeper.load(), { open: [], left: [] });
});
