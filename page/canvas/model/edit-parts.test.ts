import assert from "node:assert/strict";
import { test } from "node:test";
import { renameName, renameReads, uses } from "./edit-names.ts";
import { addPart, addSection, intoFunction, purposeOf, removePart, removePurpose, removeSection, renamePart, setParams, setSection, usesOfPart } from "./edit-parts.ts";
import { idOf, lines, listOf, read, SAMPLE, take, undone, whyOf } from "./edit-testing.ts";
import { makesOf, missing, namesAt, readsOf } from "./names.ts";
import { findStep, placeOfStep, readScript, stepsOf, walk } from "./read.ts";
import type { Script } from "./types.ts";

const main = (at: number) => ({ list: "main", at });

/* ---------------------------------------------------------------- headings */

test("a heading has an empty line around it, and is never the note of a step", () => {
  const script = read("log 1", "log 2");
  const edit = addSection(script, main(1), "Load\nthe orders");
  const after = take(script, edit);
  assert.equal(after.text, lines("log 1", "", "# Load", "# the orders", "", "log 2"));
  assert.deepEqual(after.parts[0].list.items.map((item) => item.type), ["step", "section", "step"]);
  assert.deepEqual(edit.ok && edit.made, [lines("log 1", "").length]);
  const id = idOf(after, "# Load");
  const changed = take(after, setSection(after, id, "Read"));
  assert.equal(changed.text, lines("log 1", "", "# Read", "", "log 2"));
  assert.equal(idOf(changed, "# Read"), id);
  assert.equal(take(changed, removeSection(changed, id)).text, lines("log 1", "", "log 2"));
  whyOf(addSection(script, main(0), " "));
  whyOf(setSection(after, id, ""));
  whyOf(setSection(after, idOf(after, "log 1"), "x"));
  whyOf(removeSection(after, "nobody"));
});

test("a heading at the top, at the end and in a block", () => {
  const script = read("log 1", "if $a then", "  log 2", "endif");
  assert.equal(take(script, addSection(script, main(0), "Top")).text, lines("# Top", "", "log 1", "if $a then", "  log 2", "endif"));
  assert.equal(take(script, addSection(script, main(2), "End")).text, lines("log 1", "if $a then", "  log 2", "endif", "", "# End"));
  const inside = take(script, addSection(script, { list: listOf(script, "if"), at: 0 }, "In"));
  assert.equal(inside.text, lines("log 1", "if $a then", "  # In", "", "  log 2", "endif"));
  assert.equal(take(inside, removeSection(inside, idOf(inside, "# In"))).text, script.text);
});

/* ------------------------------------------------------ functions, events */

test("a new function stands above the steps, a new event behind the last part", () => {
  const script = read("log 1");
  const edit = addPart(script, "def", "makeInvoice", ["order", "$number"]);
  const once = take(script, edit);
  assert.equal(once.text, lines("def makeInvoice $order $number", "", "enddef", "", "log 1"));
  assert.deepEqual(edit.ok && edit.made, [0]);
  const twice = take(once, addPart(once, "on", "orders.invoiced"));
  assert.equal(twice.text, lines("def makeInvoice $order $number", "", "enddef", "", 'on "orders.invoiced"', "", "endon", "", "log 1"));
  assert.deepEqual(twice.parts.map((part) => part.name), ["main", "makeInvoice", "orders.invoiced"]);
  const close = read("def f", "  log 1", "enddef", "log 2");
  assert.equal(take(close, addPart(close, "def", "g")).text, lines("def f", "  log 1", "enddef", "", "def g", "", "enddef", "", "log 2"));
  const imports = read('import "a"', "log 1");
  assert.equal(take(imports, addPart(imports, "def", "g")).text, lines('import "a"', "", "def g", "", "enddef", "", "log 1"));
  assert.equal(take(readScript(""), addPart(readScript(""), "def", "g")).text, lines("def g", "", "enddef"));
});

test("a new part stands above the steps that need it, and below what belongs to the top of the script", () => {
  const put = (kind: "def" | "on", name: string, ...all: string[]) => {
    const script = read(...all);
    return take(script, addPart(script, kind, name)).text;
  };
  const [g, on] = [["def g", "", "enddef"], ['on "x"', "", "endon"]];
  // The events stand at the end. A function there would not be known yet to the steps above.
  assert.equal(put("def", "g", "log 1", "", 'on "a"', "  log 2", "endon"), lines(...g, "", "log 1", "", 'on "a"', "  log 2", "endon"));
  assert.equal(put("def", "g", "def f", "enddef", "log 1", 'on "a"', "endon"), lines("def f", "enddef", "", ...g, "", "log 1", 'on "a"', "endon"));
  assert.equal(put("def", "g", "log 1", "g 2", "def f", "enddef"), lines(...g, "", "log 1", "g 2", "def f", "enddef"));
  assert.equal(put("on", "x", "log 1", 'on "a"', "endon", "log 2"), lines("log 1", 'on "a"', "endon", "", ...on, "", "log 2"));
  assert.equal(put("on", "x", 'emit "x"', 'on "a"', "endon"), lines(...on, "", 'emit "x"', 'on "a"', "endon"));
  const top = ["# Daily run", "# for Ann", "", 'import "./x.rp" as x', ""];
  assert.equal(put("def", "g", ...top, "set $a as 1"), lines(...top, ...g, "", "set $a as 1"));
  assert.equal(put("def", "g", "# Daily run", "", "set $a as 1"), lines("# Daily run", "", ...g, "", "set $a as 1"));
});

test("a function cannot have a name that means something else", () => {
  const script = read("def f", "  log 1", "enddef");
  for (const name of ["f", "", "if", "log", "a b", "1a", "a.b"]) whyOf(addPart(script, "def", name));
  for (const name of ["wait", "type", "say", "get", "range", "print", "empty", "isNull", "forget", "var", "trigger"]) whyOf(addPart(script, "def", name));
  assert.match(whyOf(renamePart(script, idOf(script, "def f"), "wait")), /is a step already/);
  whyOf(addPart(script, "on", ""));
  whyOf(addPart(script, "def", "g", ["a", "$a"]));
  whyOf(addPart(script, "def", "g", ["a b"]));
});

test("a function gets its new name in every call", () => {
  const script = read(
    "def f $f", "  return $f", "enddef", "f 1 into $x", "log f(2) \"f\" # f", "log `$(f 3) f`", "$y = {f: 1, g: f(4)}", "if f(5) > 1 then f 6", "math.f 1", "f f=1",
  );
  const id = idOf(script, "def f");
  assert.deepEqual(usesOfPart(script, id).map((use) => use.count), [1, 1, 1, 1, 1, 1, 1]);
  const edit = renamePart(script, id, "price");
  assert.equal(
    take(script, edit).text,
    lines("def price $f", "  return $f", "enddef", "price 1 into $x", "log price(2) \"f\" # f", "log `$(price 3) f`", "$y = {f: 1, g: price(4)}", "if price(5) > 1 then price 6", "math.f 1", "price f=1"),
  );
  assert.equal(undone(script, edit), script.text);
  whyOf(renamePart(script, id, "log"));
  whyOf(renamePart(script, id, "end def"));
});

test("an event gets its new name where it is sent", () => {
  const script = read('on "a.b"', "  log 1", "endon", 'emit "a.b" 1', "trigger 'a.b'", 'emit "a.c"', "if $x then", '  emit "a.b"', "endif");
  const id = idOf(script, 'on "a.b"');
  assert.equal(usesOfPart(script, id).length, 3);
  assert.equal(take(script, renamePart(script, id, "it's")).text, lines('on "it\'s"', "  log 1", "endon", 'emit "it\'s" 1', "trigger 'it\\'s'", 'emit "a.c"', "if $x then", '  emit "it\'s"', "endif"));
  assert.match(whyOf(renamePart(script, id, "a.c")), /already/);
  assert.equal(take(script, renamePart(script, id, "a.c", { alone: true })).text, script.text.replace('on "a.b"', 'on "a.c"'));
  const two = read('on "a"', "  log 1", "endon", 'on "a"', "  log 2", "endon");
  assert.match(whyOf(renamePart(two, idOf(two, "on"), "b")), /several places/);
});

test("what a function gets", () => {
  const script = read("def f # c", "  log 1", "enddef");
  const id = idOf(script, "def f");
  const two = take(script, setParams(script, id, ["a", "$b"]));
  assert.equal(two.text, lines("def f $a $b # c", "  log 1", "enddef"));
  assert.equal(take(two, setParams(two, id, ["$b"])).text, lines("def f $b # c", "  log 1", "enddef"));
  assert.equal(take(two, setParams(two, id, [])).text, script.text);
  whyOf(setParams(two, id, ["$a", "a"]));
});

test("a function that is still called is only deleted when that is meant", () => {
  const script = read("log 1", "", "# why", "def f", "  f", "enddef", "", "f");
  const id = idOf(script, "def f");
  assert.match(whyOf(removePart(script, id)), /^One step still calls "f"/);
  assert.equal(take(script, removePart(script, id, { lose: true })).text, lines("log 1", "", "f"));
  const free = read("def f", "  f", "enddef", "log 1");
  assert.equal(take(free, removePart(free, idOf(free, "def f"))).text, "log 1\n");
  whyOf(removePart(script, "main"));
});

/* ------------------------------------------------- steps into a function */

/** Puts the steps that begin with these letters into a function, and compares what the reader says before and after. */
function gone(script: Script, name: string, ...starts: string[]): Script {
  const ids = starts.map((start) => idOf(script, start));
  const edit = intoFunction(script, ids, name);
  const after = take(script, edit);
  assert.equal(undone(script, edit), script.text);
  const part = after.parts.find((one) => one.name === name)!;
  for (const id of ids) assert.equal(placeOfStep(after, id)?.part, part, "a step is the same one in the function");
  // No step lacks a name that it had before.
  const lacks = (one: Script) => [...missing(one)].filter(([id]) => findStep(script, id)).map(([id, names]) => [id, ...names].join(" ")).sort();
  assert.deepEqual(lacks(after).filter((one) => !lacks(script).includes(one)), []);
  return after;
}

const callOf = (script: Script, name: string) => {
  let call = "";
  for (const part of script.parts) walk(part, (step) => void (step.kind === "call" && step.name === name && (call = script.text.slice(step.text.from, step.text.to))));
  return call;
};

test("steps go into a function: what they read becomes what it gets, what is read behind them becomes what it returns", () => {
  const script = read(
    "set $rate as 0.1", "set $order as {total: 100}", "", "# why", '@title "Tax"', "math.multiply $order.total $rate into $tax  # rounded later", "", "# between", "math.add $order.total $tax into $gross", "log $gross",
  );
  const after = gone(script, "grossOf", "math.multiply", "math.add");
  assert.equal(
    after.text,
    lines(
      "def grossOf $order $rate", "  # why", '  @title "Tax"', "  math.multiply $order.total $rate into $tax  # rounded later", "", "  # between", "  math.add $order.total $tax into $gross", "  return $gross", "enddef", "",
      "set $rate as 0.1", "set $order as {total: 100}", "", "grossOf $order $rate into $gross", "log $gross",
    ),
  );
  const call = stepsOf(after.parts[0].list)[2];
  assert.deepEqual([readsOf(after, call), makesOf(call)], [["$order", "$rate"], ["$gross"]]);
  assert.deepEqual(namesAt(after, idOf(after, "log $gross")).map((one) => one.name), ["$gross", "$order", "$rate"]);
  assert.equal(after.parts[1].note, null);
});

test("the sample of the design: the steps of a branch, and the label for undo", () => {
  const script = readScript(SAMPLE);
  const edit = intoFunction(script, [idOf(script, 'log "A busy day"'), idOf(script, "math.add $count")], "greet");
  assert.equal(edit.ok && edit.label, 'Put 2 steps into the function "greet"');
  assert.equal(edit.ok && edit.made.length, 2);
  const after = take(script, edit);
  assert.match(after.text, /enddef\n\ndef greet \$count\n  log "A busy day"\n  math.add \$count 1 into \$next\nenddef\n\nif \$count > 10 && \$taxRate > 0\n  greet \$count\nelseif/);
});

test("nothing is read and nothing comes back: a function without either", () => {
  assert.equal(gone(read('log "a"', 'log "b"', "log 3"), "greet", 'log "a"', 'log "b"').text, lines("def greet", '  log "a"', '  log "b"', "enddef", "", "greet", "log 3"));
  // A script without a line break at its end keeps it so.
  assert.equal(gone(readScript('log "a"\nlog "b"'), "greet", 'log "b"').text, 'def greet\n  log "b"\nenddef\n\nlog "a"\ngreet');
});

test("a function stands above what calls it, also when that is another function or an event", () => {
  const def = read("log 0", "def outer $n", "  math.add $n 1 into $m", "  return $m", "enddef", "outer 1");
  assert.equal(
    gone(def, "plus", "math.add").text,
    lines("def plus $n", "  math.add $n 1 into $m", "  return $m", "enddef", "", "log 0", "def outer $n", "  plus $n into $m", "  return $m", "enddef", "outer 1"),
  );
  const late = read("def a", "enddef", "log 1", "def b", "enddef", "log 2");
  assert.equal(gone(late, "c", "log 1").text, lines("def a", "enddef", "", "def c", "  log 1", "enddef", "", "c", "def b", "enddef", "log 2"));
  const on = read("set $rate as 2", 'on "paid"', "  log $rate", "endon");
  assert.equal(gone(on, "tell", "log $rate").text, lines("def tell $rate", "  log $rate", "enddef", "", "set $rate as 2", 'on "paid"', "  tell $rate", "endon"));
});

test("blocks go along with all that is in them, and what a loop makes for itself is not asked for", () => {
  const script = read("set $list as [1, 2]", "set $sum as 0", "for $n in $list", "  # adds up", "  set $sum as $sum + $n", "endfor", "log $sum");
  assert.equal(
    gone(script, "total", "for $n").text,
    lines("def total $list $sum", "  for $n in $list", "    # adds up", "    set $sum as $sum + $n", "  endfor", "  return $sum", "enddef", "", "set $list as [1, 2]", "set $sum as 0", "total $list $sum into $sum", "log $sum"),
  );
  assert.equal(callOf(gone(read("set $list as [1]", "set $sum as 0", "for $n in $list", "  set $sum as $sum + $n", "endfor", "log $sum"), "total", "set $sum", "for $n"), "total"), "total $list into $sum");
});

test("what is made only sometimes keeps the value from before", () => {
  const script = read("set $fee as 1", "set $late as true", "if $late then", "  set $fee as 5", "endif", "log $fee");
  assert.equal(callOf(gone(script, "feeOf", "if $late"), "feeOf"), "feeOf $late $fee into $fee");
  // There is no value from before, so none is asked for.
  assert.equal(callOf(gone(read("set $late as true", "if $late then", "  set $fee as 5", "endif", "log $fee"), "feeOf", "if $late"), "feeOf"), "feeOf $late into $fee");
});

test("a running total inside a loop goes in and comes back", () => {
  const script = read("set $n as 1", "for $o in [1, 2]", "  log $n", "  math.add $n 1 into $n", "endfor");
  assert.equal(callOf(gone(script, "next", "math.add"), "next"), "next $n into $n");
  const alone = read("for $o in [1, 2]", "  if $o == 1 then", "    set $first as $o", "  endif", "  log $first", "endfor");
  assert.equal(callOf(gone(alone, "f", "if $o", "log $first"), "f"), "f $o $first into $first");
});

test("a list that grows, a part of an object, a name in a text and in what is said to the model", () => {
  const grows = read("set $all as []", "array.push $all 1", "log $all");
  assert.equal(callOf(gone(grows, "grow", "array.push"), "grow"), "grow $all into $all");
  const part = read("set $o as {}", "$o.total = 5", "log $o.total");
  assert.equal(callOf(gone(part, "fill", "$o.total"), "fill"), "fill $o into $o");
  const text = read("set $who as 1", "set $what as 2", 'log `Hello $who` "$what"', "think into $t", "  Say $what", "endthink", "log $t");
  assert.equal(callOf(gone(text, "say2", "log `Hello", "think"), "say2"), "say2 $who $what into $t");
});

test("a name that nobody makes is handed on, so that one is told where the function is called", () => {
  const after = gone(read("log $rate"), "tell", "log $rate");
  assert.equal(after.text, lines("def tell $rate", "  log $rate", "enddef", "", "tell $rate"));
  assert.deepEqual([...missing(after).values()], [["$rate"]]);
});

test("a step on the line of its condition, and a lane that is one step", () => {
  assert.equal(gone(read("set $a as 1", "if $a then log $a else log 2"), "tell", "log $a").text, lines("def tell $a", "  log $a", "enddef", "", "set $a as 1", "if $a then", "  tell $a", "else", "  log 2", "endif"));
  assert.equal(gone(read("together", "  log 1", "  log 2", "endtogether"), "one", "log 1").text, lines("def one", "  log 1", "enddef", "", "together", "  one", "  log 2", "endtogether"));
});

test("a heading between the steps goes along", () => {
  assert.equal(gone(read("log 1", "", "# Part two", "", "log 2", "log 3"), "both", "log 1", "log 2").text, lines("def both", "  log 1", "", "  # Part two", "", "  log 2", "enddef", "", "both", "log 3"));
});

test("steps that can not go into a function say why", () => {
  const why = (all: string[], starts: string[], name = "f") => {
    const script = read(...all);
    return whyOf(intoFunction(script, starts.map((start) => idOf(script, start)), name));
  };
  assert.match(why(["math.add 1 2 into $a", "math.add 1 3 into $b", "log $a $b"], ["math.add 1 2", "math.add 1 3"]), /^\$a and \$b are read behind these steps, and a function gives back only one value/);
  assert.match(why(["log 1", "log 2", "log 3"], ["log 1", "log 3"]), /follow each other in one list/);
  assert.match(why(["log 1", "if $a", "  log 2", "endif"], ["log 1", "log 2"]), /follow each other in one list/);
  assert.match(why(["log 1", "return 2"], ["return"]), /ends the workflow with "return"/);
  assert.match(why(["for $a in [1]", "  break", "endfor"], ["break"]), /"break"/);
  assert.match(why(["set $a as 1", "forget $a"], ["forget"]), /forgets a value/);
  assert.match(why(['on "x"', "endon", 'emit "x"'], ["emit"]), /reaches nobody/);
  assert.match(why(['on "x"', "  log $1", "endon"], ["log $1"]), /reads \$1, which is sent along/);
  assert.match(why(["math.add 1 2", "log $"], ["log $"]), /last value/);
  assert.match(why(["set $a as 1", "math.add 1 2 into $b", "log $a", "log $"], ["math.add", "log $a"].slice(0, 1), "log"), /is a step already/);
  assert.match(why(["set $a as 1", "math.add 1 2 into $b", "math.add 1 3", "log $", "log $b"], ["math.add 1 2", "math.add 1 3"]), /reads the last value/);
  assert.match(why(["log 1", "def g", "enddef", "log 2"], ["log 1", "log 2"]), /follow each other|stands between/);
  assert.match(why(["def g", "enddef", "log 1"], ["log 1"], "g"), /There is a function "g" already/);
  assert.match(why(["log $(set $b as 1)", "log $b"], ["log $("]), /inside of "\$\( \)"/);
  assert.match(why(['import "a"'], ["import"]), /top of the script/);
  assert.match(why(["log 1"], []), /not in the script any more/);
});

test("what is not in the way of a function", () => {
  // A "return" that only ends its own group, a loop with its own "break", a last value that is made and read inside.
  assert.equal(callOf(gone(read("for $a in [1]", "  if $a > 0", "    break", "  endif", "endfor"), "f", "for"), "f"), "f");
  assert.equal(callOf(gone(read("math.add 1 2", "log $", "log 3"), "f", "math.add", "log $"), "f"), "f");
  // The last value stays the same one when nothing else is given back, or when it is the last step that makes it.
  assert.equal(callOf(gone(read("log 1", "math.add 1 2", "log $"), "f", "math.add"), "f"), "f");
  assert.equal(callOf(gone(read("math.add 1 2 into $a", "log $", "log $a"), "f", "math.add"), "f"), "f into $a");
});

/* ------------------------------------------------------------------- names */

test("a name of a function is changed in that function, a name of main also where a function reads it", () => {
  const script = readScript(SAMPLE);
  const part = idOf(script, "def makeInvoice");
  const inside = take(script, renameName(script, part, "$gross", "sum"));
  assert.equal(inside.text, SAMPLE.replace("into $gross\n  return $gross", "into $sum\n  return $sum"));
  const outside = take(script, renameName(script, "main", "$gross", "sum"));
  assert.equal(outside.text, SAMPLE.replace("makeInvoice $order $nextNumber into $gross", "makeInvoice $order $nextNumber into $sum"));
  const edit = renameName(script, "main", "$taxRate", "$rate");
  assert.equal(take(script, edit).text, SAMPLE.replaceAll("$taxRate", () => "$rate"));
  assert.equal(undone(script, edit), SAMPLE);
  // From inside the function it is the same name.
  assert.deepEqual(renameName(script, part, "$taxRate", "$rate"), edit);
  // The name behind "observe" is one that the function makes itself.
  const asks = readScript("def f\n  think observe $why into $b\n    Hello\n  endthink\n  log $why\nenddef\nlog $why\n");
  assert.equal(take(asks, renameName(asks, idOf(asks, "def f"), "$why", "$reason")).text, asks.text.replace("$why into", "$reason into").replace("  log $why", "  log $reason"));
});

test("uses tells every step that speaks of a name, and how often", () => {
  const script = readScript(SAMPLE);
  const ids = (name: string, part = "main") => uses(script, part, name).map((use) => [use.id, use.count]);
  assert.deepEqual(ids("$count"), [[idOf(script, "array.length"), 1], [idOf(script, "if $count"), 2], [idOf(script, "math.add $count"), 1], [idOf(script, "if ($count"), 1]]);
  const part = idOf(script, "def makeInvoice");
  assert.deepEqual(ids("order", part), [[part, 1], [idOf(script, "math.multiply"), 1], [idOf(script, "math.add $order"), 1]]);
  assert.deepEqual(ids("$nothing"), []);
});

test("in texts a name counts only where the language fills it in", () => {
  const script = read("set $n as 1", 'log `$n and \\$n and $name` "$n" \'$n\' # $n', "think", "  Say $n", "endthink", "log $n.a[$n]", "# $n");
  assert.equal(
    take(script, renameName(script, "main", "$n", "$m")).text,
    lines("set $m as 1", 'log `$m and \\$n and $name` "$n" \'$n\' # $n', "think", "  Say $m", "endthink", "log $m.a[$m]", "# $n"),
  );
});

test("the small scripts in a text and in a value are changed like all others", () => {
  const script = read("def f $n", "  return $n", "enddef", "set $a as $(f n=5)", "log `$(f n=6) and $(f $n=$a) $a`", "log `$(log \"$a\") $(log '$a') $(log $a)`");
  assert.equal(
    take(script, renameName(script, idOf(script, "def f"), "$n", "$count")).text,
    lines("def f $count", "  return $count", "enddef", "set $a as $(f count=5)", "log `$(f count=6) and $(f $count=$a) $a`", "log `$(log \"$a\") $(log '$a') $(log $a)`"),
  );
  assert.equal(
    take(script, renameName(script, "main", "$a", "$b")).text,
    lines("def f $n", "  return $n", "enddef", "set $b as $(f n=5)", "log `$(f n=6) and $(f $n=$b) $b`", "log `$(log \"$a\") $(log '$a') $(log $b)`"),
  );
});

test("the name of what a function gets is changed in its calls as well", () => {
  const script = read("def f $a", "  log $a", "enddef", "set $a as 5", "f $a=$a", "f a=1", "g $a=1");
  assert.equal(take(script, renameName(script, idOf(script, "def f"), "$a", "$b")).text, lines("def f $b", "  log $b", "enddef", "set $a as 5", "f $b=$a", "f b=1", "g $a=1"));
  assert.equal(take(script, renameName(script, "main", "$a", "$b")).text, lines("def f $a", "  log $a", "enddef", "set $b as 5", "f $a=$b", "f a=1", "g $a=1"));
});

test("two names never become one", () => {
  const script = read("def f $x", "  log $x $a", "enddef", "def g $b", "  log $b", "enddef", "set $a as 1", "set $c as 2", "log $given");
  assert.match(whyOf(renameName(script, "main", "$a", "$c")), /used already/);
  assert.match(whyOf(renameName(script, "main", "$a", "$x")), /used already/, "f reads $a and has an $x of its own");
  assert.match(whyOf(renameName(script, idOf(script, "def f"), "$x", "$a")), /used already/);
  take(script, renameName(script, "main", "$a", "$b")); // g has a $b of its own and does not read $a
  assert.match(whyOf(renameName(script, "main", "$given", "$y")), /outside/);
  whyOf(renameName(script, "main", "$nothing", "$y"));
  whyOf(renameName(script, "main", "$a", "1 2"));
  whyOf(renameName(script, "nobody", "$a", "$y"));
});

/* ----------------------------------------------------- the first words of a script */

test("the first words say what the workflow is for, and what comes in their place is named", () => {
  const script = read("# Purpose", "", "# Section one", "", "set $a as 1");
  assert.equal(purposeOf(script)?.text, "Purpose");
  const edit = removePurpose(script);
  assert.equal(take(script, edit).text, lines("# Section one", "", "set $a as 1"));
  assert.match((edit.ok && edit.hint) || "", /“Section one” comes first/);
  const alone = read("# Purpose", "", "set $a as 1");
  const last = removePurpose(alone);
  assert.equal(last.ok && last.hint, undefined);
  assert.equal(purposeOf(take(alone, last)), null);
  const added = addSection(read("log 1"), main(0), "First");
  assert.match((added.ok && added.hint) || "", /no heading/);
  const later = addSection(read("log 1"), main(1), "Second");
  assert.equal(later.ok && later.hint, undefined);
});

test("a word of the language is refused as a name for what it is", () => {
  const script = read("def make", "  log 1", "enddef");
  assert.match(whyOf(renamePart(script, idOf(script, "def"), "if")), /^"if" is a word of the language/);
});

test("another name only in the steps that are told", () => {
  const script = read("set $total as 1", "math.add $total 1 into $sum", "log $total", "log $total.a `$total`");
  const after = take(script, renameReads(script, [idOf(script, "log $total"), idOf(script, "log $total.a")], "$total", "$sum"));
  assert.equal(after.text, lines("set $total as 1", "math.add $total 1 into $sum", "log $sum", "log $sum.a `$sum`"));
});
