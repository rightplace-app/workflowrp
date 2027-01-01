/**
 * A step that asks a person, with the real program: `ROBINPATH_HOST` names one of version 0.2.0 or later. The
 * database is a real one, too. "RightPlace is closed" is a new page, a new program and the same database.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, test } from "node:test";
import { createKeeper, LEFT_LOOKS } from "./keeper.ts";
import type { Store, Waiting } from "./keeper.ts";
import { createRunner } from "./runner.ts";
import type { Asker, Runner } from "./runner.ts";
import type { ToolCall, ToolCaller, ToolSaid } from "./tools.ts";
import { readScript, walk } from "../../canvas/model/read.ts";
import type { Step } from "../../canvas/model/types.ts";
import { placeIn } from "./marks.ts";
import { placeOf, stepAt } from "./where.ts";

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
  /** As RightPlace has it: a call that is over is not made again. */
  const over = new Set<string>();
  const bell = {
    put: async ({ id, question }: Waiting) => void (over.has(`${id}-${question.askedAt}`) || rung.set(`${id}-${question.askedAt}`, question.text)),
    resolve: async (id: string, askedAt: number) => void (over.add(`${id}-${askedAt}`), rung.delete(`${id}-${askedAt}`)),
  };
  const time = { ahead: 0 };
  const keeper = () => createKeeper({ store, bell, now: () => Date.now() + time.ahead });
  const rows = () => (applied.size === 0 ? 0 : db.prepare("SELECT id, answer, answered_at FROM waiting").all().length);
  return { keeper, rung, fails, time, rows };
}

const record = (more: Partial<Waiting> = {}): Waiting => ({
  id: "r1", workflow: "w", script: "1", leftOut: { steps: 0, values: 0 }, startedAt: 1, seed: "0".repeat(16), past: [], open: { mark: "m", clock: [] }, question: { text: "Go?", detail: "", askedAt: 5 }, lines: [], hidden: 0, ...more,
});

test("one question is answered once, by whoever is first", async () => {
  const { keeper, rung, rows } = disk();
  const [one, two] = [keeper(), keeper()];
  await one.save(record());
  assert.deepEqual([...rung], [["r1-5", "Go?"]]);
  assert.deepEqual((await two.load()).open, [record()]);
  assert.deepEqual([await two.take("r1", { askedAt: 5 }, false), await one.take("r1", { askedAt: 5 }, true)], [true, false]);
  assert.equal(rung.size, 0);
  assert.deepEqual(await one.load(), { open: [], left: [] });
  // The next question of the same run: an answer to the one before does not count for it.
  await two.save(record({ question: { text: "And now?", detail: "", askedAt: 9 } }));
  assert.equal(await one.take("r1", { askedAt: 5 }, true), false);
  assert.equal(await one.take("r1", { askedAt: 9 }, true), true);
  await two.drop("r1");
  assert.equal(rows(), 0);
});

test("what was answered and left behind is taken up by one window, and not because the computer slept", async () => {
  const { keeper, time } = disk();
  await keeper().save(record());
  await keeper().take("r1", { askedAt: 5 }, true);
  const [one, two] = [keeper(), keeper()];
  // An hour of sleep is one look.
  time.ahead = 3_600_000;
  for (let look = 1; look < LEFT_LOOKS; look++) {
    assert.equal((await one.load()).left.length, 0);
    await two.load();
  }
  const [[mine], [theirs]] = [(await one.load()).left, (await two.load()).left];
  assert.deepEqual([mine.answer, mine.record.id], [true, "r1"]);
  assert.deepEqual([await mine.claim(), await theirs.claim()], [true, false]);
  // Who has it now has all the time again.
  assert.equal((await two.load()).left.length, 0);
});

test("a question is taken away only while it is this one", async () => {
  const { keeper, rows } = disk();
  await keeper().save(record());
  await keeper().drop("r1", 4);
  assert.equal(rows(), 1);
  await keeper().take("r1", { askedAt: 5 }, true);
  await keeper().drop("r1", 5);
  assert.equal(rows(), 1);
  await keeper().drop("r1");
  assert.equal(rows(), 0);
});

test("an answer, and the next turn, count only for the agent the question is with", async () => {
  const { keeper } = disk();
  const to = (agent: string, turn?: number) => record({ question: { text: "Ok?", detail: "", askedAt: 5, to: { agent, format: "text" as const, like: null, ...(turn ? { turn } : {}) } } });
  const [one, two] = [keeper(), keeper()];
  await one.save(to("Kai"));
  assert.deepEqual([await one.change(to("Mina", 1)), await two.change(to("Tom", 1))], [true, false]);
  assert.equal((await two.load()).open[0].question.to!.agent, "Mina");
  // The other window has what Kai said, and does not know of Mina.
  assert.equal(await two.take("r1", { askedAt: 5 }, "from Kai"), false);
  assert.equal(await one.take("r1", { askedAt: 5, turn: 1 }, "from Mina"), true);
  assert.equal(await one.change(to("Tom", 2)), false);
});

test("a run that takes long says so, and no other window takes it up; one that was left is taken up as soon as any", async () => {
  const { keeper } = disk();
  const [one, two] = [keeper(), keeper()];
  await one.save(record());
  await one.take("r1", { askedAt: 5 }, "d-1");
  for (let look = 1; look < 3 * LEFT_LOOKS; look++) {
    if (look % 6 === 0) await one.renew("r1");
    assert.equal((await two.load()).left.length, 0, `look ${look}`);
  }
  for (let look = 1; look < LEFT_LOOKS; look++) await two.load();
  const [mine] = (await two.load()).left;
  assert.equal(await mine.claim(), true);
  // Who had it before does not keep it from the one who has it now.
  await one.renew("r1");
  await two.renew("r1");
  assert.equal((await one.load()).left.length, 0);
});

const HOST = process.env.ROBINPATH_HOST;
const real = { skip: HOST ? false : "ROBINPATH_HOST is not set" };

const programs = new Set<ReturnType<typeof spawn>>();
// One that fails must not leave its program behind, or the tests never end.
afterEach(() => programs.forEach((program) => program.kill()));

/** RightPlace with the program in it. */
function rightplace() {
  const heard = new Set<(payload: unknown) => void>();
  const program = spawn(HOST!, ["--interface", "rp-script-host:1"]);
  programs.add(program);
  program.stdout.setEncoding("utf8").on("data", (chunk: string) => [...heard].forEach((hear) => hear({ key: "host", stream: "stdout", chunk })));
  const call = async (verb: string, params: Record<string, unknown>) => {
    if (verb === "sendToRunner") program.stdin.write(params.text as string);
    return { running: true, processKey: "p" };
  };
  const listen = async (hear: (payload: unknown) => void) => (heard.add(hear), () => void heard.delete(hear));
  const page = (keeper: ReturnType<typeof createKeeper>, asker?: Asker, confirmPerson?: () => Promise<unknown>, tools?: ToolCaller): Runner => createRunner({
    keeper,
    tools,
    confirmPerson,
    asker,
    call,
    listen,
  });
  return { page, call, listen, quit: () => program.kill() };
}

const until = async (what: string, is: () => boolean) => {
  for (let at = 0; at < 1_000; at++) {
    if (is()) return;
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.fail(`never: ${what}`);
};
const stateOf = (page: Runner) => page.get("w")?.state;
/** Answers the question as it is shown now. */
const answer = (page: Runner, yes: boolean) => page.answer("w", shownOf(page), yes);
const shownOf = (page: Runner) => ({ run: page.get("w")!.id, askedAt: page.get("w")!.question!.askedAt, turn: page.get("w")!.question!.to?.turn });
const linesOf = (page: Runner) => page.get("w")!.lines.map((line) => line.text);

const SCRIPT = [
  "$n = random.int 1 1000000000", "$at = time.timestamp", "log `begin $n $at`", "wait 1000",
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
  assert.deepEqual(await Promise.all([answer(after, true), answer(after, false)]), [true, false]);
  await until("it asks again", () => after.get("w")!.question?.text === "Delete?" && kept.rung.size === 1);
  assert.ok(Date.now() - from < 900, "it waited a second time");
  assert.deepEqual(linesOf(after), [begun, `sent ${n} ${at}`]);
  await until("it is kept", () => kept.rows() === 1);
  await answer(after, false);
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
  assert.equal(await answer(two, true), true);
  // Not heard of it yet, and too late.
  assert.equal(await answer(one, false), false);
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
    page.start("w", { text: 'approve "Go?"\n  wait 1000\n  log "went"\nendapprove' });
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
  await answer(page, true);
  page.close();
  assert.equal(kept.rows(), 1);
  const next = app.page(kept.keeper());
  await next.recall();
  assert.equal(next.get("w"), null);
  for (let look = 1; look < LEFT_LOOKS; look++) await next.recall();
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
  assert.equal(await answer(page, true), true);
  await until("it asks again", () => page.get("w")!.question?.text === "More?" && kept.rows() === 1);
  kept.fails.write = true;
  assert.equal(await answer(page, true), false);
  assert.equal(stateOf(page), "waiting");
  kept.fails.write = false;
  assert.equal(await answer(page, true), true);
  await until("it ends", () => stateOf(page) === "done");
  app.quit();
});

test("an answer counts only for the question that was seen, and only once it is written", real, async () => {
  const kept = disk();
  const app = rightplace();
  const page = app.page(kept.keeper());
  page.start("w", { text: 'approve "Look?"\nendapprove\napprove "Delete all?"\n  log "deleted"\nendapprove' });
  await until("it asks", () => stateOf(page) === "waiting");
  const first = shownOf(page);
  // At once, before the question is written.
  assert.equal(await page.answer("w", first, true), true);
  await until("it asks again", () => page.get("w")!.question?.text === "Delete all?");
  assert.equal(await page.answer("w", first, true), false);
  assert.equal(await page.answer("w", { ...shownOf(page), run: "x" }, true), false);
  assert.equal(stateOf(page), "waiting");
  assert.equal(await answer(page, false), true);
  await until("it ends", () => stateOf(page) === "done" && kept.rows() === 0);
  assert.deepEqual(linesOf(page), []);
  app.quit();
});

test("what was stopped, has ended, or belongs to a deleted workflow never goes on", real, async () => {
  const kept = disk();
  const app = rightplace();
  const page = app.page(kept.keeper());
  const ask = async () => {
    page.start("w", { text: 'approve "Go?"\n  wait 1000\n  log "went"\nendapprove' });
    await until("it asks", () => stateOf(page) === "waiting" && kept.rows() === 1);
  };
  // "Stop" while it goes on after the answer, and RightPlace is closed in the same moment.
  await ask();
  assert.equal(await answer(page, true), true);
  await until("it goes on", () => stateOf(page) === "running");
  page.stop("w");
  await until("it is gone at once", () => kept.rows() === 0);
  await until("it is stopped", () => stateOf(page) === "stopped");
  // It ended, and that could not be written.
  await ask();
  await answer(page, true);
  kept.fails.write = true;
  await until("it ends", () => stateOf(page) === "done");
  kept.fails.write = false;
  assert.equal(kept.rows(), 1);
  for (let look = 0; look <= LEFT_LOOKS; look++) await page.recall();
  await until("it is gone", () => kept.rows() === 0);
  assert.equal(stateOf(page), "done");
  // Deleted while no page was open.
  await ask();
  page.close();
  const next = app.page(kept.keeper());
  await next.recall(async () => "gone");
  assert.equal(next.waiting().length, 0);
  await until("it is gone", () => kept.rows() === 0 && kept.rung.size === 0);
  app.quit();
});

/** Agents by name: what each was asked, and what it said. */
function agents(...names: string[]) {
  const here = new Set(names);
  const asked: string[] = [];
  const said: Record<string, unknown> = {};
  const dropped: string[] = [];
  const asker: Asker = {
    ask: async (id, workflow, text, { agent, format, like }) => {
      if (!here.has(agent)) return "unknown_agent";
      asked.push(`${agent}: ${text} ${format} ${JSON.stringify(like)} ${id.length <= 64 && /^[\w-]+$/.test(id)} ${workflow}`);
      ids.push(id);
      return "sent";
    },
    answers: async (wanted) => Object.fromEntries(wanted.filter((id) => id in said).map((id) => [id, said[id]])),
    drop: async (id) => dropped.push(id),
  };
  const ids: string[] = [];
  return { asker, here, asked, said, ids, dropped };
}

test("a step asks an agent; closed and opened again, the run goes on with its answer", real, async () => {
  const kept = disk();
  const first = rightplace();
  const kai = agents("Kai");
  const before = first.page(kept.keeper(), kai.asker);
  const text = '$mail = "the bill"\nask "Read this: $mail" from "Kai" as json like {"sum": 1} into $a\nlog `$a.sum $a.from`\nif $a.sum == 3\n  log "number"\nendif';
  before.start("w", { text });
  await until("it is asked", () => kai.asked.length === 1 && before.get("w")!.reached === "sent" && kept.rows() === 1);
  assert.deepEqual(kai.asked, ['Kai: Read this: the bill json {"sum":1} true w']);
  // It is no matter for the person.
  assert.equal(kept.rung.size, 0);
  assert.equal(before.get("w")!.question!.to!.agent, "Kai");
  before.close();
  first.quit();
  kai.said[kai.ids[0]] = { sum: 3, from: "Ada" };
  const second = rightplace();
  const after = second.page(kept.keeper(), kai.asker);
  await after.recall();
  await until("it ends", () => stateOf(after) === "done");
  assert.deepEqual(linesOf(after), ["3 Ada", "number"]);
  await until("nothing is left", () => kept.rows() === 0);
  second.quit();
});

/** The example of `docs/examples/ask-then-approve.rp`, as the README tells it. */
test("what the agent said is shown in the approval, and only an approved answer goes on", real, async () => {
  const text = readFileSync(new URL("../../../docs/examples/ask-then-approve.rp", import.meta.url), "utf8");
  for (const [yes, last] of [[true, "Approved: 96"], [false, "Done"]] as const) {
    const kept = disk();
    const app = rightplace();
    const kai = agents("Kai");
    const page = app.page(kept.keeper(), kai.asker);
    page.start("w", { text });
    await until("Kai is asked", () => kai.asked.length === 1 && kept.rows() === 1);
    kai.said[kai.ids[0]] = { answer: 96, why: "12 times 8" };
    await until("the person is asked", () => page.get("w")!.question?.text === "Use this answer: 96?" && kept.rung.size === 1);
    assert.equal(page.get("w")!.question!.detail, "Kai says: 12 times 8");
    assert.equal(await answer(page, yes), true);
    await until("it ends", () => stateOf(page) === "done");
    assert.deepEqual(linesOf(page), ["Kai answered 96", ...(yes ? [last] : []), "Done"]);
    app.quit();
  }
});

test("a list comes back as a list, one step for each item", real, async () => {
  const kept = disk();
  const app = rightplace();
  const kai = agents("Kai");
  const page = app.page(kept.keeper(), kai.asker);
  page.start("w", { text: 'ask "Name two dishes" from "Kai" as json like ["a text"] into $dishes\nfor $dish in $dishes\n  log $dish\nendfor' });
  await until("Kai is asked", () => kai.asked.length === 1 && kept.rows() === 1);
  assert.deepEqual(kai.asked, ['Kai: Name two dishes json ["a text"] true w']);
  kai.said[kai.ids[0]] = ["Bibimbap", "Kimchi stew"];
  await until("it ends", () => stateOf(page) === "done");
  assert.deepEqual(linesOf(page), ["Bibimbap", "Kimchi stew"]);
  app.quit();
});

test("nobody is there: another one is asked", real, async () => {
  const kept = disk();
  const app = rightplace();
  const them = agents("Mina");
  const page = app.page(kept.keeper(), them.asker);
  const start = async () => {
    page.start("w", { text: 'ask "Ok?" from "Kai" into $a\nlog $a' });
    await until("it is not reached", () => page.get("w")?.reached === "unknown_agent" && kept.rows() === 1);
  };
  await start();
  them.here.add("Kai");
  await until("Kai is asked", () => them.asked.length === 1 && page.get("w")!.reached === "sent");
  await page.askOther("w", shownOf(page), "Mina");
  // Too late: it is Mina's question now.
  them.said[them.ids[0]] = "No";
  await until("Mina is asked", () => them.asked.length === 2 && page.get("w")!.reached === "sent");
  assert.deepEqual(them.dropped, [them.ids[0]]);
  them.here.delete("Kai");
  // Another window sees that it is Mina now, and does not go back to Kai.
  const other = app.page(kept.keeper(), them.asker);
  await other.recall();
  assert.equal(other.get("w")!.question!.to!.agent, "Mina");
  other.close();
  them.said[them.ids[1]] = "Yes";
  await until("it ends", () => stateOf(page) === "done");
  assert.deepEqual(linesOf(page), ["Yes"]);
  // Stopped: the question is taken back.
  await start();
  const count = them.dropped.length;
  page.stop("w");
  assert.equal(them.dropped.length, count + 1);
  // Without a name nobody can be asked, and the script goes on with an error it can catch.
  page.start("w", { text: 'ask "Ok?"' });
  await until("it ends", () => stateOf(page) === "failed");
  assert.match(linesOf(page)[0], /Nobody is chosen/);
  app.quit();
});

test("an agent that presses the buttons of the page approves nothing", real, async () => {
  const kept = disk();
  const app = rightplace();
  let isPerson = false;
  const page = app.page(kept.keeper(), undefined, async () => {
    if (!isPerson) throw new Error("PERSON_ONLY");
  });
  page.start("w", { text: 'approve "Go?"\n  log "went"\nendapprove' });
  await until("it asks", () => stateOf(page) === "waiting" && kept.rows() === 1);
  assert.equal(await answer(page, true), false);
  assert.equal(stateOf(page), "waiting");
  assert.match(linesOf(page)[0], /Only a person/);
  isPerson = true;
  assert.equal(await answer(page, true), true);
  await until("it ends", () => stateOf(page) === "done");
  assert.equal(linesOf(page).at(-1), "went");
  app.quit();
});

test("who pressed is asked at the press, not when the question is written at last", real, async () => {
  const kept = disk();
  const app = rightplace();
  let isPerson = false;
  let write = (): void => undefined;
  const keeper = kept.keeper();
  const { save } = keeper;
  keeper.save = async (one) => {
    await new Promise<void>((done) => (write = done));
    await save(one);
  };
  const page = app.page(keeper, undefined, async () => {
    if (!isPerson) throw new Error("PERSON_ONLY");
  });
  page.start("w", { text: 'approve "Go?"\n  log "went"\nendapprove' });
  await until("it asks", () => stateOf(page) === "waiting");
  const pressed = answer(page, true);
  // The person is back before it is written.
  isPerson = true;
  write();
  assert.equal(await pressed, false);
  assert.equal(stateOf(page), "waiting");
  app.quit();
});

/* ------------------------------------------------ where it is, and from there on */

const stepsOf = (text: string) => {
  const script = readScript(text);
  const steps: Step[] = [];
  for (const part of script.parts) walk(part, (step) => void steps.push(step));
  return { script, steps };
};

const ALL_KINDS = [
  "# é a note", "$list = [1, 2]", '@title "Ünter"', '@desc "x"', "for $a in $list", '  log "é"', '  log $a', "endfor", "if $list == 5", '  log "no"', "elseif true", '  @title "yes"', '  log "yes"', "else", '  log "never"', "endif",
  "repeat 2 with", "  $n = 3", "endwith", "do", "  $n = 4", "enddo", "do", "  nothing.like_this", "catch $error", '  log "caught"', "enddo", "def twice $x", "  $y = $x * 2", "  return $y", "enddef", "$six = twice 3", "5",
].join("\n");

test("the program begins at every kind of step that a run comes to", real, async () => {
  const { page: open, quit } = rightplace();
  const page = open(disk().keeper());
  const { script, steps } = stepsOf(ALL_KINDS);
  assert.deepEqual(script.problems, []);
  page.start("w", script);
  await until("it is done", () => stateOf(page) === "done");
  const missed: string[] = [];
  for (const step of steps) {
    const { line, column } = placeOf(script, step.id)!;
    assert.equal(stepAt(script, line, column), step.id);
    assert.equal(page.start("w", script, undefined, { from: step.id }), true);
    await until(`${step.kind} is over`, () => ["done", "failed", "refused"].includes(stateOf(page)!));
    if (page.get("w")!.problem) missed.push(`${script.text.slice(step.text.from, step.text.to).split("\n")[0]}: ${page.get("w")!.problem!.code}`);
  }
  assert.deepEqual(missed, ['log "no": from_not_reached', 'log "never": from_not_reached']);
  quit();
});

test("while it runs one sees where it is, and nothing of it when it is over", real, async () => {
  const { page: open, quit } = rightplace();
  const page = open(disk().keeper());
  const { script, steps } = stepsOf('log "a"\ndo\n  wait 400\nenddo\nlog "b"');
  page.start("w", script);
  await until("it waits", () => page.get("w")!.at?.line === 3);
  const place = placeIn(page.get("w"), script)!;
  assert.equal(place.step, steps[2].id);
  assert.equal(place.around.has(steps[1].id), true);
  assert.equal(placeIn(page.get("w"), readScript(`${script.text}\n`)), null);
  await until("it is done", () => stateOf(page) === "done");
  assert.equal(page.get("w")!.at, null);
  quit();
});

test("a run from the middle keeps what was answered before it, and asks what comes after", real, async () => {
  const { page: open, quit } = rightplace();
  const page = open(disk().keeper());
  const text = (last: string) => `approve "One?"\n  $one = 7\nendapprove\nlog "between"\napprove "Two?"\n  log \`${last} $one\`\nendapprove\nwait 1`;
  const first = stepsOf(text("old"));
  assert.equal(page.hasLast("w"), false);
  assert.equal(page.start("w", first.script, undefined, { from: first.steps[2].id }), false);
  page.start("w", first.script);
  await until("the first question", () => page.get("w")!.question?.text === "One?");
  assert.equal(placeIn(page.get("w"), first.script)!.isWaiting, true);
  assert.equal(page.hasLast("w"), false);
  await answer(page, true);
  await until("the second question", () => page.get("w")!.question?.text === "Two?");
  await answer(page, false);
  await until("it is done", () => stateOf(page) === "done");
  assert.deepEqual(linesOf(page), ["between"]);

  // The step after it was changed since.
  const next = stepsOf(text("new"));
  assert.equal(page.start("w", next.script, undefined, { from: next.steps[3].id }), true);
  await until("it asks only the second", () => page.get("w")!.question?.text === "Two?");
  assert.deepEqual(linesOf(page), []);
  await answer(page, true);
  await until("it is done again", () => stateOf(page) === "done");
  assert.deepEqual(linesOf(page), ["new 7"]);

  // And once more from what that one had come to, though a question before it is another one now.
  const other = stepsOf(text("new").replace("One?", "Another?"));
  assert.equal(page.start("w", other.script, undefined, { from: other.steps[2].id }), true);
  await until("it is refused", () => stateOf(page) === "refused");
  assert.equal(page.get("w")!.problem!.code, "from_not_kept");
  assert.equal(page.start("w", next.script, undefined, { from: next.steps[2].id }), true);
  await until("the second question is back", () => page.get("w")!.question?.text === "Two?");
  assert.deepEqual(linesOf(page), ["between"]);
  page.stop("w");
  quit();
});

test("an agent can not begin with what a person had approved", real, async () => {
  const { page: open, quit } = rightplace();
  let isPerson = true;
  const page = open(disk().keeper(), undefined, async () => {
    if (!isPerson) throw new Error("PERSON_ONLY");
  });
  const { script, steps } = stepsOf('log "a"\napprove "Go?"\n  log "deleted"\nendapprove');
  page.start("w", script);
  await until("the question", () => stateOf(page) === "waiting");
  await answer(page, true);
  await until("it is done", () => stateOf(page) === "done");
  isPerson = false;
  assert.equal(page.start("w", script, undefined, { from: steps[2].id }), true);
  await until("it is refused", () => stateOf(page) === "refused");
  assert.equal(page.get("w")!.problem!.code, "not_a_person");
  assert.deepEqual(linesOf(page), []);
  isPerson = true;
  page.start("w", script, undefined, { from: steps[2].id });
  await until("a person can", () => stateOf(page) === "done");
  assert.deepEqual(linesOf(page), ["deleted"]);
  quit();
});

test("a window that does not know a run leaves it alone, and only one that was deleted goes", real, async () => {
  const kept = disk();
  const app = rightplace();
  const page = app.page(kept.keeper());
  const widget = app.page(kept.keeper());
  page.start("w", { text: 'approve "Go?"\nendapprove' });
  await until("it is kept", () => kept.rows() === 1);
  await widget.recall(async () => "later");
  assert.deepEqual([widget.waiting().length, kept.rows()], [0, 1]);
  await page.recall();
  assert.deepEqual([stateOf(page), kept.rung.size], ["waiting", 1]);
  await widget.recall(async () => "gone");
  await until("it is gone", () => kept.rows() === 0);
  // Its call to the person ends with it, whoever made it.
  await page.recall();
  await until("nobody is called any more", () => kept.rung.size === 0);
  assert.equal(page.get("w"), null);
  app.quit();
});

test("a run that began is told to the history, however it ends", real, async () => {
  const kept = disk();
  const app = rightplace();
  const told: string[] = [];
  let isOff = false;
  const open = () => createRunner({
    keeper: kept.keeper(), onEnd: (run) => void told.push(`${run.state} ${run.problem?.code ?? ""}`.trim()),
    call: async (verb, params) => {
      if (isOff && verb === "startRunner") throw Object.assign(new Error("off"), { code: "X", details: { reason: "off" } });
      return app.call(verb, params);
    },
    listen: app.listen,
  });
  const page = open();
  page.start("w", { text: 'log "a"\napprove "Go?"\nendapprove' });
  await until("it asks", () => kept.rows() === 1);
  isOff = true;
  await answer(page, true);
  await until("it failed", () => stateOf(page) === "failed");
  assert.deepEqual([told, linesOf(page)], [["failed off"], ["a"]]);
  isOff = false;
  page.start("w", { text: "wait 5000" });
  await until("it runs", () => page.get("w")!.at?.line === 1);
  page.close();
  assert.deepEqual(told, ["failed off", "stopped"]);
  app.quit();
});

test("what can not be kept leaves no older question behind, with its answer", real, async () => {
  const kept = disk();
  const app = rightplace();
  const keeper = kept.keeper();
  const page = app.page(keeper);
  page.start("w", { text: 'approve "One?"\n  log "one"\nendapprove\napprove "Two?"\nendapprove' });
  await until("the first", () => kept.rows() === 1);
  const { save } = keeper;
  keeper.save = async () => Promise.reject(new Error("PERSON_ONLY"));
  await answer(page, true);
  await until("the second", () => page.get("w")!.question?.text === "Two?");
  await until("the first is gone", () => kept.rows() === 0);
  await page.recall();
  assert.equal(stateOf(page), "waiting");
  keeper.save = save;
  await answer(page, false);
  await until("it is done", () => stateOf(page) === "done");
  app.quit();
});

test("the place is found again in the same text, whatever ids it has, and a note does not hide a step", real, async () => {
  const { page: open, quit } = rightplace();
  const kept = disk();
  const page = open(kept.keeper());
  const { script, steps } = stepsOf('log "a"\n@desc "q"\n# note\n@title "t"\nlog "b"\napprove "Go?"\nendapprove');
  const other = { ...script, parts: script.parts.map((part) => ({ ...part })) };
  page.start("w", other);
  await until("it asks", () => kept.rows() === 1);
  assert.equal(placeIn(page.get("w"), script)!.step, steps[2].id);
  page.close();
  // Taken in by another page, and over with the answer: it can still be begun in the middle.
  const next = open(kept.keeper());
  await next.recall();
  await answer(next, false);
  await until("it is done", () => stateOf(next) === "done");
  assert.equal(next.start("w", script, undefined, { from: steps[1].id }), true);
  await until("it asks again", () => stateOf(next) === "waiting");
  assert.deepEqual(linesOf(next), ["b"]);
  next.stop("w");
  quit();
});

test("the next question of a run calls the person, too, whoever else has the page open", real, async () => {
  const kept = disk();
  const app = rightplace();
  const [page, widget] = [app.page(kept.keeper()), app.page(kept.keeper())];
  page.start("w", { text: 'approve "One?"\nendapprove\napprove "Two?"\nendapprove' });
  await until("the first", () => kept.rows() === 1);
  await widget.recall();
  assert.equal(widget.waiting().length, 1);
  await answer(page, true);
  await until("the second", () => page.get("w")!.question?.text === "Two?" && [...kept.rung.values()].includes("Two?"));
  await widget.recall();
  await widget.recall();
  assert.deepEqual([[...kept.rung.values()], widget.get("w")!.question!.text], [["Two?"], "Two?"]);
  await answer(widget, true);
  await until("it is done", () => stateOf(widget) === "done" && kept.rung.size === 0);
  await page.recall();
  assert.equal(page.get("w"), null);
  app.quit();
});

test("nobody goes on from an answered question when the next one could not be written, nor the old one taken away", real, async () => {
  const kept = disk();
  const app = rightplace();
  const page = app.page(kept.keeper());
  page.start("w", { text: 'approve "One?"\n  log "one"\nendapprove\napprove "Two?"\nendapprove' });
  await until("the first", () => kept.rows() === 1);
  const keeper = page.answer("w", shownOf(page), true);
  await keeper;
  kept.fails.write = true;
  await until("the second", () => page.get("w")!.question?.text === "Two?");
  await until("it says so", () => linesOf(page).some((line) => line.startsWith("This could not be saved")));
  assert.equal(kept.rows(), 1);
  kept.fails.write = false;
  await answer(page, true);
  await until("it is done", () => stateOf(page) === "done");
  for (let look = 0; look <= LEFT_LOOKS; look++) await page.recall();
  assert.deepEqual([stateOf(page), kept.rows()], ["done", 0]);
  app.quit();
});

test("a run that asks while it is looked for unknown ones stays in its page", real, async () => {
  const kept = disk();
  const app = rightplace();
  await kept.keeper().save(record({ id: "elsewhere", workflow: "other" }));
  const page = app.page(kept.keeper());
  page.start("w", { text: 'wait 100\napprove "Go?"\nendapprove' });
  await page.recall(async () => {
    await until("it asks meanwhile", () => kept.rows() === 2);
    return "later";
  });
  assert.equal(stateOf(page), "waiting");
  page.stop("w");
  app.quit();
});

/** The tools of RightPlace: `say` answers each call, and `seen` has them all. */
function applets(say: (call: ToolCall, ask: boolean) => ToolSaid | Promise<ToolSaid>) {
  const seen: { run: string; n: number; name: string; fields: unknown; ask: boolean }[] = [];
  const tools: ToolCaller = {
    nameOf: (id) => (id === "d-1" ? "Team docs" : null),
    call: async ({ id }, n, call, ask) => (seen.push({ run: id, n, name: call.name, fields: call.fields, ask }), say(call, ask)),
  };
  return { tools, seen };
}
const SAVE = "@rightplace/docs.createFromData";

test("what an agent wrote is saved with the tool of an Applet, where the person chose, also when RightPlace was closed meanwhile", real, async () => {
  const { keeper } = disk();
  const script = readScript([
    'ask "Material on bees" from "Kai" into $text',
    'approve "Save this document?" "$text" choose "docs" into $docs',
    `  ${SAVE} $docs {items: [{type: "text", value: $text, label: "Bees"}]} into $saved`,
    "  log `Saved as $saved.path`",
    "endapprove",
    'approve "And now, with $docs?"',
    '  log "end"',
    "endapprove",
  ].join("\n"));
  const kai: Asker = { ask: async () => "sent", answers: async (ids) => Object.fromEntries(ids.map((id) => [id, "# Bees"])), drop: async () => undefined };
  const { tools, seen } = applets(() => ({ state: "done", answer: { path: "Bees.md" } }));
  const one = rightplace();
  const first = one.page(keeper(), kai, undefined, tools);
  first.start("w", script);
  await until("the person is asked", () => stateOf(first) === "waiting" && !first.get("w")!.question!.to);
  assert.deepEqual([first.get("w")!.question!.choose, first.get("w")!.question!.detail], ["docs", "# Bees"]);
  assert.equal(seen.length, 0);
  first.close();
  one.quit();

  const two = rightplace();
  const second = two.page(keeper(), kai, undefined, tools);
  await second.recall();
  assert.equal(second.get("w")!.question!.choose, "docs");
  await second.answer("w", shownOf(second), "d-1");
  await until("the next question", () => second.get("w")?.question?.text === "And now, with Team docs?");
  assert.deepEqual(linesOf(second), ["Saved as Bees.md"]);
  await answer(second, true);
  await until("the end", () => stateOf(second) === "done");
  assert.deepEqual(linesOf(second), ["Saved as Bees.md", "end"]);
  // Once, although the script was begun anew after each answer.
  assert.deepEqual(seen.map(({ n, name, fields, ask }) => ({ n, name, fields, ask })), [{ n: 2, name: SAVE, ask: true, fields: { items: [{ type: "text", value: "# Bees", label: "Bees" }], resourceId: "d-1" } }]);
  second.close();
  two.quit();
});

test("RightPlace asks for a tool once, and the run waits for that; a no is an error the script can catch", real, async () => {
  const { keeper } = disk();
  const script = readScript(`do\n  ${SAVE} "d-1" {items: [1]} into $saved\n  log $saved.path\ncatch $e\n  log $e\nenddo`);
  for (const isAllowed of [true, false]) {
    let looks = 0;
    const { tools, seen } = applets((_, ask) => (ask || ++looks < 2 ? { state: "waiting" } : isAllowed ? { state: "done", answer: { path: "a.md" } } : { state: "refused" }));
    const app = rightplace();
    const page = app.page(keeper(), undefined, undefined, tools);
    page.start("w", script);
    await until("it says that RightPlace asks", () => page.get("w")?.tool?.asks === true);
    assert.equal(stateOf(page), "running");
    await until("the end", () => stateOf(page) === "done");
    assert.deepEqual(seen.map(({ n, ask }) => [n, ask]), [[0, true], [0, false], [0, false]]);
    assert.equal(linesOf(page)[0], isAllowed ? "a.md" : `${SAVE}: You did not allow this tool for this workflow`);
    assert.equal(page.get("w")!.tool ?? null, null);
    page.close();
    app.quit();
  }
});

test("what a tool says when it fails ends the run there, a large answer is told, and Stop says what may still happen", real, async () => {
  const { keeper } = disk();
  const app = rightplace();
  let say: () => ToolSaid | Promise<ToolSaid> = () => { throw Object.assign(new Error("That file name can't be used"), { code: "TOOL_FAILED" }); };
  const { tools } = applets(() => say());
  const page = app.page(keeper(), undefined, undefined, tools);
  const script = readScript(`log 1\n${SAVE} "d-1" {items: [1]} into $saved\nlog $saved`);
  page.start("w", script);
  await until("it failed", () => stateOf(page) === "failed");
  assert.deepEqual([page.get("w")!.problem!.line, page.get("w")!.problem!.message], [2, `${SAVE}: That file name can't be used`]);

  say = () => ({ state: "done", answer: null, tooLarge: true });
  page.start("w", script);
  await until("the end", () => stateOf(page) === "done");
  assert.match(linesOf(page)[1], /too large/);

  say = () => new Promise(() => undefined);
  page.start("w", script);
  await until("it works", () => Boolean(page.get("w")?.tool));
  page.stop("w");
  await until("stopped", () => stateOf(page) === "stopped");
  assert.match(linesOf(page).at(-1)!, /may still finish/);

  assert.equal(page.get("w")!.tool, null);

  // Stopped while RightPlace asks: the question is not shown any more.
  say = () => ({ state: "waiting" });
  page.start("w", script);
  await until("RightPlace asks", () => page.get("w")?.tool?.asks === true);
  page.stop("w");
  await until("stopped", () => stateOf(page) === "stopped");
  assert.equal(page.get("w")!.tool, null);

  // Stopped right before the tool: nothing is called.
  say = () => assert.fail("nothing is called after Stop");
  page.start("w", readScript(`wait 300\n${SAVE} "d-1" {items: [1]}`));
  await until("it runs", () => stateOf(page) === "running");
  page.stop("w");
  await until("stopped", () => stateOf(page) === "stopped");

  // A step without its Resource reaches no tool.
  say = () => assert.fail("nothing is called");
  page.start("w", readScript(`${SAVE} $nothing {items: [1]}`.replace("$nothing", "null")));
  await until("it failed", () => stateOf(page) === "failed");
  page.close();
  app.quit();
});
