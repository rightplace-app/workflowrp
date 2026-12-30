import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { makeCatalog } from "./catalog.ts";
import { lines } from "./edit-testing.ts";
import { lineOf, problemsOf, problemsOfPart } from "./problems.ts";
import { readScript, walk } from "./read.ts";

const modules = JSON.parse(readFileSync(new URL("../../vendor/robinpath-react/src/RobinPathNodes/data/nativeModuleMetadata.json", import.meta.url), "utf8")) as typeof import("../../vendor/robinpath-react/entry.js").nativeModules;
const catalog = makeCatalog(modules);

/** All amber lines of a script, each with the first line of its step. */
function told(...text: string[]): string[] {
  const script = readScript(lines(...text));
  const ctx = { script, catalog };
  const all: string[] = [];
  for (const part of script.parts) walk(part, (step) => {
    for (const problem of problemsOf(step, ctx)) all.push(`${script.text.slice(step.head.from, step.head.to)} | ${problem.key} | ${problem.text}`);
  });
  return all;
}
/** Only what is said, for scripts with one step that has something wrong. */
const said = (...text: string[]): string[] => told(...text).map((line) => line.split(" | ").slice(1).join(" | "));

test("a value that is missing", () => {
  assert.deepEqual(said("array.length into $n"), ["arg:0 | Needs a list"]);
  assert.deepEqual(said("log"), ["arg:0 | Needs a value"]);
  assert.deepEqual(said("if", "  log 1", "elseif $a", "  log 2", "endif"), ["0:cond | Needs a condition"]);
  // One value is enough where any number can stand.
  assert.deepEqual(said("array.concat $a into $b", "object.merge $a into $b", "string.concat $a into $b", "math.add 42 into $b"), []);
  assert.deepEqual(said("var $x", "return"), []);
  assert.deepEqual(said("reports.monthly", "f", "math.round 1 into $x"), []);
});

test("a result that nobody keeps", () => {
  const lost = "The result is not kept. Give it a name under \"Save the result as\".";
  const stays = (name: string) => `${name} stays as it is: the result is not kept. Give it a name under "Save the result as".`;
  assert.deepEqual(told("$list = [2, 1]", "array.sort $list", "log $list"), [`array.sort $list | result | ${stays("$list")}`]);
  for (const line of ["array.unshift $x 1", "array.reverse $x", "array.set $x 0 1", "array.flatten $x", "array.pop $x", "math.round $x", "string.toUpperCase $x", "string.replace $x \"a\" \"b\"", "object.merge $x {a: 1}"]) {
    assert.match(said("$x = $given", line, "log $x").join(), /^result \| .*not kept/, line);
  }
  assert.deepEqual(said("array.length [1]", "log \"done\""), [`result | ${lost}`]);
  // A running total: the next round begins with the old sum.
  assert.deepEqual(said("$sum = 0", "for $n in [1, 2]", "  math.add $sum $n", "endfor", "log $sum"), [`result | ${stays("$sum")}`]);
  assert.deepEqual(said("$sum = 0", "do", "  if $sum == 0", "    math.add $sum 1", "  endif", "enddo", "log $sum"), [`result | ${stays("$sum")}`]);
  // A new last value takes the place of the old one.
  assert.deepEqual(told("math.add 1 2", "math.add 3 4", "log $"), [`math.add 1 2 | result | ${lost}`]);
});

test("a result that somebody may still take is not lost", () => {
  const silent: string[][] = [
    ["math.add 1 2", "log $"],
    ["math.add 1 2", "log \"a\"", "log `It is $`"],
    ["math.add 1 2", "if $ > 2", "  log 1", "endif"],
    ["math.add 1 2", "iftrue log 1"],
    ["math.add 1 2", "if $c == 1", "  log $", "endif"],
    ["math.add 1 2", "log $(math.add $ 1)"],
    ["math.add 1 2"],
    ["$list = [1]", "array.push $list 2", "log $list"],
    ["def f $a", "  math.add $a 1", "enddef", "f 1 into $x"],
    ["def f $a", "  math.add $a 1", "  log \"added\"", "enddef", "f 1 into $x"],
    ["do into $x", "  math.add 1 2", "enddo", "log $x"],
    ["repeat 3 into $x with $i $last", "  math.add $i 1", "endwith", "log $x"],
    ["while $ != 3", "  math.add 1 2", "endwhile", "log 1"],
    ["do", "  json.parse $text", "catch $e", "  log \"no JSON\"", "enddo", "log 1"],
    ["http.get \"https://example.com\"", "log 1"],
    ["rightplace.sync $list", "log 1"],
    ["time.sleep 5", "log 1"],
    ["on \"go\"", "  math.add $1 1", "  log \"added\"", "endon", "emit \"go\" 1", "log $"],
  ];
  for (const text of silent) assert.deepEqual(told(...text), [], text.join("\n"));
});

test("a value given by its name to a step that knows no names", () => {
  assert.deepEqual(said("math.add a=5 b=3 into $x"), ["named:a | This step does not know \"a=\". Write the value alone, in its place.", "named:b | This step does not know \"b=\". Write the value alone, in its place."]);
  assert.deepEqual(said("http.get url=\"https://example.com\""), ["named:url | This step does not know \"url=\". Write the value alone, in its place."]);
  assert.deepEqual(said("def f $a", "  return $a", "enddef", "f a=1 into $x", "reports.monthly format=\"pdf\""), []);
});

test("array.push changes only a plain name", () => {
  const [line, ...more] = said("$order = {items: [1]}", "array.push $order.items 2", "log $order");
  assert.deepEqual(more, []);
  assert.equal(line, "arg:0 | $order.items does not change here: the language adds only to a name without a dot or a place behind it. Write: $order.items = array.push $order.items 2");
  assert.deepEqual(said("$order = {items: [1]}", "$order.items = array.push $order.items 2", "log $order"), []);
  assert.deepEqual(said("$order = {items: [1]}", "array.push $order.items 2 into $all", "log $all"), ["arg:0 | The list in $order.items is not taken here: $all gets only the new item. Write: $all = array.push $order.items 2"]);
  assert.deepEqual(said("$order = {items: [1]}", "$all = array.push $order.items 2", "log $all"), []);
  assert.deepEqual(said("array.push $ 2 into $x"), ["arg:0 | This adds nothing to the last value. Give that list a name first."]);
});

test("steps inside that never run", () => {
  assert.deepEqual(said("$l = [1]", "array.push $l 1 with $x", "  log $x", "endwith"), [" | The steps inside never run: \"array.push\" does nothing with them."]);
  assert.deepEqual(said("def f", "  return 1", "enddef", "f with", "  log 1", "endwith").length, 1);
  assert.deepEqual(said("repeat 3 with $i", "  log $i", "endwith", "repeat(3) with $i", "  log $i", "endwith", "rightplace.each $l with $x", "  log $x", "endwith"), []);
  assert.deepEqual(said("repeat 3", "log 1"), [" | There are no steps to repeat. Write \"with\" at the end of this line, and \"endwith\" below the steps."]);
});

test("functions that are not there where they are called, or never", () => {
  const f = ["def f", "  log 1", "enddef"];
  assert.deepEqual(said("f", ...f), [" | The function \"f\" stands further down, so it is not there yet. Move it above this step."]);
  assert.deepEqual(told("def h", "  def inner", "    log 1", "  enddef", "  inner", "enddef", "h", "inner"), ["inner |  | The function \"inner\" is not known here: it is made inside of another block, and only there."]);
  assert.deepEqual(said("def f", "  g", "enddef", "def g", "  log 1", "enddef", "f"), []);
  assert.deepEqual(said("def print $x", "  return $x", "enddef", "print 1"), [" | This is the \"print\" of the language, not your function. Give the function another name."]);

  const parts = (...text: string[]) => {
    const script = readScript(lines(...text));
    return script.parts.map((part) => problemsOfPart(part, { script, catalog }).join());
  };
  assert.deepEqual(parts("def print $x", "  return $x", "enddef"), ["", "The language has a step \"print\" of its own and always takes that one. Give the function another name."]);
  assert.deepEqual(parts(...f, ...f, "f"), ["", "Another function \"f\" stands further down and takes its place, so this one never runs.", ""]);
  assert.deepEqual(parts(...f, "f", ...f, "f"), ["", "", ""]);
});

test("a call that does not fit what the function takes", () => {
  const tax = (...params: string[]) => [["def tax", ...params].join(" "), "  log \"tax\"", "enddef"];
  // An input was added: the calls stay as they were.
  assert.deepEqual(said(...tax("$gross", "$rate"), "tax 100", "$x = tax(100)", "tax 100 rate=7", "tax rate=7"), [
    "arg:1 | Needs a value for \"rate\"", "arg:1 | Needs a value for \"rate\"", "arg:0 | Needs a value for \"gross\"",
  ]);
  // One was taken away.
  assert.deepEqual(said(...tax("$gross"), "tax 100 7"), ["arg:1 | The function \"tax\" takes only one value, so 7 is not used."]);
  assert.deepEqual(said(...tax(), "tax 100"), ["arg:0 | The function \"tax\" takes nothing, so 100 is not used."]);
  assert.deepEqual(said(...tax("$gross"), "tax 100 rate=7"), ["named:rate | The function \"tax\" does not take \"rate\", so this value is not used."]);
  // In a value and in a condition.
  assert.deepEqual(said(...tax("$gross", "$rate"), "$x = 1 + tax(100)", "if tax(100) > 5", "endif"), [
    "value | Needs a value for \"rate\" of \"tax\"", "0:cond | Needs a value for \"rate\" of \"tax\"",
  ]);
  assert.equal(lineOf([{ key: "arg:0", text: "Needs a value for \"a\"" }, { key: "arg:1", text: "Needs a value for \"b\"" }]), "Needs a value for \"a\" and a value for \"b\"");
});

test("a call is right when the function can do without the value, or reads it in another way", () => {
  const silent: string[][] = [
    ["def f $a $b", "  default $b 3", "  log $a $b", "enddef", "f 1"],
    ["def f $a $b", "  if $b == null", "    log $a", "  endif", "enddef", "f 1"],
    ["def f $a $b", "  if $a > 1 and not $b", "    log $a", "  endif", "enddef", "f 1"],
    ["def f", "  log $1 $2", "enddef", "f 1 2"],
    ["def f $a", "  log $a $2", "enddef", "f 1 2"],
    ["def f $a", "  log $a $args.b", "enddef", "f 1 b=2"],
    ["def f $a", "  log $a", "enddef", "f a=1", "f($a=1)"],
    ["def f $a", "  log $a", "enddef", "meta f \"author\" \"Kim\"", "set $who as getMeta f \"author\"", "log $who"],
  ];
  for (const text of silent) assert.deepEqual(told(...text), [], text.join("\n"));
});

test("an event that nobody can hear", () => {
  const on = ["on \"go\"", "  log 1", "endon"];
  assert.deepEqual(said(...on, "def f", "  emit \"go\"", "enddef", "f"), ["event | Nothing hears this: what is sent inside of a function stays in there."]);
  assert.deepEqual(said(...on, "repeat 2 with", "  emit \"go\"", "endwith"), ["event | Nothing hears this: what is sent inside of \"Repeat\" stays in there."]);
  assert.deepEqual(said("$a = 1", ...on, "do $a", "  emit \"go\"", "enddo"), ["event | Nothing hears this: what is sent inside of a \"Do group\" that knows only some names stays in there."]);
  assert.deepEqual(said("emit \"go\"", ...on), ["event | Nothing hears this: the steps for \"go\" stand further down, so they are not there yet."]);
  // An event nobody in the script waits for may be meant for somebody else.
  assert.deepEqual(said(...on, "do", "  emit \"go\"", "enddo", "emit \"other\""), []);
});

test("break and continue that do not leave the loop", () => {
  const lost = " | There is no loop here to leave. The workflow stops with an error.";
  const failure = " | In \"Try\" this counts as a failure: \"If it fails\" runs, and the loop goes on.";
  assert.deepEqual(said("break"), [lost]);
  assert.deepEqual(said("if $a == 1", "  continue", "endif"), [lost]);
  assert.deepEqual(said("for $i in [1]", "  do", "    break", "  catch $e", "    log $e", "  enddo", "endfor"), [failure]);
  assert.deepEqual(said("for $i in [1]", "  do", "    log 1", "  catch $e", "    break", "  enddo", "  do", "    break", "  enddo", "endfor"), []);
  assert.deepEqual(said("for $i in [1]", "  repeat 2 with", "    break", "  endwith", "endfor"), [" | \"Repeat\" can not be left early. Take \"Count\" for that."]);
  // Who calls the function may have a loop.
  assert.deepEqual(said("def f", "  break", "enddef"), []);
});

test("a name that should keep its value", () => {
  assert.deepEqual(said("const $rate 1", "$rate = 2"), ["name | $rate gets a new value here, though step 1 says to keep it."]);
});

test("a count that never runs", () => {
  assert.deepEqual(said("for $i from 5 to 1 by 1", "endfor"), ["by | No round runs: from 5 in steps of 1 the count never gets to 1. Leave \"By\" empty, and it counts down."]);
  assert.deepEqual(said("for $i in range 5 1", "endfor"), ["list | No round runs: from 5 in steps of 1 the count never gets to 1. Write: range 5 1 -1"]);
  assert.equal(said("for $i from 1 to 5 by 0.5", "endfor").length, 1);
  assert.deepEqual(said("for $i from 5 to 1", "endfor", "for $i from 5 to 1 by -1", "endfor", "for $i in array.range 5 1", "endfor", "for $i from $a to 1 by 1", "endfor", "for $i from 1 to 1 by 1", "endfor"), []);
});

test("what the language can not read", () => {
  assert.deepEqual(said("log 1, 2"), [" | Between the values stands no comma. Write them side by side."]);
  assert.deepEqual(said("if !$a", "  log 1", "endif"), ["0:cond | The language does not know \"!\". Write \"not\" instead."]);
  assert.deepEqual(said("if $a contains \"b\"", "  log 1", "endif"), ["0:cond | The language can not read this condition. Write: string.contains $a \"b\""]);
  assert.deepEqual(said("while $a is 1", "  log 1", "endwhile"), ["cond | The language can not read this condition. Write \"==\" instead of \"is\"."]);
  assert.deepEqual(said("ask $question into $x"), ["question | Here only a text in quotes can stand, no name and no calculation."]);
  assert.deepEqual(said("if $a == 1 and not $b", "  log [1, 2] {a: 1}", "endif", "emit go 1"), []);
});

test("\"not\" that takes only the value behind it", () => {
  assert.deepEqual(said("if not $status == \"paid\"", "  log 1", "endif"), ["0:cond | \"not\" takes only $status here. For the opposite of all of it write: not ($status == \"paid\")"]);
  assert.deepEqual(said("if not ($status == \"paid\")", "  log 1", "endif", "if not $a == $b", "  log 1", "endif"), []);
});

test("several lines are one text", () => {
  assert.equal(lineOf([{ key: "a", text: "Needs a name" }, { key: "b", text: "Needs a list" }, { key: "c", text: "Needs a list" }]), "Needs a name and a list");
  assert.equal(lineOf([{ key: "", text: "One is wrong." }, { key: "b", text: "Needs a list" }]), "Needs a list. One is wrong.");
  assert.equal(lineOf([]), "");
});
