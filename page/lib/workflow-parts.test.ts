import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "./robinpath-language.ts";
import { countSteps, lineOf, MAIN, partsOf } from "./workflow-parts.ts";

const SCRIPT = `# note
$a = 1
def greet $name
  log $name
enddef
on "order.created"
  if $a then
    log 1
  else
    log 2
  endif
endon
greet "Ada"
`;

test("functions and events are parts of their own, by their place in the script", async () => {
  const tree = await parse(SCRIPT);
  const parts = partsOf(tree);
  assert.deepEqual(parts[0], MAIN);
  assert.deepEqual(parts.slice(1).map(({ kind, label, line, steps }) => [kind, label, line, steps]), [["function", "greet", 3, 1], ["event", "on order.created", 6, 3]]);
  for (const part of parts.slice(1)) assert.match((tree[Number(part.id.slice(5))] as { type: string }).type, /^(define|onBlock)$/);
});

test("steps inside other steps count, comments do not", async () => {
  assert.equal(countSteps(await parse(SCRIPT)), 8);
  assert.deepEqual(partsOf([]), [MAIN]);
});

test("the line of a syntax problem", () => {
  assert.equal(lineOf("missing endfor for for loop starting at line 12"), 12);
  assert.equal(lineOf("nothing said"), undefined);
});
