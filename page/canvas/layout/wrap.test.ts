import assert from "node:assert/strict";
import { test } from "node:test";
import type { Atom } from "../model/sentence.ts";
import { plainMeasure } from "./measure.ts";
import type { Measure, Word } from "./types.ts";
import { arrange, cutText, cutTo, labelShape, roomFor, testsOf, widthOf, wrapText, wrapWords, wordsOf } from "./wrap.ts";

/** Ten pixels for every letter: a line of 100 has ten of them. */
const ten: Measure = (text) => text.length * 10;
const w = (s: string): Atom => ({ t: "w", s });
const n = (s: string): Atom => ({ t: "n", s });
const text = (words: readonly Word[]): string => words.map((word) => word.s).join(" ");

test("a comma stays with the word before it, brackets with what is in them", () => {
  const words = wordsOf([w("Try"), w(", if it fails,"), n("$e")], ten);
  assert.deepEqual(words.map((word) => [word.s, word.tight ?? false]), [["Try", false], [",", true], ["if", false], ["it", false], ["fails,", false], ["$e", false]]);
  assert.equal(widthOf(words), 30 + 10 + 4 + 20 + 4 + 20 + 4 + 60 + 4 + 32);
  const inside = wordsOf([w("("), n("$a"), w(")"), w("and")], ten);
  assert.deepEqual(inside.map((word) => word.tight ?? false), [false, true, true, false]);
  // A value that begins with a comma is a value, not the end of a sentence.
  assert.equal(wordsOf([w("Join"), { t: "v", s: ", " }], ten)[1].tight, undefined);
});

test("a cut text says so, keeps its quote, and has the whole for the tooltip", () => {
  assert.equal(cutText("abcdefghij", 50, false, ten), "abcd…");
  assert.equal(cutText('"abcdefghij"', 60, false, ten), '"abc…"');
  assert.equal(cutText("ab cdefgh", 40, false, ten), "ab…", "no blank before the dots");
  assert.equal(cutText("a😀😀😀😀", 40, false, ten), "a😀…", "half a sign is no sign");
  const word = cutTo(wordsOf([n("$aVeryLongName")], ten)[0], 82, ten);
  assert.deepEqual([word.s, word.full, word.w], ["$aVery…", "$aVeryLongName", 82]);
  assert.equal(cutTo(word, 52, ten).full, "$aVeryLongName", "cut twice, the whole stays the whole");
  // However little room there is, something is left.
  assert.ok(cutText("abc", 1, false, ten).length > 1);
});

test("a sentence is broken between words, and the first line can be shorter", () => {
  const lines = wrapWords(wordsOf([w("one two three four")], ten), 74, 200, ten);
  assert.deepEqual(lines.map(text), ["one two", "three four"]);
  for (const line of wrapWords(wordsOf([w("one two"), n("$aVeryLongNameThatIsLongerThanALine")], ten), 90, 110, ten)) assert.ok(widthOf(line) <= 110);
});

test("a text gets so many lines and no more", () => {
  assert.deepEqual(wrapText("one two three four five", 90, 3, ten), ["one two", "three", "four five"]);
  assert.deepEqual(wrapText("one two three four five six", 90, 2, ten), ["one two", "three fo…"]);
  assert.deepEqual(wrapText("  one\n\n two ", 90, 2, ten), ["one two"], "the line breaks of a comment are blanks");
  // A script without blanks between its words, and an address.
  assert.deepEqual(wrapText("오늘의주문을읽고청구서를만든다", 50, 3, ten).length, 3);
  assert.equal(wrapText("오늘의주문을읽고청구서", 50, 5, ten).join(""), "오늘의주문을읽고청구서", "no letter is lost");
  for (const line of wrapText("https://example.com/a/very/long/address/that/goes/on and on", 100, 3, plainMeasure)) assert.ok(plainMeasure(line, false) <= 100, line);
  // A text of a million letters is not measured to its end.
  let asked = 0;
  wrapText("word ".repeat(200_000), 100, 2, (one) => {
    asked += one.length;
    return ten(one, false);
  });
  assert.ok(asked < 20_000, `${asked}`);
});

const said = (atoms: Atom[], width: number) => {
  const { lines, rails, h } = arrange(testsOf(atoms, ten), width, width, 0, 0, ten);
  return { lines: lines.map((line) => `${line.x},${line.y} ${text(line.words)}`), rails, h };
};

test("tests stand below each other as soon as they do not fit on one line", () => {
  const atoms = [w("If"), n("$a"), w("or"), n("$b"), w("or"), n("$c"), w("or"), n("$d"), w("or"), n("$e")];
  assert.deepEqual(said(atoms, 1000).lines.length, 1);
  assert.deepEqual(said(atoms, 200), { lines: ["0,0 If $a", "0,22 or $b", "0,44 or $c", "0,66 +2 more tests"], rails: [], h: 88 });
  // What is said behind the condition of a folded choice is not a test.
  assert.deepEqual(said([...atoms, w("and 2 other ways")], 200).lines.slice(3), ["0,66 +2 more tests", "0,88 and 2 other ways"]);
});

test("brackets in brackets: every one is set in and has its own rail", () => {
  // If (($a and $b) or $c) and $d
  const { lines, rails, h } = said([w("If"), w("("), w("("), n("$a"), w("and"), n("$b"), w(")"), w("or"), n("$c"), w(")"), w("and"), n("$d")], 400);
  assert.deepEqual(lines, ["0,0 If", "44,0 $a", "44,22 and $b", "34,44 or $c", "+1 more test"].map((line, index) => (index === 4 ? "0,66 +1 more test" : line)));
  assert.deepEqual(rails, [{ x: 26, y: 3, h: 60 }, { x: 36, y: 3, h: 38 }]);
  assert.equal(h, 88);
});

test("the room a head asks for is enough", () => {
  const atoms = [w("If"), w("("), n("$long1"), w("and"), n("$long2"), w(")"), w("or"), n("$long3")];
  const tests = testsOf(atoms, ten);
  const room = roomFor(tests, 0, 0);
  assert.equal(arrange(tests, room, room, 0, 0, ten).lines.length, 4, "\"If\" and three tests, none broken");
  assert.ok(arrange(tests, room - 20, room - 20, 0, 0, ten).lines.length > 4);
});

test("the label of a way has a line for every test", () => {
  const atoms = [w("If"), n("$a"), w("and"), n("$b")];
  const label = (all: readonly Atom[], width: number, most: number) => {
    const { lines, full, w, rails, h } = labelShape(all, width, most, 10, 1, ten);
    return { lines: lines.map((line) => `${line.x},${line.y} ${text(line.words)}`), full, w, rails: rails.length, h };
  };
  assert.deepEqual(label(atoms, 400, 400), { lines: ["10,1 If $a and $b"], full: undefined, w: 126, rails: 0, h: 22 });
  assert.deepEqual(label(atoms, 60, 100).lines, ["10,1 If $a", "10,23 and $b"]);
  // It grows as far as it may before it breaks a test.
  const long = [w("If"), n("$first"), w("is"), n("1"), w("or"), n("$b")];
  assert.deepEqual(label(long, 60, 400).lines, ["10,1 If $first is 1", "10,23 or $b"]);
  assert.deepEqual(label(long, 60, 120).lines, ["10,1 If $first is", "24,23 1", "10,45 or $b"]);
  // What stands in brackets is set in, and after three tests it says how many more there are. All of it is kept.
  const many = label([w("If"), w("("), n("$a"), w("and"), n("$b"), w(")"), w("or"), n("$c"), w("or"), n("$d")], 60, 400);
  assert.deepEqual([many.lines, many.rails, many.full], [["10,1 If", "44,1 $a", "44,23 and $b", "10,45 or $c", "10,67 +1 more test"], 1, "If ($a and $b) or $c or $d"]);
});
