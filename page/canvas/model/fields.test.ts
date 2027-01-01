import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { makeCatalog } from "./catalog.ts";
import type { CatalogStep, ValueType } from "./catalog.ts";
import { removeValue, setName, setResult, setValue, setWayName } from "./edit-values.ts";
import type { NamePlace } from "./edit-values.ts";
import { draftFields, fieldsOf, problemsOf, resultField } from "./fields.ts";
import type { Field } from "./fields.ts";
import { readScript, stepsOf } from "./read.ts";
import { sentence, waySentence } from "./sentence.ts";
import type { Ctx } from "./sentence.ts";
import type { Step } from "./types.ts";

const modules = JSON.parse(readFileSync(new URL("../../vendor/robinpath-react/src/RobinPathNodes/data/nativeModuleMetadata.json", import.meta.url), "utf8")) as typeof import("../../vendor/robinpath-react/entry.js").nativeModules;
const catalog = makeCatalog(modules);

/** The step at this place of main. */
function at(text: string, index = 0): { step: Step; ctx: Ctx } {
  const ctx: Ctx = { script: readScript(text), catalog };
  return { ctx, step: stepsOf(ctx.script.parts[0].list)[index] };
}
const fields = (text: string): Field[] => {
  const { step, ctx } = at(text);
  return fieldsOf(step, ctx);
};
const entry = (id: string): CatalogStep => catalog.byId.get(id) ?? assert.fail(`${id} is not in the catalog`);

/** A step, and its fields as the panel shows them. Nothing behind the colon: an empty field. */
const STEPS: [script: string, fields: string[]][] = [
  ["set $taxRate as 0.1", ["Name: $taxRate", "Value: 0.1", "If empty: "]],
  ["$order.total = $a + 1", ["Name: $order.total", "Value: $a + 1", "If empty: "]],
  ["const $x = 5", ["Name: $x", "Value: 5"]],
  ["default $x as 5", ["Name: $x", "Value: 5"]],
  ["default $x as $a $b", ["Name: $x", "Value: $a", "If empty: $b"]],
  ["var $x", ["Name: $x", "Value: "]],
  ["math.multiply $a.total $rate into $tax", ["Numbers: $a.total", "Numbers: $rate"]],
  ["math.add $next 1", ["Numbers: 1", "Numbers: $next"]],
  ["math.subtract $left 1", ["Take away: 1", "From: $left"]],
  ["math.subtract $left 1 2", ["Take away: 1", "From: $left", "Value 3: 2"]],
  ["math.round $x", ["Number: $x", "Places: "]],
  ["file.write $path $text", ["Text: $text", "File: $path"]],
  ["array.length", ["List: "]],
  ["time.addDays $date", ["Days: ", "Date: $date"]],
  ["http.post \"https://example.com\" $body", ["Body: $body", "Address: \"https://example.com\"", "Headers: "]],
  ["http.get url=\"https://example.com\"", ["Address: ", "Headers: ", "Url: \"https://example.com\""]],
  ["log \"a\"", ["Value: \"a\""]],
  ["log \"a\" $b", ["Values: \"a\"", "Values: $b"]],
  ["emit \"done\"", ["Event: \"done\""]],
  ["emit \"done\" $a", ["Event: \"done\"", "Value: $a"]],
  ["for $o in $list\nendfor", ["Each item is called: $o", "Take the items of: $list", "Place: "]],
  ["for $o in $list key $i\nendfor", ["Each item is called: $o", "Take the items of: $list", "Place: $i"]],
  ["for $i from 1 to 10\nendfor", ["Each number is called: $i", "From: 1", "To: 10", "By: "]],
  ["for $i from 1 to 10 by 2\nendfor", ["Each number is called: $i", "From: 1", "To: 10", "By: 2"]],
  ["repeat 3\n  log 1\nendrepeat", ["Times: 3"]],
  ["repeat 3 with\n  log 1\nendwith", ["Times: 3", "The round is called: "]],
  ["repeat 3 with $i\n  log $i\nendwith", ["Times: 3", "The round is called: $i", "The result before is called: "]],
  ["repeat 3 into $r with $i $last\n  log $i\nendwith", ["Times: 3", "The round is called: $i", "The result before is called: $last"]],
  ["repeat(3) with $i\n  log $i\nendwith", ["Times: 3", "The round is called: $i", "The result before is called: "]],
  ["rightplace.each $list with $x $n into $y\n  log $x\nendwith", ["Value: $list", "Value 1 is called: $x", "Value 2 is called: $n", "Save each result as: $y"]],
  ["do $a $b\n  log $a\nenddo", ["It knows only: $a", "It knows only: $b"]],
  ["together\n  do $a into $x\n    log $a\n  enddo\n  do\n    log 2\n  enddo\nendtogether", ["Lane 1 knows only: $a", "Save the result of lane 1 as: $x", "Save the result of lane 2 as: "]],
  ["while $left > 0\nendwhile", ["Go on while: $left > 0"]],
  ["if $a == 1\n  log 1\nelseif not $b\n  log 2\nelse\n  log 3\nendif", ["Go this way when: $a == 1", "Or this way when: not $b"]],
  ["do\n  log 1\ncatch $e\n  log 2\nenddo", ["The error is called: $e"]],
  ["do\n  log 1\ncatch\n  log 2\nenddo", ["The error is called: "]],
  ["do catch $e\n  log 1\nenddo", ["The error is called: $e"]],
  ["do \"Load the orders\"\n  log 1\nenddo", ["Name: \"Load the orders\""]],
  ["do\n  log 1\nenddo", []],
  ["together\n  log 1\nendtogether", []],
  ["break", []],
  ["return", ["Value: "]],
  ["return $invoice", ["Value: $invoice"]],
  ["ask \"Send?\" from \"Kai\" as json like {\"a\": 1}", ["Prompt: \"Send?\"", "Answered by: \"Kai\"", "Comes back as: json", "What it looks like: {\"a\": 1}"]],
  ["ask \"Send?\"", ["Prompt: \"Send?\"", "Answered by: ", "Comes back as: ", "What it looks like: "]],
  ["approve \"Send\"", ["Question: \"Send\"", "Detail: ", "The person also chooses: "]],
  ["approve \"Send\" \"3 invoices\"", ["Question: \"Send\"", "Detail: \"3 invoices\"", "The person also chooses: "]],
  ["approve \"Save\" choose \"docs\" into $d", ["Question: \"Save\"", "Detail: ", "The person also chooses: \"docs\""]],
  ["think \"fast\" memory \"orders\" into $t\n  Say hello\n    to all\nendthink", ["Model: \"fast\"", "Instruction: Say hello\n  to all", "Memory: \"orders\"", "Second model: ", "Save its thinking as: "]],
  ["remember \"tax\" \"0.1\"", ["Name: \"tax\"", "Text: \"0.1\""]],
  ["unremember \"tax\"", ["Name: \"tax\""]],
  ["import \"prices\"", ["File: \"prices\"", "Name here: "]],
  ["import \"prices\" as p", ["File: \"prices\"", "Name here: p"]],
  ["$total", ["Value: $total"]],
  ["reports.monthly $month format=\"pdf\"", ["Value: $month", "Format: \"pdf\""]],
  ["reports.monthly $month $orders", ["Value 1: $month", "Value 2: $orders"]],
  ["f $x\ndef f $order $number\n  return $order\nenddef", ["Order: $x", "Number: "]],
  ["f $x $number=5\ndef f $order $number\n  return $order\nenddef", ["Order: $x", "Number: 5"]],
  ["$x = = 5", []],
];

test("each kind of step has its fields, in the order of its sentence", () => {
  for (const [text, expected] of STEPS) assert.deepEqual(fields(text).map(({ label, text: value }) => `${label}: ${value}`), expected, text);
});

test("card and panel call a value by the same key", () => {
  for (const [text] of STEPS) {
    const { step, ctx } = at(text);
    const { atoms: own, rows = [] } = sentence(step, ctx);
    const atoms = [...own, ...step.ways.flatMap((way) => waySentence(step, way, ctx))];
    const known = new Set(fieldsOf(step, ctx).map((field) => field.key));
    for (const { key } of [...atoms, ...rows.map((row) => row.atom)]) assert.ok(key === undefined || known.has(key), `${text}: ${key} has no field`);
  }
});

/** Something this kind of value could be. */
const SOME: Record<ValueType, string> = { any: "\"a\"", text: "\"a\"", number: "2", flag: "true", list: "[1]", object: "{a: 1}", name: "$n1", condition: "$n1", date: "\"2026-12-28\"" };

const nameOfWay = (step: Step, { script }: Ctx, { way, index }: NonNullable<Field["way"]>, name: string | null) =>
  index === undefined ? setResult(script, step.id, name, way) : setWayName(script, step.id, way, index, name);

test("what a field offers can be done: an empty one can be filled, a removable one can go", () => {
  for (const [text] of STEPS) {
    const { step, ctx } = at(text);
    const all = fieldsOf(step, ctx);
    const args = all.filter((field) => field.slot && field.key.startsWith("arg:")).length;
    for (const field of all) {
      const told = `${text}: ${field.label}`;
      const isName = ["name", "key", "error"].includes(field.key) && field.slot === null;
      if (field.text === "") {
        // Values without a name are filled one after the other.
        if (field.key.startsWith("arg:") && field.key !== `arg:${args}`) continue;
        const edit = field.way ? nameOfWay(step, ctx, field.way, SOME.name) : isName ? setName(ctx.script, step.id, SOME.name, field.key as NamePlace) : setValue(ctx.script, step.id, field.key, field.key === "alias" ? "p" : field.key === "as" ? "json" : SOME[field.type]);
        assert.ok(edit.ok, `${told}: ${edit.ok ? "" : edit.why}`);
      } else if (field.removable) {
        const edit = field.way ? nameOfWay(step, ctx, field.way, null) : isName ? setName(ctx.script, step.id, null, field.key as NamePlace) : removeValue(ctx.script, step.id, field.key);
        assert.ok(edit.ok, `${told}: ${edit.ok ? "" : edit.why}`);
      }
    }
  }
});

test("values that can be any number: they can go down to the smallest number, and move where their order counts", () => {
  const all: [text: string, removable: boolean, movable: boolean][] = [
    ["log 1", false, false],
    ["log 1 2", true, true],
    ["math.add 1 2", false, false],
    ["math.add 1 2 3", true, false],
    ["string.concat \"a\" \"b\"", false, true],
    ["array.create 1", true, false],
    ["emit \"done\" 1", true, false],
    ["emit \"done\" 1 2", true, true],
  ];
  for (const [text, removable, movable] of all) {
    for (const field of fields(text).filter((one) => one.key.startsWith("arg:"))) assert.deepEqual([field.many, field.removable, field.movable === true], [true, removable, movable], text);
  }
  assert.equal(fields("file.write $a $b").some((field) => field.many), false);
});

test("what a step needs and does not have is said in a few words", () => {
  const all: [text: string, problems: string[]][] = [
    ["array.length", ["arg:0 Needs a list"]],
    ["time.addDays $date", ["arg:1 Needs a number"]],
    // One number is enough to add; a new step asks for two.
    ["math.add $a", []],
    ["log", ["arg:0 Needs a value"]],
    ["if\n  log 1\nelseif $a\n  log 2\nendif", ["0:cond Needs a condition"]],
    ["while\nendwhile", ["cond Needs a condition"]],
    ["for $o in\nendfor", ["list Needs a list"]],
    ["think into $x\nendthink", ["text Needs a text"]],
    ["def f $order\n  return 1\nenddef\nf", ["arg:0 Needs a value for \"order\""]],
    // Nothing is said where it is not certain, and where a value may be left out.
    ["reports.monthly", []],
    ["def f $order\n  default $order 1\n  return $order\nenddef\nf", []],
    ["do\n  log 1\ncatch\n  log 2\nenddo", ["error Needs a name"]],
    ["var $x", []],
    ["return", []],
    ["math.round $x", []],
    ["ask \"Send?\"", []],
  ];
  for (const [text, expected] of all) {
    const { step, ctx } = at(text);
    assert.deepEqual(problemsOf(step, ctx).map(({ key, text: told }) => `${key} ${told}`), expected, text);
  }
});

test("the result: its name, or a free one to offer; no field where nothing is given back", () => {
  const result = (text: string, index = 0) => {
    const { step, ctx } = at(text, index);
    const field = resultField(step, ctx);
    return field && [field.text, field.proposed, field.removable];
  };
  assert.deepEqual(result("array.length $a"), ["", "$count", false]);
  assert.deepEqual(result("array.length $a into $count"), ["$count", "$count", true]);
  assert.deepEqual(result("array.length $a into $count\narray.length $b", 1), ["", "$count2", false]);
  assert.deepEqual(result("$count = 1\nfor $count2 in $a\nendfor\narray.length $b", 2), ["", "$count3", false]);
  // A function has names of its own.
  assert.deepEqual(result("array.length $a\ndef f $count\n  return $count\nenddef"), ["", "$count", false]);
  assert.deepEqual(result("$total"), ["", "$result", false]);
  assert.deepEqual(result("f 1\ndef f $a\n  return $a\nenddef"), ["", "$result", false]);
  assert.deepEqual(result("ask \"Send?\" into $yes"), ["$yes", "$answer", true]);
  assert.deepEqual(result("do\n  log 1\nenddo"), ["", "$result", false]);
  for (const text of ["set $x as 1", "log 1", "emit \"a\"", "if $a\n  log 1\nendif", "for $a in $b\nendfor", "time.sleep 5", "return 1", "remember \"a\" \"b\"", "approve \"a\"", "wait 5", "$x = = 5"]) assert.equal(result(text), null, text);
  // What stands in the script is never hidden.
  assert.deepEqual(result("approve \"a\" choose \"docs\" into $d"), ["$d", "$result", false]);
});

test("a step that is not in the script yet has the same fields", () => {
  const draft = (id: string, values: Record<string, string> = {}) => draftFields(entry(id), values).map(({ key, label, text, required }) => [key, label, text, required]);
  assert.deepEqual(draft("time.addDays", { "arg:1": "14" }), [["arg:1", "Days", "14", true], ["arg:0", "Date", "", true]]);
  assert.deepEqual(draft("math.multiply"), [["arg:0", "Numbers", "", true], ["arg:1", "Numbers", "", true]]);
  assert.deepEqual(draft("if", { cond: "$a" }), [["0:cond", "Go this way when", "$a", true]]);
  assert.deepEqual(draft("for", { item: "$o" }), [["name", "Each item is called", "$o", false], ["list", "Take the items of", "", true], ["key", "Place", "", false]], "it is named after its list");
  assert.deepEqual(draft("for", { list: "$orders" })[0], ["name", "Each item is called", "", true]);
  assert.deepEqual(draft("break"), []);
});
