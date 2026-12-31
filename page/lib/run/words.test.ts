import assert from "node:assert/strict";
import { test } from "node:test";
import type { Problem, Run, RunState } from "./types.ts";
import { buttonWords, clockWords, footerWords, hiddenWords, leftOutWords, problemWords, resultWords, stateWords, toldWords, tookWords } from "./words.ts";

const AT = new Date(2026, 5, 1, 10, 42, 7).getTime();
const run = (state: RunState, took = 2_100): Run => ({
  id: "a-1", workflow: "w", state, script: "", leftOut: { steps: 0, values: 0 }, startedAt: AT, endedAt: AT + took, lines: [], hidden: 0, result: null, problem: null,
});
const words = (code: string, message = "", line = 0) => problemWords({ code, message, line, column: line && 1, step: null } satisfies Problem);

test("the states, the button and the footer", () => {
  assert.equal(clockWords(AT), "10:42");
  assert.deepEqual((["starting", "running", "stopping", "done", "failed", "stopped", "refused"] as const).map((state) => [buttonWords(run(state)), stateWords(run(state), AT + 12_900), footerWords(run(state), AT + 12_900)]), [
    ["Stop", "Starting", "Starting"],
    ["Stop", "Running, 12 s", "Running, 12 s"],
    ["Stop", "Stopping", "Stopping"],
    ["Run again", "Done, 10:42, 2.1 s", "Ran 10:42, 2.1 s"],
    ["Run again", "Failed, 10:42, after 2.1 s", "Failed, after 2.1 s"],
    ["Run again", "Stopped", "Stopped"],
    ["Run", "Not run", "Not run"],
  ]);
  assert.equal(buttonWords(null), "Run");
  assert.equal(footerWords(run("failed"), AT, "13"), "Failed at step 13, after 2.1 s");
  assert.equal(footerWords(run("refused"), AT, "13"), "Not run, because of step 13");
  // The clock of the Mac may be set back.
  assert.equal(stateWords(run("running"), AT - 5_000), "Running, 0 s");
});

test("what is read aloud has no seconds that go on, and says what went wrong", () => {
  assert.equal(toldWords(null), "");
  assert.equal(toldWords(run("running")), "Running");
  assert.equal(toldWords(run("done")), "Done, 10:42, 2.1 s");
  assert.equal(toldWords({ ...run("failed"), problem: { code: "script_error", message: "Division by zero", line: 2, column: 1, step: null } }), "Failed, 10:42, after 2.1 s. Division by zero");
});

test("how long it took", () => {
  assert.deepEqual([0, 40, 2_100, 59_949, 59_950, 60_000, 65_400, -5].map(tookWords), ["0.0 s", "0.0 s", "2.1 s", "59.9 s", "1 min 0 s", "1 min 0 s", "1 min 5 s", "0.0 s"]);
});

test("one and many", () => {
  assert.deepEqual([0, 1, 2].map((steps) => leftOutWords({ steps, values: 0 })), ["", "1 step that is not finished was left out", "2 steps that are not finished were left out"]);
  assert.deepEqual([1, 2].map((values) => leftOutWords({ steps: 0, values })), ["1 value that is not saved was left out", "2 values that are not saved were left out"]);
  assert.equal(leftOutWords({ steps: 1, values: 1 }), "1 step that is not finished and 1 value that is not saved were left out");
  assert.deepEqual([0, 1, 340, 98_000].map(hiddenWords), ["", "1 line before is not shown", "340 lines before are not shown", "98,000 lines before are not shown"]);
});

test("what came out", () => {
  assert.deepEqual(resultWords({ type: "null", text: "null", isCut: false }), { text: "Nothing", isWords: true });
  assert.equal(resultWords({ type: "returned", text: "", isCut: false }).isWords, true);
  assert.deepEqual(resultWords({ type: "float", text: "null", isCut: false }), { text: "Not a number, or one too large to show", isWords: true });
  assert.deepEqual(resultWords({ type: "string", text: "", isCut: false }), { text: "An empty text", isWords: true });
  assert.deepEqual(resultWords({ type: "string", text: "null", isCut: false }), { text: "null", isWords: false });
});

test("why it may not start is said without codes", () => {
  assert.equal(words("off").text, "Running is switched off. Switch on robinpath-workflow in Settings, Applets & Channels, Sidecars.");
  assert.equal(words("changed").text, words("off").text);
  // With the button below, the way through Settings is not told.
  assert.deepEqual(problemWords({ code: "off", message: "", line: 0, column: 0, step: null }, true), { text: "Running is switched off.", reason: "" });
  assert.equal(problemWords({ code: "key_missing", message: "", line: 0, column: 0, step: null }, true).text, words("key_missing").text);
  assert.equal(words("unsigned").text, "Workflows run only in the installed version of Workflow, not in Dev mode.");
  assert.match(words("key_missing").text, /Settings, Applets & Channels, Sidecars/);
  assert.equal(words("unsupported_system").text, "Running is not available on this system yet.");
  assert.equal(words("too_long").text, "This workflow is too long to run here yet.");
  assert.equal(words("program_ended").text, "The program that runs workflows ended.");
  assert.equal(words("no_permission").text, "Workflow needs a permission before it can run. Choose Review above the page.");
  assert.match(words("not_heard").text, /does not answer\. Close this tab/);
  assert.equal(words("unreachable").text, "The program that runs workflows could not be reached.");
  assert.deepEqual(words("not_verified", "sidecar_unavailable: not_verified"), { text: "Workflows can not run right now.", reason: "not verified" });
  assert.deepEqual(words("not_started", "the process did not start in time"), { text: "Workflows can not run right now.", reason: "the process did not start in time" });
  assert.deepEqual(words("not_started"), { text: "Workflows can not run right now.", reason: "not started" });
});

test("errors of the script are said without the place", () => {
  assert.deepEqual(words("script_error", "Division by zero", 2), { text: "Division by zero", reason: "" });
  assert.equal(words("syntax_error", "Unexpected token: EOF at line 3", 3).text, "The line ends too early.");
  assert.equal(words("host_error", "file.read is not available when a workflow runs here yet", 1).text, "file.read is not available when a workflow runs here yet");
  assert.equal(words("timeout", "The run took too long", 1).text, "It took too long and was ended.");
  // A workflow can fail with words that look like a code of ours.
  assert.equal(words("script_error", "not_found", 1).text, "not_found");
});
