/** What the tests of the edits share. Nothing on the page uses it. */
import assert from "node:assert/strict";
import { applySplices } from "./edit-splices.ts";
import { follow, thingsOf } from "./identity.ts";
import { findStep, readScript } from "./read.ts";
import type { Edit, Script } from "./types.ts";

/** A script from its lines, with a line break after the last. */
export const lines = (...all: string[]): string => `${all.join("\n")}\n`;

export const read = (...all: string[]): Script => readScript(lines(...all));

/** The step, heading or part that begins with these letters. */
export function idOf(script: Script, start: string, nth = 0): string {
  const found = thingsOf(script).filter((thing) => script.text.startsWith(start, thing.at));
  assert.ok(found[nth], `there is no ${JSON.stringify(start)} in ${JSON.stringify(script.text)}`);
  return found[nth].id;
}

/** The id of the list in a way of a block. */
export function listOf(script: Script, start: string, way = 0, nth = 0): string {
  const step = findStep(script, idOf(script, start, nth));
  assert.ok(step?.ways[way], `${start} has no way ${way}`);
  return step.ways[way].list.id;
}

/** The script after an edit, with the ids of the one before. What every edit promises is checked on the way. */
export function take(before: Script, edit: Edit): Script {
  assert.ok(edit.ok, edit.ok ? "" : `${edit.why} (${JSON.stringify(before.text)})`);
  edit.splices.forEach(({ span }, index) => assert.ok(span.from <= span.to && (index === 0 || edit.splices[index - 1].span.to <= span.from), "the replacements are not in order"));
  assert.equal(applySplices(before.text, edit.splices), edit.text);
  const after = follow(before, readScript(edit.text), edit);
  assert.deepEqual(after.problems.filter((problem) => problem.locks), []);
  const ids = thingsOf(after).map((thing) => thing.id);
  assert.equal(new Set(ids).size, ids.length, "an id is there twice");
  const known = new Set(thingsOf(before).map((thing) => thing.id));
  for (const from of edit.made) {
    const made = thingsOf(after).find((thing) => thing.lines.from === from);
    assert.ok(made && !known.has(made.id), `nothing new begins at ${from} in ${JSON.stringify(edit.text)}`);
  }
  return after;
}

/** The sentence a refused edit gives. */
export function whyOf(edit: Edit): string {
  assert.ok(!edit.ok, "this should have been refused");
  assert.match(edit.why, /^["A-Z$][^\n]*[.!?]$/, "not one plain sentence");
  return edit.why;
}

/** The text before an edit, from the text after it and its replacements. */
export function undone(before: Script, edit: Edit): string {
  assert.ok(edit.ok);
  let grown = 0;
  const back = edit.splices.map(({ span, text }) => {
    const from = span.from + grown;
    grown += text.length - (span.to - span.from);
    return { span: { from, to: from + text.length }, text: before.text.slice(span.from, span.to) };
  });
  return applySplices(edit.text, back);
}

/** Numbers that look random and are the same in every run. */
export function dice(seed: number): (sides: number) => number {
  return (sides) => (seed = (seed * 48271) % 2147483647) % sides;
}

/** The sample of the design: headings, notes, a function, branches, a loop, lanes. */
export const SAMPLE = lines(
  "# Read the orders of the day and make one invoice for each paid order",
  '@title "Load the settings"',
  '@desc "Tax rate and the invoice number to start from"',
  "set $taxRate as 0.1",
  "set $nextNumber as 1001",
  '$orders = [{id: 1, total: 120, status: "paid"}, {id: 2, total: 40, status: "open"}]',
  "",
  'log "Orders loaded"',
  "array.length $orders into $count",
  "",
  "def makeInvoice $order $number",
  "  math.multiply $order.total $taxRate into $tax",
  "  math.add $order.total $tax into $gross",
  "  return $gross",
  "enddef",
  "",
  "if $count > 10 && $taxRate > 0",
  '  log "A busy day"',
  "  math.add $count 1 into $next",
  "elseif $count == 0",
  '  log "No orders today"',
  "else",
  '  log "A normal day"',
  "endif",
  "",
  "for $order in $orders",
  '  if $order.status == "paid"',
  "    makeInvoice $order $nextNumber into $gross",
  "    math.add $nextNumber 1 into $nextNumber",
  "  endif",
  "endfor",
  "",
  "# A large day needs a second look",
  "if ($count > 100 && $taxRate > 0.25) || $orders[0].total > 5000",
  '  log "A person has to look"',
  "endif",
  "",
  "together",
  "  do",
  '    log "Send the summary"',
  "  enddo",
  "  do",
  '    log "Store the summary"',
  "  enddo",
  "endtogether",
  'log "Done"',
);
