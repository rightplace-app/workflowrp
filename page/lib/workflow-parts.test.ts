import assert from "node:assert/strict";
import { test } from "node:test";
import { readScript } from "../canvas/model/read.ts";
import { MAIN, partsOf, partWith, rowFor } from "./workflow-parts.ts";

const SCRIPT = `# note
$a = 1
def greet $name
  log $name
enddef
# says when
on "order.created"
  if $a then
    log 1
  else
    log 2
  endif
endon
greet "Ada"
on "order.created"
endon
`;

test("functions and events are parts of their own, with their line and their steps", () => {
  assert.deepEqual(partsOf(readScript(SCRIPT)).map(({ id, kind, label, line, steps }) => [id, kind, label, line, steps]), [
    ["main", "main", "main", 1, 2],
    ["function greet", "function", "greet", 3, 1],
    ["event on order.created", "event", "on order.created", 7, 3],
    ["event 2 on order.created", "event", "on order.created", 15, 0],
  ]);
  assert.deepEqual(partsOf(readScript("")), [{ ...MAIN, steps: 0 }]);
});

test("a row of the sidebar finds its part also in a script that has changed since", () => {
  const changed = readScript(`def first\nenddef\n${SCRIPT}`);
  const second = partWith(changed, "event 2 on order.created");
  assert.equal(second && changed.parts.indexOf(second), 4);
  assert.equal(rowFor(changed, second!.id).id, "event 2 on order.created");
  assert.equal(partWith(changed, "function gone"), undefined);
  // The place of a step, as the old editor named its rows.
  assert.equal(partWith(changed, "root-2"), undefined);
});
