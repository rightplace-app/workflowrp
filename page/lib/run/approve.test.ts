/**
 * A step that asks a person, with the real program: `ROBINPATH_HOST` names one of version 0.2.0 or later. The
 * database is a real one, too. "RightPlace is closed" is a new page, a new program and the same database.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createKeeper, LEFT_MS } from "./keeper.ts";
import type { Store, Waiting } from "./keeper.ts";
import { createRunner } from "./runner.ts";
import type { Runner } from "./runner.ts";

function disk() {
  const db = new DatabaseSync(":memory:");
  const applied = new Set<string>();
  const rung = new Map<string, string>();
  const fails = { write: false };
  const store: Store = {
    query: async <T>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as string[])) as T[],
    execute: async (sql, params = []) => {
      if (fails.write) throw new Error("disk full");
      return Number(db.prepare(sql).run(...(params as string[])).changes);
    },
    migrate: async (migrations) => {
      for (const { id, sql } of migrations) if (!applied.has(id)) applied.add(id), db.exec(sql);
    },
  };
  const bell = { put: async ({ id, question }: Waiting) => void rung.set(id, question.text), resolve: async (id: string) => void rung.delete(id) };
  const time = { ahead: 0 };
  const keeper = () => createKeeper({ store, bell, now: () => Date.now() + time.ahead });
  const rows = () => db.prepare("SELECT id, answer, answered_at FROM waiting").all().length;
  return { keeper, rung, fails, time, rows };
}

const record = (more: Partial<Waiting> = {}): Waiting => ({
  id: "r1", workflow: "w", script: "1", leftOut: { steps: 0, values: 0 }, startedAt: 1, seed: "0".repeat(16), past: [], open: { mark: "m", clock: [] }, question: { text: "Go?", detail: "", askedAt: 5 }, lines: [], hidden: 0, ...more,
});

test("one question is answered once, by whoever is first", async () => {
  const { keeper, rung, rows } = disk();
  const [one, two] = [keeper(), keeper()];
  await one.save(record());
  assert.deepEqual([...rung], [["r1", "Go?"]]);
  assert.deepEqual((await two.load()).open, [record()]);
  assert.deepEqual([await two.take("r1", 5, false), await one.take("r1", 5, true)], [true, false]);
  assert.equal(rung.size, 0);
  assert.deepEqual(await one.load(), { open: [], left: [] });
  // The next question of the same run: an answer to the one before does not count for it.
  await two.save(record({ question: { text: "And now?", detail: "", askedAt: 9 } }));
  assert.equal(await one.take("r1", 5, true), false);
  assert.equal(await one.take("r1", 9, true), true);
  await two.drop("r1");
  assert.equal(rows(), 0);
});

test("what was answered and left behind is taken up by one window", async () => {
  const { keeper, time } = disk();
  await keeper().save(record());
  await keeper().take("r1", 5, true);
  assert.equal((await keeper().load()).left.length, 0);
  time.ahead = LEFT_MS + 10;
  const [[one], [two]] = [(await keeper().load()).left, (await keeper().load()).left];
  assert.deepEqual([one.yes, one.record.id], [true, "r1"]);
  assert.deepEqual([await one.claim(), await two.claim()], [true, false]);
});

const HOST = process.env.ROBINPATH_HOST;
const real = { skip: HOST ? false : "ROBINPATH_HOST is not set" };

/** RightPlace with the program in it. */
function rightplace() {
  const heard = new Set<(payload: unknown) => void>();
  const program = spawn(HOST!, ["--interface", "rp-script-host:1"]);
  program.stdout.setEncoding("utf8").on("data", (chunk: string) => [...heard].forEach((hear) => hear({ key: "host", stream: "stdout", chunk })));
  const page = (keeper: ReturnType<typeof createKeeper>): Runner => createRunner({
    keeper,
    call: async (verb, params) => {
      if (verb === "sendToRunner") program.stdin.write(params.text as string);
      return { running: true, processKey: "p" };
    },
    listen: async (hear) => (heard.add(hear), () => void heard.delete(hear)),
  });
  return { page, quit: () => program.kill() };
}

const until = async (what: string, is: () => boolean) => {
  for (let at = 0; at < 1_000; at++) {
    if (is()) return;
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.fail(`never: ${what}`);
};
const stateOf = (page: Runner) => page.get("w")?.state;
const linesOf = (page: Runner) => page.get("w")!.lines.map((line) => line.text);

const SCRIPT = [
  "$n = random.int 1 1000000000", "$at = time.timestamp", "log `begin $n $at`", "wait 1",
  'approve "Send $n?" "to Ada"', "  log `sent $n $at`", "endapprove",
  'approve "Delete?"', '  log "deleted"', "endapprove", 'log "end"',
].join("\n");

test("RightPlace is closed while a run waits; opened again, it goes on with the answer", real, async () => {
  const kept = disk();
  const first = rightplace();
  const before = first.page(kept.keeper());
  before.start("w", { text: SCRIPT });
  await until("it asks", () => stateOf(before) === "waiting" && kept.rows() === 1);
  const [begun] = linesOf(before);
  const [, n, at] = begun.split(" ");
  assert.deepEqual([before.get("w")!.question!.text, before.get("w")!.question!.detail], [`Send ${n}?`, "to Ada"]);
  assert.deepEqual([...kept.rung.values()], [`Send ${n}?`]);
  // It can not be begun a second time over the one that waits.
  assert.equal(before.start("w", { text: "1" }), false);
  before.close();
  first.quit();

  const second = rightplace();
  const after = second.page(kept.keeper());
  await after.recall();
  assert.deepEqual([after.waiting().length, stateOf(after), linesOf(after)], [1, "waiting", [begun]]);
  const from = Date.now();
  // A press on both buttons: the first one counts.
  assert.deepEqual(await Promise.all([after.answer("w", true), after.answer("w", false)]), [true, false]);
  await until("it asks again", () => after.get("w")!.question?.text === "Delete?" && kept.rung.size === 1);
  assert.ok(Date.now() - from < 900, "it waited a second time");
  assert.deepEqual(linesOf(after), [begun, `sent ${n} ${at}`]);
  await until("it is kept", () => kept.rows() === 1);
  await after.answer("w", false);
  await until("it ends", () => stateOf(after) === "done");
  assert.deepEqual(linesOf(after), [begun, `sent ${n} ${at}`, "end"]);
  await until("nothing is left", () => kept.rows() === 0 && kept.rung.size === 0);
  after.close();
  second.quit();
});

test("two windows: the other one sees the question, and that it was answered", real, async () => {
  const kept = disk();
  const app = rightplace();
  const [one, two] = [app.page(kept.keeper()), app.page(kept.keeper())];
  one.start("w", { text: 'approve "Go?"\nendapprove\nlog "after"' });
  await until("it asks", () => stateOf(one) === "waiting" && kept.rows() === 1);
  await two.recall();
  assert.equal(two.waiting().length, 1);
  assert.equal(await two.answer("w", true), true);
  // Not heard of it yet, and too late.
  assert.equal(await one.answer("w", false), false);
  assert.equal(one.get("w"), null);
  await until("it ends", () => stateOf(two) === "done");
  assert.deepEqual(linesOf(two), ["after"]);
  app.quit();
});

test("stopped, deleted, or closed right after the answer", real, async () => {
  const kept = disk();
  const app = rightplace();
  const page = app.page(kept.keeper());
  const ask = async () => {
    page.start("w", { text: 'approve "Go?"\n  wait 1\n  log "went"\nendapprove' });
    await until("it asks", () => stateOf(page) === "waiting" && kept.rows() === 1);
  };
  await ask();
  page.stop("w");
  assert.deepEqual([stateOf(page), page.waiting().length], ["stopped", 0]);
  await until("it is gone", () => kept.rows() === 0 && kept.rung.size === 0);
  await ask();
  page.forget("w");
  await until("it is gone", () => kept.rows() === 0 && kept.rung.size === 0);
  await ask();
  await page.answer("w", true);
  page.close();
  assert.equal(kept.rows(), 1);
  const next = app.page(kept.keeper());
  await next.recall();
  assert.equal(next.get("w"), null);
  kept.time.ahead = LEFT_MS + 10;
  await next.recall();
  await until("it ends", () => stateOf(next) === "done");
  assert.deepEqual(linesOf(next), ["went"]);
  await until("nothing is left", () => kept.rows() === 0);
  app.quit();
});

test("what can not be saved is said, and can still be answered; an answer that can not be saved does nothing", real, async () => {
  const kept = disk();
  const app = rightplace();
  const page = app.page(kept.keeper());
  await page.recall();
  kept.fails.write = true;
  page.start("w", { text: 'approve "Go?"\n  log "went"\nendapprove\napprove "More?"\nendapprove' });
  await until("it is said", () => stateOf(page) === "waiting" && linesOf(page).length === 1);
  assert.match(linesOf(page)[0], /could not be saved/);
  kept.fails.write = false;
  assert.equal(await page.answer("w", true), true);
  await until("it asks again", () => page.get("w")!.question?.text === "More?" && kept.rows() === 1);
  kept.fails.write = true;
  assert.equal(await page.answer("w", true), false);
  assert.equal(stateOf(page), "waiting");
  kept.fails.write = false;
  assert.equal(await page.answer("w", true), true);
  await until("it ends", () => stateOf(page) === "done");
  app.quit();
});
