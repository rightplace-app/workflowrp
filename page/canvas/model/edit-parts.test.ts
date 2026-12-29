import assert from "node:assert/strict";
import { test } from "node:test";
import { renameName, renameReads, uses } from "./edit-names.ts";
import { addPart, addSection, purposeOf, removePart, removePurpose, removeSection, renamePart, setParams, setSection, usesOfPart } from "./edit-parts.ts";
import { idOf, lines, listOf, read, SAMPLE, take, undone, whyOf } from "./edit-testing.ts";
import { readScript } from "./read.ts";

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
