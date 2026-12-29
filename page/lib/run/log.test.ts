import assert from "node:assert/strict";
import { test } from "node:test";
import { createLog, LINE_MAX, LINES_MAX, TEXT_MAX } from "./log.ts";

test("a hundred thousand lines: the newest are kept, the others counted", () => {
  const log = createLog();
  const from = performance.now();
  for (let at = 1; at <= 100_000; at++) log.add("log", `line ${at}`);
  assert.ok(performance.now() - from < 2_000);
  const lines = log.lines();
  assert.equal(lines.length, LINES_MAX);
  assert.deepEqual(lines[0], { number: 98_001, kind: "log", text: "line 98001", isCut: false });
  assert.equal(lines.at(-1)!.text, "line 100000");
  assert.equal(log.hidden(), 98_000);
});

test("long lines are cut, and all together have a ceiling too", () => {
  const log = createLog();
  log.add("log", "x".repeat(LINE_MAX));
  log.add("log", "x".repeat(1_000_000));
  assert.deepEqual(log.lines().map(({ text, isCut }) => [text.length, isCut]), [[LINE_MAX, false], [LINE_MAX, true]]);
  for (let at = 0; at < 200; at++) log.add("log", "y".repeat(LINE_MAX));
  assert.equal(log.lines().length, TEXT_MAX / LINE_MAX);
  assert.equal(log.hidden(), 202 - TEXT_MAX / LINE_MAX);
});

test("an empty object is shown as one, and not as the language keeps it", () => {
  const log = createLog();
  log.add("log", 'x {"a":{"__robinpath_empty_object__":true},"b":[{"__robinpath_empty_object__":true}]}');
  assert.equal(log.lines()[0].text, 'x {"a":{},"b":[{}]}');
});

test("a list that was given does not change", () => {
  const log = createLog();
  log.add("log", "1");
  const before = log.lines();
  for (let at = 0; at < 5_000; at++) log.add("warning", "");
  assert.deepEqual(before, [{ number: 1, kind: "log", text: "1", isCut: false }]);
});
