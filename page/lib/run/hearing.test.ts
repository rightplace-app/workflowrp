import assert from "node:assert/strict";
import { test } from "node:test";
import { onceEach } from "./hearing.ts";

/** What is taken when every piece is handed out so many times. */
const taken = (times: number, ...pieces: string[]) => {
  const isNew = onceEach("me-none-");
  return pieces.flatMap((piece) => Array.from({ length: times }, () => piece)).filter((piece) => isNew(piece));
};

test("each piece once, however often it is handed out, also when the program writes the same again", () => {
  const pieces = ["old", '{"run":"me-none-1"}\n', "a", "b", "b", "b", "a", "a", "c"];
  for (const times of [1, 2, 3, 7]) assert.deepEqual(taken(times, ...pieces).slice(-8), pieces.slice(1), `${times} times`);
});

test("a question of another page counts nothing, and each of ours counts anew", () => {
  const isNew = onceEach("me-none-");
  const hear = (...pieces: string[]) => pieces.filter((piece) => isNew(piece));
  assert.deepEqual(hear("you-none-1", "you-none-1", "x"), ["you-none-1", "you-none-1", "x"]);
  // Heard by those from before alone, and then by our own ear, too.
  assert.deepEqual(hear("me-none-1", "a"), ["me-none-1", "a"]);
  assert.deepEqual(hear("me-none-2", "me-none-2", "a", "a", "a", "a"), ["me-none-2", "a", "a"]);
});
