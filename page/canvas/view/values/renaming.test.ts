import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../../state/testing.ts";
import { heldAt } from "../../state/values.ts";
import { renaming } from "./renaming.ts";

const SCRIPT = `set $sum as 1
log $sum
def makeBill $order $rate
  math.multiply $order.total $rate into $total
  log $total
  return $total
enddef
`;

/** What the window says when this is typed in the field. */
const said = (words: string, key: string, text: string) => {
  const at = open(SCRIPT);
  at.editor.openPart(at.id("def makeBill"));
  at.editor.startTyping({ step: at.id(words), key }, "panel");
  at.editor.type(text);
  const state = at.editor.get();
  const held = heldAt({ ctx: at.editor.ctx(), unfinished: state.unfinished }, state.typing!.at)!;
  return renaming(at.editor.ctx(), state.unfinished, state.typing!, held);
};

test("a name that is an input of the function already is said to be one", () => {
  assert.equal(said("math.multiply", "result", "order")?.taken, "$order is an input of makeBill already. Choose another name.");
  assert.equal(said("math.multiply", "result", "sum")?.taken, undefined, "a function does not know the names of main");
  assert.deepEqual([said("math.multiply", "result", "all")?.made.length, said("math.multiply", "result", "all")?.used.length], [1, 2]);
});

test("also an input is told before Enter that its new name is taken", () => {
  assert.equal(said("def makeBill", "param:1", "total")?.taken, "$total is already made in step 1. Choose another name.");
  assert.equal(said("def makeBill", "param:1", "order")?.taken, "$order is an input of makeBill already. Choose another name.");
  assert.equal(said("def makeBill", "param:1", "tax"), null, "one step reads it, so there is no list to show");
});
