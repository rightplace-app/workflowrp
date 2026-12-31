import assert from "node:assert/strict";
import { test } from "node:test";
import { readScript, stepsOf } from "../../canvas/model/read.ts";
import { TEXT_MAX_BYTES } from "./frames.ts";
import { createRunner } from "./runner.ts";
import type { Runner, Verb } from "./runner.ts";
import type { Run } from "./types.ts";

/** Lets everything happen that waits for no clock. */
const settle = async () => {
  for (let at = 0; at < 5; at++) await new Promise((done) => setImmediate(done));
};

/** RightPlace, the program and the clock, in as far as a page meets them. What the program does, the test says. */
function world() {
  let now = 1_000_000;
  let timers: { at: number; run: () => void }[] = [];
  const clock = {
    now: () => now,
    after: (ms: number, run: () => void) => void timers.push({ at: now + ms, run }),
  };
  /** What pages wrote and the program has read. */
  // The questions whether it is heard are not among them.
  const sent: { t: string; run: string; script?: string; call?: number; timeoutMs?: number; err?: { code: string; message: string } }[] = [];
  const calls: Verb[] = [];
  const heard = new Set<(payload: unknown) => void>();
  /** `copies`: how often RightPlace hands out each piece. */
  const program = { running: false, processKey: "p1" as string | null, answers: true, copies: 1 };
  const say = (...frames: object[]) => emit(frames.map((frame) => `${JSON.stringify(frame)}\n`).join(""));
  const emit = (chunk: string) => {
    for (let at = 0; at < program.copies; at++) for (const hear of [...heard]) hear({ key: "host", stream: "stdout", chunk });
  };
  const methods: Record<Verb, (params: Record<string, unknown>) => unknown> = {
    startRunner: () => {
      program.running = true;
      return { ...program };
    },
    sendToRunner: ({ text }) => {
      assert.ok(new TextEncoder().encode(text as string).length <= TEXT_MAX_BYTES && (text as string).endsWith("\n"));
      for (const line of (text as string).split("\n").slice(0, -1)) {
        const { seed, ...frame } = JSON.parse(line) as (typeof sent)[number] & { seed?: string };
        if (frame.t === "run") assert.match(seed!, /^[0-9a-f]{16}$/);
        const isQuestion = frame.t === "cancel" && frame.run.includes("-none-");
        if (!isQuestion) sent.push(frame);
        // The program knows no run with this name, and says so at once.
        else if (program.answers) say({ t: "error", code: "unknown_run", message: "x", run: frame.run });
      }
      return { written: 1 };
    },
    runnerStatus: () => ({ ...program }),
    stopRunner: () => {
      program.running = false;
      return { stopped: true };
    },
  };
  const page = (options: Partial<Parameters<typeof createRunner>[0]> = {}): Runner => createRunner({
    clock,
    draw: (tell) => clock.after(16, tell),
    call: async (verb, params) => {
      calls.push(verb);
      return methods[verb](params);
    },
    listen: async (hear) => {
      heard.add(hear);
      return () => void heard.delete(hear);
    },
    ...options,
  });
  const pass = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      await settle();
      const next = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((timer) => timer !== next);
      now = Math.max(now, next.at);
      next.run();
    }
    now = until;
  };
  /** The Mac sleeps: the clock goes on, and nothing else. */
  const sleep = (ms: number) => {
    now += ms;
    timers = timers.map((timer) => ({ ...timer, at: timer.at + ms }));
  };
  const runs = () => sent.filter((frame) => frame.t === "run");
  return { page, methods, program, sent, calls, heard, say, emit, pass, sleep, runs, clock };
}

const script = (text: string) => readScript(text);
const seen = (run: Run | null) => run && { state: run.state, code: run.problem?.code, lines: run.lines.map((line) => line.text) };
const done = (run: string, ok: unknown = null, type = "null") => ({ t: "done", run, ok, type });
const failed = (run: string, code: string, message = "x", line = 0, column = 0) => ({ t: "done", run, err: { code, message, line, column } });
const log = (run: string, text: string) => ({ t: "log", run, level: "log", text });

/** A page with one workflow that runs. */
async function going(text = "log 1\n", options: Parameters<ReturnType<typeof world>["page"]>[0] = {}) {
  const w = world();
  const page = w.page(options);
  assert.equal(page.start("w", script(text)), true);
  await settle();
  assert.equal(page.get("w")!.state, "running");
  return { ...w, page, id: w.runs()[0].run };
}

test("a run: listen, start, send, and what comes back", async () => {
  const w = world();
  const order: string[] = [];
  const page = w.page({
    listen: async (hear) => {
      await settle();
      order.push("listening");
      w.heard.add(hear);
      return () => undefined;
    },
    call: async (verb, params) => {
      order.push(verb);
      return w.methods[verb](params);
    },
  });
  assert.equal(page.get("w"), null);
  assert.equal(page.start("w", script("log 1\n5"), { steps: 2, values: 1 }), true);
  assert.equal(page.get("w")!.state, "starting");
  await settle();
  await settle();
  // The first line only asks whether the page hears the program.
  assert.deepEqual(order, ["listening", "startRunner", "sendToRunner", "sendToRunner"]);
  const [run] = w.runs();
  assert.deepEqual(w.sent, [{ t: "run", run: run.run, script: "log 1\n5", timeoutMs: 60_000, trace: true }]);
  assert.equal(page.get("w")!.state, "running");
  w.say(log(run.run, "1"));
  await w.pass(2_100);
  assert.deepEqual(seen(page.get("w")), { state: "running", code: undefined, lines: ["1"] });
  w.say(done(run.run, 5, "int"));
  const over = page.get("w")!;
  assert.deepEqual([over.state, over.result, over.leftOut, over.script, over.endedAt! - over.startedAt], ["done", { type: "int", text: "5", isCut: false }, { steps: 2, values: 1 }, "log 1\n5", 2_100]);
  assert.equal(page.get("w"), over);
});

test("each run has a name of its own, and no other page can guess it", async () => {
  const w = world();
  const [one, two] = [w.page(), w.page()];
  one.start("w", script("log 1"));
  two.start("w", script("log 2"));
  await settle();
  const [a, b] = w.runs().map((frame) => frame.run);
  assert.match(a, /^[0-9a-f]{16}-1$/);
  assert.notEqual(a, b);
  w.say(log(a, "of one"), log(b, "of two"), { t: "call", run: a, call: 1, name: "file.read", args: [] }, done(b));
  await w.pass(20);
  assert.deepEqual([seen(one.get("w")), seen(two.get("w"))], [
    { state: "running", code: undefined, lines: ["of one", "file.read is not available when a workflow runs here yet"] },
    { state: "done", code: undefined, lines: ["of two"] },
  ]);
  // Only the page it belongs to answers.
  assert.equal(w.sent.filter((frame) => frame.t === "reply").length, 1);
  w.say(done(a));
  one.start("w", script("log 1"));
  await settle();
  assert.notEqual(w.runs()[2].run, a);
});

test("an error is brought to its step; without a place, or a step there, it stands alone", async () => {
  const text = 'log "한국어"\nif true\n  log "é"\n  nosuch 1\nendif\n';
  const w = await going(text);
  w.say(failed(w.id, "script_error", "Unknown command: nosuch", 4, 3));
  const run = w.page.get("w")!;
  assert.equal(run.state, "failed");
  const inner = stepsOf(stepsOf(script(text).parts[0].list)[1].ways[0].list)[1];
  assert.deepEqual(run.problem, { code: "script_error", message: "Unknown command: nosuch", line: 4, column: 3, step: inner.id });
  for (const [line, column] of [[0, 0], [9, 1]]) {
    w.page.start("w", script(text));
    await settle();
    w.say(failed(w.runs().at(-1)!.run, "script_error", "x", line, column));
    assert.equal(w.page.get("w")!.problem!.step, null);
  }
});

test("a call is answered at once, and stands in the log", async () => {
  const w = await going('file.read "a"');
  w.say({ t: "call", run: w.id, call: 7, name: "file.read", args: ["a"] });
  await w.pass(20);
  const message = "file.read is not available when a workflow runs here yet";
  assert.deepEqual(w.sent.at(-1), { t: "reply", call: 7, err: { code: "not_available", message } });
  assert.deepEqual(w.page.get("w")!.lines, [{ number: 1, kind: "warning", text: message, isCut: false }]);
});

test("an answer that can not be written is tried again; then the run is ended, and does not wait out its time", async () => {
  const w = await going('file.read "a"');
  const { sendToRunner } = w.methods;
  const call = () => w.say({ t: "call", run: w.id, call: 7, name: "file.read", args: ["a"] });
  w.methods.sendToRunner = () => { throw { code: "RUNNER_FAILED", message: "x" }; };
  call();
  await w.pass(400);
  w.methods.sendToRunner = sendToRunner;
  await w.pass(400);
  assert.deepEqual(w.sent.slice(1).map(({ t, call }) => [t, call]), [["reply", 7]]);
  assert.equal(w.page.get("w")!.state, "running");

  w.methods.sendToRunner = (params) => {
    if ((params.text as string).includes("reply")) throw { code: "RUNNER_FAILED", message: "x" };
    return sendToRunner(params);
  };
  call();
  await w.pass(1_500);
  const name = "file.read is not available when a workflow runs here yet";
  assert.deepEqual(seen(w.page.get("w")), { state: "failed", code: "unreachable", lines: [name, name] });
  assert.deepEqual(w.sent.at(-1), { t: "cancel", run: w.id });
  w.say(failed(w.id, "cancelled"));
  assert.equal(w.page.get("w")!.problem!.code, "unreachable");
});

test("every piece of the output counts once, however often RightPlace hands it out", async () => {
  for (const copies of [2, 3]) {
    const w = world();
    w.program.copies = copies;
    // The page begins to hear in the middle of a line of another window.
    const page = w.page({ listen: async (hear) => (w.heard.add(hear), w.emit('{"t":"log","run":"x'), () => undefined) });
    page.start("w", script("log 1"));
    await w.pass(600);
    assert.equal(page.get("w")!.state, "running");
    const { run } = w.runs()[0];
    w.say(log(run, "first"));
    for (let at = 0; at < 3; at++) w.say(log(run, "same"));
    w.say({ t: "call", run, call: 1, name: "a.b", args: [] });
    w.emit('{"t":"log","ru');
    w.emit(`n":"${run}","text":"in two pieces"}\n`);
    w.say(done(run, 5, "int"));
    assert.deepEqual(seen(page.get("w")), { state: "done", code: undefined, lines: ["first", "same", "same", "same", "a.b is not available when a workflow runs here yet", "in two pieces"] });
    await settle();
    assert.equal(w.sent.filter((frame) => frame.t === "reply").length, 1);
  }
});

test("a page that hears nothing of the program sends no run, and does not end the program of the others", async () => {
  const w = world();
  const ears: ((payload: unknown) => void)[] = [];
  let isDeaf = true;
  const page = w.page({ listen: async (hear) => {
    ears.push(hear);
    if (!isDeaf) w.heard.add(hear);
    return () => void w.heard.delete(hear);
  } });
  page.start("w", script("log 1"));
  await w.pass(9_000);
  assert.deepEqual([page.get("w")!.state, w.runs().length], ["starting", 0]);
  await w.pass(1_500);
  assert.deepEqual(seen(page.get("w")), { state: "refused", code: "not_heard", lines: [] });
  await w.pass(100_000);
  assert.ok(!w.calls.includes("stopRunner"));
  // The next press listens anew.
  isDeaf = false;
  page.start("w", script("log 1"));
  await settle();
  assert.deepEqual([page.get("w")!.state, ears.length, w.heard.size], ["running", 2, 1]);
});

test("a program that takes long to begin is waited for", async () => {
  const w = world();
  w.program.answers = false;
  const page = w.page();
  page.start("w", script("log 1"));
  await w.pass(4_000);
  assert.equal(page.get("w")!.state, "starting");
  w.program.answers = true;
  await w.pass(600);
  assert.equal(page.get("w")!.state, "running");
  // The time of the run begins with the run.
  assert.ok(w.clock.now() - page.get("w")!.startedAt < 600);
});

test("what does not begin was refused and did not fail", async () => {
  for (const code of ["syntax_error", "busy"]) {
    const w = await going("log 1\nset $a as 1 +");
    w.say(failed(w.id, code, "Unexpected token: EOF at line 2", 2, 14));
    const run = w.page.get("w")!;
    assert.deepEqual([run.state, run.problem!.code, run.problem!.line, run.problem!.step !== null], ["refused", code, 2, true]);
  }
});

test("a hundred thousand lines are told once for each picture of the screen", async () => {
  const w = await going();
  let told = 0;
  w.page.subscribe(() => void told++);
  for (let at = 0; at < 100; at++) w.emit(Array.from({ length: 1_000 }, (_, line) => `${JSON.stringify(log(w.id, `line ${at * 1_000 + line + 1}`))}\n`).join(""));
  const before = w.page.get("w");
  assert.deepEqual([told, before!.lines.length], [0, 0]);
  await w.pass(20);
  assert.equal(told, 1);
  const run = w.page.get("w")!;
  assert.deepEqual([run.lines.length, run.hidden, run.lines.at(-1)!.text], [2_000, 98_000, "line 100000"]);
  w.say(log(w.id, "last"), done(w.id));
  assert.equal(told, 2);
  assert.equal(w.page.get("w")!.lines.at(-1)!.text, "last");
  await w.pass(100);
  assert.equal(told, 2);
});

test("its end can come before the answer to the line that started it", async () => {
  const w = world();
  const page = w.page({
    call: async (verb, params) => {
      const answer = w.methods[verb](params);
      if (verb !== "sendToRunner" || w.runs().length === 0) return answer;
      w.say(log(w.runs()[0].run, "1"), done(w.runs()[0].run));
      await settle();
      return answer;
    },
  });
  page.start("w", script("log 1"));
  await settle();
  await settle();
  assert.deepEqual(seen(page.get("w")), { state: "done", code: undefined, lines: ["1"] });
});

test("one workflow runs once at a time", async () => {
  const w = world();
  const page = w.page();
  assert.deepEqual([page.start("w", script("log 1")), page.start("w", script("log 1"))], [true, false]);
  await settle();
  assert.equal(page.start("w", script("log 1")), false);
  assert.equal(w.runs().length, 1);
});

test("stop asks the program to end the run, once, and says so when it has", async () => {
  const w = await going("loop");
  w.page.stop("w");
  w.page.stop("w");
  assert.equal(w.page.get("w")!.state, "stopping");
  assert.equal(w.page.start("w", script("log 1")), false);
  await settle();
  assert.deepEqual(w.sent.slice(1), [{ t: "cancel", run: w.id }]);
  w.say(log(w.id, "still here"), failed(w.id, "cancelled"));
  assert.deepEqual(seen(w.page.get("w")), { state: "stopped", code: undefined, lines: ["still here"] });
  w.page.stop("w");
  w.page.stop("another");
  await w.pass(200_000);
  assert.equal(w.sent.length, 2);
  assert.ok(!w.calls.includes("stopRunner"));
});

test("a run that was over before the stop came to it is told as it ended", async () => {
  const w = await going();
  w.page.stop("w");
  w.say(done(w.id, 5, "int"));
  assert.equal(w.page.get("w")!.state, "done");
});

test("stop before the run was sent: it is never sent", async () => {
  const w = world();
  let answer = () => undefined as void;
  const page = w.page({
    call: async (verb, params) => {
      if (verb === "startRunner") await new Promise<void>((go) => (answer = go));
      return w.methods[verb](params);
    },
  });
  page.start("w", script("log 1"));
  await settle();
  page.stop("w");
  assert.equal(page.get("w")!.state, "stopped");
  // And the next one can begin meanwhile.
  assert.equal(page.start("w", script("log 2")), true);
  const first = answer;
  await settle();
  first();
  answer();
  await settle();
  assert.deepEqual(w.runs().map((frame) => frame.script), ["log 2"]);
});

test("stop while the run is being sent: the program gets it after the run", async () => {
  const w = world();
  let answer = () => undefined as void;
  const page = w.page({
    call: async (verb, params) => {
      if (verb === "sendToRunner" && (params.text as string).includes('"t":"run"')) await new Promise<void>((go) => (answer = go));
      return w.methods[verb](params);
    },
  });
  page.start("w", script("log 1"));
  await settle();
  page.stop("w");
  await settle();
  assert.deepEqual([page.get("w")!.state, w.sent.length], ["stopping", 0]);
  answer();
  await settle();
  assert.deepEqual(w.sent.map((frame) => frame.t), ["run", "cancel"]);
  w.say(failed(w.sent[0].run, "cancelled"));
  assert.equal(page.get("w")!.state, "stopped");
});

test("two workflows at once do not mix", async () => {
  const w = world();
  const page = w.page();
  page.start("a", script("log 1"));
  page.start("b", script("log 2"));
  await settle();
  const [a, b] = w.runs().map((frame) => frame.run);
  w.say(log(b, "b"), log(a, "a"));
  page.stop("a");
  w.say(failed(a, "cancelled"), done(b, true, "bool"));
  assert.deepEqual([seen(page.get("a")), seen(page.get("b"))], [{ state: "stopped", code: undefined, lines: ["a"] }, { state: "done", code: undefined, lines: ["b"] }]);
});

test("what is written at once stays under the ceiling, and in its order", async () => {
  const w = world();
  const page = w.page();
  const names = ["a", "b", "c", "d"];
  // Two of them do not fit into one call; the methods above would refuse it.
  for (const name of names) page.start(name, script(`#${name.repeat(25_000)}`));
  await settle();
  assert.deepEqual(w.runs().map((frame) => frame.script![1]), names);
  assert.deepEqual(names.map((name) => page.get(name)!.state), ["running", "running", "running", "running"]);
  // One of them asked whether the page hears the program.
  assert.equal(w.calls.filter((verb) => verb === "sendToRunner").length, 4);
});

test("the program ends in the middle of a run", async () => {
  const w = await going();
  w.say(log(w.id, "1"));
  w.program.running = false;
  await w.pass(3_100);
  assert.equal(w.page.get("w")!.state, "running"); // What it wrote before may still be on its way.
  await w.pass(1_100);
  assert.deepEqual(seen(w.page.get("w")), { state: "failed", code: "program_ended", lines: ["1"] });
  w.emit('{"t":"log","run":"');
  // A new one begins with a line of its own.
  w.page.start("w", script("log 2"));
  await settle();
  w.say({ t: "ready" }, log(w.runs()[1].run, "2"), done(w.runs()[1].run));
  assert.deepEqual(seen(w.page.get("w")), { state: "done", code: undefined, lines: ["2"] });
});

test("the last lines of a program that ended are waited for while they come", async () => {
  const w = await going();
  w.program.running = false;
  await w.pass(3_100);
  for (let at = 1; at <= 5; at++) {
    w.say(log(w.id, `${at}`));
    await w.pass(700);
  }
  assert.equal(w.page.get("w")!.state, "running");
  await w.pass(2_000);
  assert.deepEqual(seen(w.page.get("w")), { state: "failed", code: "program_ended", lines: ["1", "2", "3", "4", "5"] });
});

test("another window started the program again: our run went with the one before", async () => {
  const w = await going();
  w.program.processKey = "p2";
  await w.pass(4_200);
  assert.equal(w.page.get("w")!.problem!.code, "program_ended");
});

test("an end that comes after we gave up is the one that counts", async () => {
  const w = await going();
  w.program.running = false;
  await w.pass(4_200);
  assert.equal(w.page.get("w")!.state, "failed");
  w.say(done(w.id, 1, "int"));
  assert.deepEqual(seen(w.page.get("w")), { state: "done", code: undefined, lines: [] });
  w.say(failed(w.id, "script_error"));
  assert.equal(w.page.get("w")!.state, "done");
});

test("a program that is ended cancels its runs, which nobody here asked for", async () => {
  const w = await going();
  w.say(failed(w.id, "cancelled"));
  assert.deepEqual(seen(w.page.get("w")), { state: "failed", code: "program_ended", lines: [] });
});

test("a look at the program every three seconds, and none when nothing runs", async () => {
  const w = await going();
  await w.pass(9_500);
  assert.equal(w.calls.filter((verb) => verb === "runnerStatus").length, 3);
  w.say(done(w.id));
  await w.pass(100_000);
  assert.equal(w.calls.filter((verb) => verb === "runnerStatus").length, 3);
});

test("a look that fails says nothing about the program", async () => {
  const w = await going("log 1", {});
  const { runnerStatus } = w.methods;
  w.methods.runnerStatus = () => { throw new Error("busy"); };
  await w.pass(10_000);
  assert.equal(w.page.get("w")!.state, "running");
  w.methods.runnerStatus = runnerStatus;
  w.say(done(w.id));
  assert.equal(w.page.get("w")!.state, "done");
});

test("the program may not start: the reason, and the next press asks again", async () => {
  for (const [thrown, code, message] of [
    [{ error: { code: "RUNNER_UNAVAILABLE", message: "sidecar_unavailable: absent", details: { reason: "absent" } } }, "absent", "sidecar_unavailable: absent"],
    [Object.assign(new Error("sidecar_unavailable: not_listed"), { code: "RUNNER_UNAVAILABLE", details: { reason: "not_listed" } }), "not_listed", "sidecar_unavailable: not_listed"],
    [{ code: "RUNNER_UNAVAILABLE", message: "it did not start", details: { reason: null } }, "not_started", "it did not start"],
    [Object.assign(new Error("denied"), { code: "METHOD_PERMISSION_DENIED", details: { required: "Applet policy: ScopeDenied" } }), "no_permission", "denied"],
    [{ error: { code: "METHOD_PERMISSION_DENIED", message: "denied", details: { required: "workflow:run" } } }, "no_permission", "denied"],
    // Switched off by hand: there is no permission to give.
    [{ code: "METHOD_PERMISSION_DENIED", message: "denied", details: { required: "Applet policy: MethodDisabled" } }, "not_started", "denied"],
    ["no", "not_started", "no"],
    [undefined, "not_started", ""],
  ] as const) {
    const w = world();
    const page = w.page();
    const { startRunner } = w.methods;
    w.methods.startRunner = () => { throw thrown; };
    page.start("w", script("log 1"));
    await settle();
    assert.deepEqual([page.get("w")!.state, page.get("w")!.problem], ["refused", { code, message, line: 0, column: 0, step: null }]);
    await w.pass(100_000);
    assert.deepEqual(w.calls, ["startRunner"]);
    w.methods.startRunner = startRunner;
    assert.equal(page.start("w", script("log 1")), true);
    await settle();
    assert.equal(page.get("w")!.state, "running");
  }
});

test("one that is just ending is waited for, but not for ever", async () => {
  const w = world();
  const page = w.page();
  const { startRunner } = w.methods;
  w.methods.startRunner = () => ({ running: false, processKey: "p0" });
  page.start("w", script("log 1"));
  await w.pass(3_000);
  assert.deepEqual([page.get("w")!.state, w.sent.length], ["starting", 0]);
  w.methods.startRunner = startRunner;
  await w.pass(300);
  assert.equal(page.get("w")!.state, "running");
  w.say(done(w.runs()[0].run));
  w.methods.startRunner = () => ({ running: false, processKey: "p0" });
  page.start("w", script("log 1"));
  await w.pass(10_000);
  assert.deepEqual(seen(page.get("w")), { state: "refused", code: "not_started", lines: [] });
});

test("the program ends between its start and the run: it is started once more", async () => {
  const w = world();
  const page = w.page();
  const { sendToRunner } = w.methods;
  w.methods.sendToRunner = () => { throw { code: "RUNNER_GONE", message: "x" }; };
  page.start("w", script("log 1"));
  await settle();
  w.methods.sendToRunner = sendToRunner;
  await w.pass(400);
  assert.deepEqual([page.get("w")!.state, w.runs().length], ["running", 1]);
});

test("the line can not be written: nothing runs, also when it arrived after all", async () => {
  const w = world();
  const page = w.page();
  const { sendToRunner } = w.methods;
  w.methods.sendToRunner = (params) => {
    sendToRunner(params);
    if (w.runs().length === 0) return {};
    w.methods.sendToRunner = sendToRunner;
    throw { error: { code: "RUNNER_FAILED", message: "deadline" } };
  };
  page.start("w", script("log 1"));
  await settle();
  assert.deepEqual([seen(page.get("w")), page.get("w")!.problem!.message], [{ state: "refused", code: "not_started", lines: [] }, "deadline"]);
  assert.deepEqual(w.sent.map((frame) => frame.t), ["run", "cancel"]);
  w.say(failed(w.sent[0].run, "cancelled"));
  assert.equal(page.get("w")!.state, "refused");
});

test("no events, no run; the next press listens again", async () => {
  const w = world();
  let isBroken = true;
  const page = w.page({
    listen: async (hear) => {
      if (isBroken) throw new Error("no events");
      w.heard.add(hear);
      return () => undefined;
    },
  });
  page.start("w", script("log 1"));
  await settle();
  assert.deepEqual([page.get("w")!.state, page.get("w")!.problem!.message, w.calls.length], ["refused", "no events", 0]);
  isBroken = false;
  page.start("w", script("log 1"));
  await settle();
  assert.equal(page.get("w")!.state, "running");
});

test("a script that is too long is not sent, in bytes and with its line around it", async () => {
  const w = world();
  const page = w.page();
  page.start("w", script("#".repeat(59_800)));
  await settle();
  assert.equal(page.get("w")!.state, "running");
  for (const [workflow, text] of [["a", "#".repeat(60_000)], ["b", "# " + "한".repeat(20_000)], ["c", "#\n".repeat(20_001)]]) {
    page.start(workflow, script(text));
    assert.deepEqual(seen(page.get(workflow)), { state: "refused", code: "too_long", lines: [] });
  }
  await settle();
  assert.equal(w.runs().length, 1);
});

test("a program that does not answer any more is ended after a stop", async () => {
  const w = await going("loop");
  w.page.start("other", script("log 1"));
  await settle();
  w.program.answers = false;
  w.page.stop("w");
  await w.pass(7_900);
  assert.equal(w.page.get("w")!.state, "stopping");
  assert.ok(!w.calls.includes("stopRunner"));
  await w.pass(200);
  assert.ok(w.calls.includes("stopRunner"));
  assert.deepEqual([seen(w.page.get("w")), seen(w.page.get("other"))], [{ state: "stopped", code: undefined, lines: [] }, { state: "failed", code: "no_answer", lines: [] }]);
});

test("a program that answers is not ended, however long a stop takes", async () => {
  const w = await going("loop");
  w.page.stop("w");
  await w.pass(30_000);
  assert.equal(w.page.get("w")!.state, "stopping");
  w.say({ t: "error", code: "unknown_run", message: "x", run: w.id });
  await w.pass(5_000);
  assert.equal(w.page.get("w")!.state, "stopped");
  assert.ok(!w.calls.includes("stopRunner"));
});

test("a run whose end never comes is ended here after its time", async () => {
  const w = await going("loop", { timeoutMs: 10_000 });
  await w.pass(14_900);
  assert.equal(w.sent.length, 1);
  await w.pass(200);
  assert.deepEqual(w.sent[1], { t: "cancel", run: w.id });
  w.say(failed(w.id, "cancelled"));
  assert.deepEqual(seen(w.page.get("w")), { state: "failed", code: "timeout", lines: [] });
});

test("while the Mac sleeps, the time of a run stands still", async () => {
  const w = await going();
  await w.pass(10_000);
  w.sleep(3_600_000);
  await w.pass(20_000);
  assert.equal(w.page.get("w")!.state, "running");
  assert.equal(w.sent.length, 1);
});

test("a page that is closed ends its runs and hears nothing more", async () => {
  const w = await going("loop");
  let told = 0;
  w.page.subscribe(() => void told++);
  w.page.start("b", script("loop"));
  await settle();
  told = 0;
  w.page.close();
  w.page.close();
  await settle();
  assert.deepEqual(w.sent.slice(2).map(({ t, run }) => [t, run]), w.runs().map(({ run }) => ["cancel", run]));
  assert.equal(w.heard.size, 0);
  assert.equal(w.page.start("w", script("log 1")), false);
  told = 0;
  await w.pass(300_000);
  assert.equal(told, 0);
  assert.equal(w.sent.length, 4);
  assert.ok(!w.calls.includes("stopRunner"));
});

test("a page that is only hidden goes on", async () => {
  // Without pictures of the screen the log is told all the same: here nothing calls `requestAnimationFrame`.
  const w = await going("log 1", { draw: undefined });
  w.say(log(w.id, "1"));
  await new Promise((done) => setTimeout(done, 250));
  assert.deepEqual(w.page.get("w")!.lines.map((line) => line.text), ["1"]);
});

test("a listener that comes late sees the run as it is, and one that left hears nothing", async () => {
  const w = await going();
  w.say(log(w.id, "1"));
  await w.pass(20);
  let told = 0;
  const off = w.page.subscribe(() => void told++);
  assert.deepEqual(w.page.get("w")!.lines.map((line) => line.text), ["1"]);
  w.say(log(w.id, "2"));
  await w.pass(20);
  assert.equal(told, 1);
  off();
  w.say(done(w.id));
  assert.equal(told, 1);
});

test("a deleted workflow: its run is ended and forgotten", async () => {
  const w = await going("loop");
  w.page.forget("w");
  w.page.forget("never there");
  await settle();
  assert.equal(w.page.get("w"), null);
  assert.deepEqual(w.sent.at(-1), { t: "cancel", run: w.id });
  w.say(failed(w.id, "cancelled"));
  assert.equal(w.page.get("w"), null);
});
