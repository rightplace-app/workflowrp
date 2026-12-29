import assert from "node:assert/strict";
import { test } from "node:test";
import { createLog, LINES_MAX } from "../../../lib/run/log.ts";
import { chunksOf } from "./chunks.ts";

test("every line is in one piece, in its order, also when the first lines were dropped", () => {
  assert.deepEqual(chunksOf([]), []);
  const log = createLog();
  for (let count = 1; count <= 4_321; count++) {
    log.add("log", `line ${count}`);
    if (![1, 99, 100, 101, 250, LINES_MAX, LINES_MAX + 1, 4_321].includes(count)) continue;
    const lines = log.lines();
    const chunks = chunksOf(lines);
    assert.deepEqual(chunks.flatMap((chunk) => chunk.lines), lines);
    assert.equal(new Set(chunks.map((chunk) => chunk.key)).size, chunks.length);
    assert.ok(chunks.length <= LINES_MAX / 100 + 1);
    assert.ok(chunks.every(({ first, last, lines: own }) => own[0].number === first && own.at(-1)!.number === last));
  }
});

test("while lines come and go only the first and the last piece change", () => {
  const log = createLog();
  for (let count = 0; count < 3_050; count++) log.add("log", "x");
  const before = chunksOf(log.lines());
  for (let count = 0; count < 20; count++) log.add("log", "x");
  const after = chunksOf(log.lines());
  const said = (chunks: ReturnType<typeof chunksOf>) => new Map(chunks.map(({ key, first, last }) => [key, `${first} ${last}`]));
  const old = said(before);
  assert.equal([...said(after)].filter(([key, words]) => old.get(key) !== words).length, 2);
});
