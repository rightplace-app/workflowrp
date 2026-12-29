import assert from "node:assert/strict";
import { test } from "node:test";
import { applySplices, carrier, inTextOrder, joinSplices } from "./edit-splices.ts";
import { dice } from "./edit-testing.ts";
import type { Splice } from "./types.ts";

const put = (from: number, to: number, text: string): Splice => ({ span: { from, to }, text });

test("replacements are carried out by the places of the text before", () => {
  assert.equal(applySplices("0123456789", [put(2, 4, "ab"), put(4, 4, "-"), put(8, 10, "")]), "01ab-4567");
  assert.deepEqual(inTextOrder([put(4, 6, "b"), put(1, 2, "a"), put(4, 4, "c")]), [put(1, 2, "a"), put(4, 4, "c"), put(4, 6, "b")]);
});

test("a letter is found again, also when something was put in before it", () => {
  const find = carrier([put(2, 2, "ab"), put(5, 8, "x"), put(9, 10, "")]);
  assert.deepEqual(find(1), { at: 1, sure: true });
  assert.deepEqual(find(2), { at: 4, sure: true });
  assert.deepEqual(find(5), { at: 7, sure: false }, "its letter was replaced: this is where the new text begins");
  assert.equal(find(6), null);
  assert.deepEqual(find(8), { at: 8, sure: true });
  assert.equal(find(9), null, "it is gone and nothing took its place");
  assert.deepEqual(find(10), { at: 9, sure: true });
});

test("two rounds of replacements become one", () => {
  const random = dice(7);
  const some = (length: number): Splice[] => {
    const splices: Splice[] = [];
    for (let at = 0; splices.length < 4; ) {
      const from = at + random(4);
      const to = from + random(3);
      if (to > length) break;
      splices.push(put(from, to, "XYZ".slice(random(3), random(4))));
      at = to + 1;
    }
    return splices;
  };
  for (let round = 0; round < 500; round++) {
    const text = "abcdefghijklmnop".slice(0, random(17));
    const first = some(text.length);
    const middle = applySplices(text, first);
    const second = some(middle.length);
    const both = joinSplices(text.length, first, second);
    assert.equal(applySplices(text, both), applySplices(middle, second), JSON.stringify([text, first, second]));
    both.forEach(({ span }, index) => assert.ok(span.from <= span.to && (index === 0 || both[index - 1].span.to < span.from)));
  }
});
