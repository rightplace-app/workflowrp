import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "../layout/layout-testing.ts";
import { idOf, lines } from "../model/edit-testing.ts";
import { readScript } from "../model/read.ts";
import type { Desk, Held } from "./values.ts";
import { editOf, freeName, heldAt, readings, shown, statementOf } from "./values.ts";

const HELD: Held = { text: "", type: "any", plain: false, required: false, removable: false, written: false, choices: [], named: [], proposed: "" };
/** What is written when one types this and goes on; the reason in brackets when nothing is. */
const typed = (text: string, held: Partial<Held> = {}): string => {
  const { first, why } = readings(text, { ...HELD, ...held });
  return first ? first.text : `(${why})`;
};
const deskOf = (...text: string[]): Desk => ({ ctx: { script: readScript(lines(...text)), catalog }, unfinished: [] });

test("A11: a field that holds a text writes a text, whatever is typed", () => {
  const text = { text: '"old"' };
  assert.deepEqual(["12", "[a]", "{id: 1}", "true", "a $b c", "null"].map((one) => typed(one, text)), ['"12"', '"[a]"', '"{id: 1}"', '"true"', '"a $b c"', '"null"']);
  assert.equal(typed("it's", { text: "'old'" }), "'it\\'s'", "the quotes stay as they were");
  assert.equal(typed("$order.total", text), "$order.total", "only a name alone is a name");
});

test("A11: a field for a number, a list or a condition never becomes a text by itself", () => {
  assert.equal(typed("12", { type: "number", text: "1" }), "12");
  assert.equal(typed("$count", { type: "number" }), "$count");
  assert.match(typed("twelve", { type: "number", text: "1" }), /^\(A number is needed/);
  assert.match(typed("draft", { type: "list" }), /^\(A list is needed/);
  assert.match(typed("hello", { type: "condition" }), /^\(This is not a condition/);
  assert.equal(typed("$a > 1 && $b", { type: "condition" }), "$a > 1 && $b");
  assert.match(typed("[1, 2", { type: "list" }), /^\(/);
  assert.match(typed("{state: draft}", { type: "object" }), /stands alone/);
  assert.equal(typed("[1, 2]", { type: "list" }), "[1, 2]");
});

test("yes and no are a flag in a field for one, and a word anywhere else", () => {
  assert.equal(typed("yes", { type: "flag" }), "true");
  assert.equal(typed("No", { type: "flag" }), "false");
  assert.equal(typed("yes"), '"yes"');
  assert.match(typed("maybe", { type: "flag" }), /^\(Yes or no/);
  assert.equal(shown({ text: "true", plain: false }), "Yes");
});

test("a field with a list of choices takes one of them, or a name", () => {
  const held = { type: "text", choices: ["asc", "desc"] } as const;
  assert.equal(typed("asc", held), '"asc"');
  assert.match(typed("up", held), /Choose one of these: asc, desc/);
  assert.equal(typed("$way", held), "$way");
});

test("each place of a step is found, and an edit goes to it and nowhere else", () => {
  const desk = deskOf("# Note", '@title "T"', "if $a > 1 && $b < 2", "  log 1", "endif", "math.add 1 2 into $sum", "def f $x", "  log $x", "enddef");
  const { script } = desk.ctx;
  const [block, add, f] = [idOf(script, "if"), idOf(script, "math.add"), idOf(script, "def f")];
  assert.equal(heldAt(desk, { step: block, key: "note" })?.text, "Note");
  assert.equal(heldAt(desk, { step: block, key: "title" })?.text, "T");
  assert.equal(heldAt(desk, { step: block, key: "0:cond", path: [1, 1] })?.text, "2");
  assert.equal(heldAt(desk, { step: add, key: "result" })?.text, "$sum");
  assert.equal(heldAt(desk, { step: add, key: "arg:2" })?.text, "", "one more value can be added");
  assert.equal(heldAt(desk, { step: add, key: "arg:7" }), null);
  assert.equal(heldAt(desk, { step: "nobody", key: "arg:0" }), null);
  assert.equal(heldAt(desk, { step: f, key: "param:0" })?.text, "$x");

  const after = (at: Parameters<typeof editOf>[1], text: string | null): string => {
    const edit = editOf(desk.ctx, at, text);
    return edit.ok ? edit.text : `refused: ${edit.why}`;
  };
  assert.match(after({ step: block, key: "0:cond", path: [1, 1] }, "9"), /^if \$a > 1 && \$b < 9$/m);
  assert.match(after({ step: f, key: "param:0" }, "$y"), /def f \$y\n {2}log \$y/);
  assert.match(after({ step: f, key: "param:1" }, "$y"), /def f \$x \$y\n/);
  assert.match(after({ step: "main", key: "note" }, "Report"), /^# Report\n/m);
  assert.match(after({ step: "nobody", key: "arg:0" }, "1"), /^refused/);
});

test("a changed note does not count as a change of the statement, and the other way round", () => {
  const [one, two] = [deskOf("# A", "log 1"), deskOf("# B", "log 1")];
  const at = (desk: Desk, key: string) => statementOf(desk, { step: idOf(desk.ctx.script, "log"), key });
  assert.equal(at(one, "arg:0"), at(two, "arg:0"));
  assert.notEqual(at(one, "note"), at(two, "note"));
});

test("a new name is one that no step makes yet", () => {
  const { script } = deskOf("set $i as 1", "def f $i2", "  log 1", "enddef").ctx;
  assert.equal(freeName(script, "i"), "$i3");
  assert.equal(freeName(script, "item"), "$item");
});
