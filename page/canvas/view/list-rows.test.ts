import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../state/testing.ts";
import type { Opened } from "../state/testing.ts";
import { cutAt, findRows, listRows, rowOf, wordsOf } from "./list-rows.ts";
import type { ListRow } from "./list-rows.ts";

const SCRIPT = `# Makes an invoice for every order

def makeInvoice $order
  log $order
enddef

# Load the orders

set $rate as 0.1
json.parse $text into $orders

# Make them

for $order in $orders
  if $order.status == "paid"
    math.multiply $order.total $rate into $tax
  elseif $order.status == "late"
    log "Late:" $order.id
  else
    log "Waiting"
  endif
endfor
log "Done"
`;

const partOf = ({ editor }: Opened) => editor.get().script.parts.find((part) => part.id === editor.get().part)!;
const rowsOf = (at: Opened): ListRow[] => listRows(at.editor.ctx(), partOf(at), at.editor.get().folds, at.editor.get().unfinished);
const find = (at: Opened, typed: string) => findRows(at.editor.ctx(), partOf(at), at.editor.get().unfinished, typed);
const show = (at: Opened, rows: ListRow[]): string[] =>
  rows.map((row) => (row.kind === "section" ? `# ${row.text}` : `${"  ".repeat(row.depth)}${row.kind === "step" ? `${row.number} ${wordsOf(row, at.editor.ctx()).all}` : row.kind === "draft" ? `? ${wordsOf(row, at.editor.ctx()).all}` : row.text}`));

test("the list says what the canvas says, with the headings and the ways", () => {
  const at = open(SCRIPT);
  assert.deepEqual(show(at, rowsOf(at)), [
    "# Load the orders", "1 Set $rate to 0.1", "2 Read $text as JSON",
    "# Make them", "3 For each $order in $orders", "  4 Choose the first that is true",
    "    If $order.status is \"paid\"", "    5 Multiply $order.total by $rate",
    "    Otherwise if $order.status is \"late\"", "    6 Log \"Late:\" $order.id",
    "    Otherwise", "    7 Log \"Waiting\"", "8 Log \"Done\"",
  ]);
});

test("a folded block hides its steps, a folded way only its own, and says how many", () => {
  const at = open(SCRIPT);
  const block = at.editor.get().script.parts[0].list.items.flatMap((item) => (item.type === "step" ? item.ways : []))[0].list.items[0];
  assert.ok(block.type === "step");
  at.editor.fold(block.ways[0].id);
  assert.ok(show(at, rowsOf(at)).includes('    If $order.status is "paid": 1 step'));
  assert.equal(rowsOf(at).filter((row) => row.kind === "step").length, 7);
  at.editor.fold(block.id);
  assert.equal(rowsOf(at).filter((row) => row.kind === "step").length, 5);
  // A step nobody can see is found at the row that hides it.
  const inside = block.ways[0].list.items[0].id;
  const row = rowsOf(at)[rowOf(rowsOf(at), at.editor.get().script, inside)];
  assert.equal(row.kind !== "words" && row.id, block.id);
});

test("words find a step by what it says and by its line, below its heading, also in a folded block", () => {
  const at = open(SCRIPT);
  at.editor.foldAll(true);
  assert.deepEqual(show(at, find(at, "late").rows), ["# Make them", "4 Choose the first that is true", '6 Log "Late:" $order.id']);
  assert.deepEqual(show(at, find(at, "json text").rows), ["# Load the orders", "2 Read $text as JSON"]);
  assert.deepEqual(show(at, find(at, "math.").rows), ["# Make them", "5 Multiply $order.total by $rate"]);
  assert.equal(find(at, "no such thing").count, 0);
  const heading = find(at, "load the");
  assert.deepEqual([show(at, heading.rows), heading.count, heading.headings], [["# Load the orders"], 0, 1]);
});

test("a name finds who makes it and who reads it, and the three numbers add up", () => {
  const at = open("set $total as 0\nmath.add $total 1 into $total\nlog $total\nlog $totals\nlog \"$total\"\n");
  const { name, count, rows } = find(at, "$total");
  assert.deepEqual(name, { name: "$total", made: 1, read: 1, both: 1 });
  assert.equal(count, 3);
  assert.deepEqual(rows.map((row) => row.kind === "step" && row.use), ["made", "both", "read"]);
  // Not written out yet: every name that begins like this, and no numbers.
  assert.equal(find(at, "$tot").count, 4);
  assert.equal(find(at, "$tot").name, null);
  assert.equal(find(at, "$totals").name?.read, 1);
});

test("only the name itself is marked, with what stands behind it", () => {
  assert.deepEqual(cutAt("Add $tax.net to $taxes and $tax", "$tax"), ["Add ", "$tax.net", " to $taxes and ", "$tax", ""]);
  assert.deepEqual(cutAt("Read (a) and (b)", "(A)"), ["Read ", "(a)", " and (b)"]);
  assert.deepEqual(cutAt("Log", ""), ["Log"]);
});

test("a step that is not finished stands at its place without a number", () => {
  const at = open("log 1\nlog 2\n");
  at.editor.openAdd({ list: at.editor.get().script.parts[0].list.id, at: 1 });
  at.editor.pick("math.add");
  assert.equal(at.editor.get().unfinished.length, 1);
  assert.deepEqual(rowsOf(at).map((row) => row.kind), ["step", "draft", "step"]);
});
