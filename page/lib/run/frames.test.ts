import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesOf, lineReader, pastLines, pieceOf, readFrame, runLine, TEXT_MAX_BYTES } from "./frames.ts";
import type { Frame } from "./frames.ts";

const mine = (run: string): boolean => run === "a-1";
/** The frames of these pieces, as the page of run a-1 gets them. */
const read = (...pieces: string[]): Frame[] => {
  const linesOf = lineReader();
  return pieces.flatMap(linesOf).flatMap((line) => readFrame(line, mine) ?? []);
};
const LOG = '{"t":"log","run":"a-1","level":"log","text":"1\\n한국어 😀"}\n';
const DONE = '{"t":"done","run":"a-1","ok":[1,2.0],"type":"list"}\n';

test("only what the program wrote is read", () => {
  assert.equal(pieceOf({ key: "host", stream: "stdout", chunk: "x" }), "x");
  for (const other of [{ key: "host", stream: "stderr", chunk: "x" }, { key: "other", stream: "stdout", chunk: "x" }, { key: "host", stream: "stdout", chunk: 5 }, null, "x", [], undefined]) assert.equal(pieceOf(other), null);
});

test("a piece can end anywhere, and the frames are the same", () => {
  const all = LOG + DONE + LOG;
  const whole = read(all);
  assert.deepEqual(whole.map((frame) => frame.t), ["log", "done", "log"]);
  assert.deepEqual(whole[0], { t: "log", run: "a-1", text: "1\n한국어 😀" });
  for (let at = 0; at <= all.length; at++) assert.deepEqual(read(all.slice(0, at), all.slice(at)), whole);
  assert.deepEqual(read(...all), whole); // One letter each.
});

test("only a line feed ends a line", () => {
  const text = 'a\u2028b\u0085c\r"d';
  assert.deepEqual(read(`${JSON.stringify({ t: "log", run: "a-1", level: "log", text }).replace("\\r", "\\r")}\n`), [{ t: "log", run: "a-1", text }]);
});

test("a page that begins to listen in the middle of a line loses that line only", () => {
  assert.deepEqual(read(LOG.slice(20) + DONE).map((frame) => frame.t), ["done"]);
});

test("a line that never ends is not kept, and the next one is read", () => {
  const linesOf = lineReader(10);
  assert.deepEqual(linesOf("12345678901"), []);
  assert.deepEqual(linesOf("1".repeat(100)), []);
  assert.deepEqual(linesOf("1\n123\n1234567890\n12345678901\nx\n"), ["123", "1234567890", "x"]);
});

test("the runs of other pages are left alone, and not even read", () => {
  assert.deepEqual(read('{"t":"log","run":"b-1","level":"log","text":"x"}\n{"t":"call","run":"b-1","call":1,"name":"file.read","args":[]}\n{"t":"done","run":"b-1","ok":1,"type":"int"}\n'), []);
  assert.equal(readFrame('{"t":"log","run":"b-1","text": this is no JSON', mine), null);
  // Their order may change some day.
  assert.equal(readFrame('{"run":"b-1","t":"done","ok":1,"type":"int"}', mine), null);
  assert.equal(readFrame('{"run":"a-1","t":"log","text":"x"}', mine)?.t, "log");
});

test("what is no frame is nothing", () => {
  // Another Applet can send this event too.
  for (const line of ["", "x", "null", "5", "[]", "{}", '"log"', '{"t":"ready","version":"0.1.0"}', '{"t":"log","run":"a-1"}', '{"t":"log","run":"a-1","text":5}', '{"t":"call","run":"a-1"}', '{"t":"new","run":"a-1"}', '{"t":"log","text":"x"}']) {
    assert.equal(readFrame(line, mine), null, line);
  }
});

test("a return in the main steps is the end of the workflow and no error, unless a step failed with this very word", () => {
  const ended = (err: object) => readFrame(JSON.stringify({ t: "done", run: "a-1", err }), mine);
  assert.deepEqual(ended({ code: "script_error", message: "return", line: 0, column: 0 }), { t: "done", run: "a-1", result: { type: "returned", text: "", isCut: false } });
  const failed = { code: "script_error", message: "return", line: 2, column: 3 };
  assert.deepEqual(ended(failed), { t: "done", run: "a-1", error: failed });
});

test("calls, errors and refused lines", () => {
  assert.deepEqual(readFrame('{"t":"call","run":"a-1","call":7,"name":"file.read","args":["a.txt"]}', mine), { t: "call", run: "a-1", call: 7, name: "file.read", args: ["a.txt"], mark: null, key: "", clock: [] });
  assert.deepEqual(readFrame('{"t":"call","run":"a-1","call":8,"name":"approve","args":["Go?",null],"mark":"00ff","key":"0aff","clock":[5]}', mine), { t: "call", run: "a-1", call: 8, name: "approve", args: ["Go?", null], mark: "00ff", key: "0aff", clock: [5] });
  assert.deepEqual(readFrame('{"t":"at","run":"a-1","line":7,"column":3}', mine), { t: "at", run: "a-1", line: 7, column: 3 });
  assert.deepEqual(readFrame('{"t":"from","run":"a-1","calls":[{"mark":"00ff","clock":[5]}]}', mine), { t: "from", run: "a-1", calls: [{ mark: "00ff", clock: [5] }] });
  assert.deepEqual(readFrame('{"t":"done","run":"a-1","err":{"code":"script_error","message":"Division by zero","line":2,"column":3}}', mine), {
    t: "done", run: "a-1", error: { code: "script_error", message: "Division by zero", line: 2, column: 3 },
  });
  assert.deepEqual(readFrame('{"t":"done","run":"a-1","err":{"code":"timeout","message":"x"}}', mine), { t: "done", run: "a-1", error: { code: "timeout", message: "x", line: 0, column: 0 } });
  assert.deepEqual(readFrame('{"t":"error","code":"unknown_run","message":"x","run":"b-1"}', mine), { t: "error", code: "unknown_run", run: "b-1" });
});

test("the line of a run: line feeds stay in it, and half a character does not", () => {
  const line = runLine("a-1", 'log "é"\nlog 2\r\n', 60_000, "00");
  assert.equal(line, '{"t":"run","run":"a-1","script":"log \\"é\\"\\nlog 2\\r\\n","timeoutMs":60000,"seed":"00","trace":true}\n');
  assert.equal(bytesOf(line), line.length + 1);
  assert.equal(JSON.parse(runLine("a-1", 'log "\ud83d 😀"', 1, "00")).script, 'log "\ufffd 😀"');
});

test("answered calls go in as many lines as are needed, in their order", () => {
  assert.deepEqual(pastLines("a-1", []), []);
  const past = Array.from({ length: 5 }, (_, at) => ({ mark: `${at}`, clock: [at], ok: "é".repeat(12_000) }));
  const lines = pastLines("a-1", past);
  assert.equal(lines.length, 3);
  assert.ok(lines.every((line) => bytesOf(line) <= TEXT_MAX_BYTES));
  assert.deepEqual(lines.flatMap((line) => JSON.parse(line).calls), past);
});
