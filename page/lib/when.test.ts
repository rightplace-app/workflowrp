import assert from "node:assert/strict";
import { test } from "node:test";
import { savedWords, standingWords, whenWords } from "./when.ts";

const at = (day: number, hour = 10, year = 2026, month = 11): number => new Date(year, month, day, hour, 42).getTime();
const NOW = at(28, 15);

test("today is only the clock, any other day is said", () => {
  assert.deepEqual([at(28), at(27, 23), at(23), at(31, 10, 2025)].map((one) => whenWords(one, NOW)), ["10:42", "yesterday, 23:42", "23 December, 10:42", "31 December 2025, 10:42"]);
  assert.deepEqual([at(28), at(27), at(23)].map((one) => standingWords(one, NOW)), ["Today, 10:42", "Yesterday, 10:42", "23 December, 10:42"]);
  assert.deepEqual([at(28), at(27), at(23)].map((one) => savedWords(one, NOW)), ["Saved at 10:42", "Saved yesterday, 10:42", "Saved on 23 December, 10:42"]);
});

test("the day before the first of a month is yesterday", () => {
  assert.equal(whenWords(at(30, 9, 2026, 10), at(1, 9, 2026, 11)), "yesterday, 09:42");
});
