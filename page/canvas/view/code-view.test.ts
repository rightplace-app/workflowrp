import assert from "node:assert/strict";
import { test } from "node:test";
import { markIndents, widerSpaces } from "./code-view.ts";

/** Each letter is 10 wide. */
const widthOf = (line: string) => line.length * 10;
const wider = (text: string, contentWidth: number) => widerSpaces(text, { contentWidth, verticalScrollbarWidth: 12 }, widthOf);

test("the spaces before a line are drawn wider, but never so wide that the end of a broken line is cut off", () => {
  const text = "if $a\n  log 1\n        log 1234567890\nendif\n";
  assert.equal(wider(text, 900), 4.4, "no line is broken");
  assert.equal(wider(text, 200), 1.5, "eight spaces get the 12 the code editor leaves free");
  assert.equal(wider("log 1234567890\n  log 1\n", 90), 4.4, "the broken line has no spaces before it");
  assert.equal(wider("", 200), 4.4);
});

test("only the spaces before a line are marked, not an empty line", () => {
  assert.deepEqual(markIndents("if $a\n  log 1\n\nendif").map(({ range }) => range), [{ startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 3 }]);
});
