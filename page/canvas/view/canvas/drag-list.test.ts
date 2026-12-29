import assert from "node:assert/strict";
import { test } from "node:test";
import { draftAt } from "../../layout/layout-testing.ts";
import { listOf } from "../../model/edit-testing.ts";
import { open } from "../../state/testing.ts";
import { heightOf, listRows, ROW } from "../list-rows.ts";
import type { ListRow } from "../list-rows.ts";
import { loadOf } from "./drag.ts";
import { foldedRowAt, placesIn, rowPlaceAt } from "./drag-list.ts";

const SCRIPT = `log 1

# Prices

if $a
  log 3
else
endif
for $one in $all
  if $b
    log 6
  endif
endfor
log 7
`;

function listOfRows(folded: string[] = [], drafts: ReturnType<typeof draftAt>[] = []) {
  const at = open(SCRIPT);
  const { script } = at.editor.get();
  const rows = listRows(at.editor.ctx(), script.parts[0], new Set(folded.map((start) => at.id(start))), drafts);
  let top = 6;
  const tops = rows.map((row) => {
    const now = top;
    top += heightOf(row);
    return now;
  });
  const topOf = (start: string): number => tops[rows.findIndex((row) => row.kind !== "words" && row.id === at.id(start))];
  return { ...at, script, rows, tops, topOf, places: placesIn(script, rows, tops), end: top, load: (...starts: string[]) => loadOf(script, drafts, starts.map((start) => at.id(start)))! };
}

const nameOf = (rows: readonly ListRow[], y: number, tops: readonly number[]) => rows[tops.indexOf(y)]?.key;

test("there is a place before every step and one at the end of every list", () => {
  const { script, places, rows, tops } = listOfRows();
  const main = places.places.filter((one) => one.list === "main");
  assert.deepEqual([...new Set(main.map((one) => one.depth))], [0]);
  // Four steps and a heading, and the end.
  assert.equal(main.length, 6);
  assert.ok(main.slice(0, -1).every((one) => nameOf(rows, one.y, tops) !== undefined));
  const inner = places.places.filter((one) => one.list === listOf(script, "if $b"));
  assert.deepEqual(inner.map((one) => [one.at, one.depth]), [[0, 2], [1, 2]]);
});

test("an empty way has its place below its row", () => {
  const { script, places, topOf } = listOfRows();
  const [empty] = places.places.filter((one) => one.list === listOf(script, "if $a", 1));
  // The step, its first way, the step in it, the row of the second way.
  assert.equal(empty.y, topOf("for"));
  assert.equal(empty.depth, 1);
});

test("behind the last step of a block the way one drags to the side says how deep", () => {
  const { script, places, topOf, load } = listOfRows();
  const y = topOf("log 7");
  const it = load("log 1");
  const at = (depth: number) => rowPlaceAt(places, it, y + 3, depth)?.list;
  assert.equal(at(0), "main");
  assert.equal(at(1), listOf(script, "for"));
  assert.equal(at(2), listOf(script, "if $b"));
  assert.equal(at(9), listOf(script, "if $b"));
  assert.equal(at(-4), "main");
});

test("a block that is moved offers no place in itself, and far from all rows there is none", () => {
  const { places, topOf, load, end } = listOfRows();
  assert.equal(rowPlaceAt(places, load("for"), topOf("log 6"), 2)?.list, "main");
  assert.equal(rowPlaceAt(places, load("log 1"), end + 100, 0), null);
});

test("a folded block has places before and behind it only", () => {
  const { script, places, rows, tops, topOf, load } = listOfRows(["for"]);
  assert.ok(!places.areas.has(listOf(script, "for")));
  assert.equal(foldedRowAt(rows, tops, load("log 1"), topOf("for") + 5), rows.find((row) => row.kind === "step" && row.fold === "folded")?.key);
  assert.equal(foldedRowAt(rows, tops, load("for"), topOf("for") + 5), null);
  assert.equal(foldedRowAt(rows, tops, load("log 1"), topOf("log 7") + 5), null);
  assert.equal(foldedRowAt(rows, tops, load("log 1"), 1), null);
});

test("the rows of a way lie between its first and its last place", () => {
  const { script, places, topOf } = listOfRows();
  const area = places.areas.get(listOf(script, "for"))!;
  assert.deepEqual([area.from, area.to], [topOf("for") + ROW, topOf("log 7")]);
});

test("a step that is not finished has a place above it and one below it", () => {
  const at = open(SCRIPT);
  const list = listOf(at.editor.get().script, "for");
  const { places, rows, tops } = listOfRows([], [draftAt("d", "log", list, 0)]);
  const row = tops[rows.findIndex((one) => one.key === "d")];
  const own = places.places.filter((one) => one.depth === 1 && one.at === 0 && one.y >= row && one.y <= row + 2 * ROW);
  assert.deepEqual(own.map((one) => [one.y, one.before]), [[row, "d"], [row + ROW, undefined]]);
});
