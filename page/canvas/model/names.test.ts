import assert from "node:assert/strict";
import { test } from "node:test";
import { idOf, read } from "./edit-testing.ts";
import { callersOf, constBefore, inputsOf, makersOf, makesOf, missing, missingText, namesAt, namesIn, numbersOf, readsOf, usersOf } from "./names.ts";
import { findStep, listsOf, readScript } from "./read.ts";
import type { Script, Step } from "./types.ts";

/* The workflow of the mockup, without its headings. */
const ORDERS = readScript(`# Makes an invoice for every paid order of the day and tells the team how it went

def makeInvoice $order $number $tax
  $gross = $order.total + $tax
  $invoice = {number: $number, customer: $order.customer, address: {street: $order.street, city: $order.city}, tags: ["invoice", "web"], gross: $gross}
  json.stringify $invoice into $text
  string.concat "outbox/invoice-" $number ".json" into $path
  file.write $path $text
  return $invoice
enddef

on "orders.invoiced"
  log "Told the team:" $1
  file.write "outbox/summary.txt" $1
endon

set $taxRate as 0.1
set $nextNumber as 1001
set $total as 0
file.read "orders/today.json" into $text
json.parse $text into $orders
array.length $orders into $count

if $count == 0
  log "No orders today"
  return
endif

for $order in $orders
  if $order.status == "paid"
    math.multiply $order.total $taxRate into $tax
    makeInvoice $order $nextNumber $tax into $invoice
    math.add $nextNumber 1 into $nextNumber
    math.add $total $invoice.gross into $total
  else
    log "Waiting for payment:" $order.id
  endif
endfor

string.concat "Invoiced today: " $total into $summary
emit "orders.invoiced" $summary
log "Done"
`);

const stepAt = (script: Script, start: string, nth = 0): Step => findStep(script, idOf(script, start, nth)) ?? assert.fail(`${start} is no step`);
/** What stands at the beginning of a step or part, to read a result without its ids. */
const startOf = (script: Script, id: string): string => {
  const step = findStep(script, id);
  const at = step ? step.text.from : script.parts.find((part) => part.id === id)!.head!.from;
  return script.text.slice(at, script.text.indexOf("\n", at));
};
const alarms = (...lines: string[]): string[] => [...missing(read(...lines)).values()].flat();
const names = (script: Script, start: string, nth = 0): string[] => namesAt(script, idOf(script, start, nth)).map((one) => one.name);

test("what a step reads and what it makes", () => {
  const all: [line: string, reads: string, makes: string][] = [
    ["math.add $a $b.total into $sum", "$a $b", "$sum"],
    ["$x = $x + 1", "$x", "$x"],
    ["$order.total = 5", "$order", "$order"],
    ["$list[$i] = $a", "$a $list $i", "$list"],
    ["default $rate as $old", "$old $rate", "$rate"],
    ["log `Hello $name, \\$5 and $order.total`", "$name $order", ""],
    ["log \"Hello $name\" '$other'", "", ""],
    ["emit \"done\" {id: $id, all: [$a, $b]}", "$id $a $b", ""],
    ["array.push $list $a", "$list $a", "$list"],
    ["$new = array.push $list $a", "$list $a", "$new"],
    ["think into $text\n  What is $count worth? It cost $5.\nendthink", "$count", "$text"],
    // The model tells how it came to its answer, and the step puts that into the name behind "observe".
    ["think observe $why into $text\n  What is $count worth?\nendthink", "$count", "$why $text"],
    ["for $o in $orders key $i\n  log $inside\nendfor", "$orders", "$o $i"],
    ["if $a > 1 && not $b\n  log $inside\nelseif $c == $d\n  log $inside\nendif", "$a $b $c $d", ""],
    ["do $a into $x\n  log $a\nenddo", "$a", "$x"],
    ["do\n  log 1\ncatch $e\n  log $e\nenddo", "", "$e"],
    ["repeat 3 with $i\n  log $i\nendwith", "", "$i"],
    ["log $(set $x as 5)", "$x", ""],
    ["log hello", "", ""],
  ];
  for (const [line, reads, makes] of all) {
    const script = read(...line.split("\n"));
    const step = script.parts[0].list.items[0] as Step;
    assert.deepEqual([readsOf(script, step).join(" "), makesOf(step).join(" ")], [reads, makes], line);
  }
});

test("only a text between backticks fills names in, and \\$ stays a sign", () => {
  assert.deepEqual(namesIn("Hello $name, $order.items[0].total is \\$total for $name"), ["$name", "$order"]);
});

test("names at a place: the nearest first, with what is known about them", () => {
  const at = namesAt(ORDERS, idOf(ORDERS, "math.add $total"));
  assert.deepEqual(at.map(({ name, by, kind, sure }) => [name, startOf(ORDERS, by), kind, sure]), [
    ["$nextNumber", "math.add $nextNumber 1 into $nextNumber", "number", true],
    ["$invoice", "makeInvoice $order $nextNumber $tax into $invoice", "object", true],
    ["$tax", "math.multiply $order.total $taxRate into $tax", "number", true],
    ["$order", "for $order in $orders", "one of $orders", true],
    ["$count", "array.length $orders into $count", "number", true],
    ["$orders", "json.parse $text into $orders", "list", true],
    ["$text", "file.read \"orders/today.json\" into $text", "text", true],
    ["$total", "set $total as 0", "number", true],
    ["$taxRate", "set $taxRate as 0.1", "number", true],
  ]);
  assert.deepEqual(at.find((one) => one.name === "$order")!.parts, [".status", ".total", ".id"]);
  assert.deepEqual(at.find((one) => one.name === "$invoice")!.parts, [".number", ".customer", ".address", ".tags", ".gross"], "what the function returns");
});

test("what a function gives back is known when all its returns say the same, and one that calls itself does no harm", () => {
  const kind = (...body: string[]) => {
    const script = read("def f $a", ...body, "enddef", "f 1 into $x", "log $x");
    const found = namesAt(script, idOf(script, "log $x")).find((one) => one.name === "$x")!;
    return [found.kind, found.parts];
  };
  assert.deepEqual(kind("  return {id: 1}"), ["object", [".id"]]);
  assert.deepEqual(kind("  if $a", "    return 1", "  endif", "  return 2"), ["number", []]);
  assert.deepEqual(kind("  if $a", "    return 1", "  endif", "  return \"none\""), ["", []]);
  assert.deepEqual(kind("  f $a into $b", "  return $b"), ["", []]);
  assert.deepEqual(kind("  log $a"), ["", []]);
});

test("a function knows what it gets and what it makes, and nothing of main", () => {
  const at = namesAt(ORDERS, idOf(ORDERS, "return $invoice"));
  assert.deepEqual(at.map(({ name, how }) => `${name} ${how}`), ["$path step", "$text step", "$invoice step", "$gross step", "$order input", "$number input", "$tax input"]);
  assert.deepEqual([at[2].kind, at[2].parts], ["object", [".number", ".customer", ".address", ".tags", ".gross"]]);
  assert.deepEqual(names(ORDERS, "$gross ="), ["$order", "$number", "$tax"]);
});

test("an event knows what is sent along, and the names of main, but those never for sure", () => {
  const at = namesAt(ORDERS, idOf(ORDERS, "log \"Told"));
  assert.deepEqual([at[0].name, at[0].how, at[0].sure], ["$1", "input", true]);
  assert.ok(at.some((one) => one.name === "$summary"));
  assert.ok(at.slice(1).every((one) => !one.sure));
});

test("the name of a loop is offered inside of it only", () => {
  const script = read("$list = [{id: 1, price: 2}]", "for $item in $list key $i", "  $last = $item.id", "  log $last", "endfor", "log \"end\"");
  assert.deepEqual(names(script, "log $last"), ["$last", "$item", "$i", "$list"]);
  assert.deepEqual(names(script, "$last ="), ["$item", "$i", "$list"]);
  const after = namesAt(script, idOf(script, "log \"end\""));
  assert.deepEqual(after.map(({ name, sure }) => [name, sure]), [["$last", false], ["$list", true]]);
  const inside = namesAt(script, idOf(script, "log $last"));
  assert.deepEqual(inside.map((one) => one.kind), ["", "one of $list", "number", "list"]);
  assert.deepEqual(inside[1].parts, [".id", ".price"]);
});

test("a name is sure when every way that goes on makes it", () => {
  const sure = (...lines: string[]) => namesAt(read(...lines, "log \"end\""), { list: "main", at: lines.length > 0 ? read(...lines).parts[0].list.items.length : 0 }).find((one) => one.name === "$x")?.sure;
  assert.equal(sure("if $c == 1", "  $x = 5", "endif"), false);
  assert.equal(sure("if $c == 1", "  $x = 5", "else", "  $x = 6", "endif"), true);
  assert.equal(sure("if $c == 1", "  $x = 5", "else", "  return", "endif"), true);
  assert.equal(sure("if $c == 1", "  $x = 5", "  return", "endif"), undefined);
  assert.equal(sure("do", "  $x = 5", "enddo"), true);
  assert.equal(sure("do", "  if $c == 1", "    return", "  endif", "  $x = 5", "enddo"), false);
  assert.equal(sure("do $a", "  $x = 5", "enddo"), undefined);
  assert.equal(sure("do", "  $x = 5", "catch $e", "  log $e", "enddo"), false);
  assert.equal(sure("do", "  $x = 5", "catch $e", "  $x = 6", "enddo"), true);
  assert.equal(sure("$x = 1", "for $i in [1, 2]", "  $x = $i", "endfor"), true);
  assert.equal(sure("while $c < 3", "  $x = 5", "endwhile"), false);
});

test("a place in an empty way has names, too", () => {
  const script = read("$a = 1", "for $o in [1, 2]", "  if $o == 1", "  else", "  endif", "endfor");
  const way = stepAt(script, "if $o").ways[1];
  assert.ok(listsOf(script).has(way.list.id));
  assert.deepEqual(namesAt(script, { list: way.list.id, at: 0 }).map((one) => one.name), ["$o", "$a"]);
  assert.deepEqual(namesAt(script, { list: "not there", at: 0 }), []);
});

test("who made it: a running total is made by the step itself, in the round before", () => {
  const makers = makersOf(ORDERS, idOf(ORDERS, "math.add $nextNumber"));
  assert.deepEqual(makers.map(({ name, by }) => [name, by.map(({ id, when }) => [startOf(ORDERS, id), when])]), [
    ["$nextNumber", [["math.add $nextNumber 1 into $nextNumber", "this step, in the round before"], ["set $nextNumber as 1001", ""]]],
  ]);
  const order = makersOf(ORDERS, idOf(ORDERS, "log \"Waiting"))[0];
  assert.deepEqual(order.by.map(({ id, how }) => [startOf(ORDERS, id), how]), [["for $order in $orders", "loop"]]);
  const given = makersOf(ORDERS, idOf(ORDERS, "$gross ="))[0];
  assert.deepEqual(given.by.map(({ id, how }) => [startOf(ORDERS, id), how]), [["def makeInvoice $order $number $tax", "input"]]);
});

test("who uses it: up to the step that makes the name again", () => {
  const users = (start: string, nth = 0) => usersOf(ORDERS, idOf(ORDERS, start, nth)).map(({ id, when }) => [startOf(ORDERS, id), when].join(when ? ", " : ""));
  assert.deepEqual(users("set $nextNumber"), ["makeInvoice $order $nextNumber $tax into $invoice", "math.add $nextNumber 1 into $nextNumber"]);
  assert.deepEqual(users("math.add $nextNumber"), ["makeInvoice $order $nextNumber $tax into $invoice, in the next round"]);
  // `$text` of the function is another one.
  assert.deepEqual(users("file.read"), ["json.parse $text into $orders"]);
  const script = read("$a = 1", "log $a", "$a = 2", "log `now $a`");
  assert.deepEqual(usersOf(script, idOf(script, "$a = 1")).map((one) => startOf(script, one.id)), ["log $a"]);
  assert.deepEqual(usersOf(script, idOf(script, "$a = 2")).map((one) => startOf(script, one.id)), ["log `now $a`"]);
});

test("a name that is read where it has no value is told", () => {
  assert.deepEqual(alarms("$total = 5", "math.multiply $total $rate into $tax"), ["$rate"]);
  assert.deepEqual(alarms("log $x", "$x = 1"), ["$x"]);
  assert.deepEqual(alarms("$c = 1", "if $c == 1", "  $x = 5", "else", "  log $x", "endif"), ["$x"]);
  assert.deepEqual(alarms("$a = 1", "$b = 2", "do $a", "  log $a $b", "enddo"), ["$b"]);
  // The reference of the language: a function does not see the names of main.
  assert.deepEqual(alarms("$rate = 2", "def f $a", "  return $a * $rate", "enddef"), ["$rate"]);
  // Taken away again: for good, or only for as long as the group goes on.
  assert.deepEqual(alarms("$x = 5", "forget $x", "log $x"), ["$x"]);
  assert.deepEqual(alarms("$x = 5", "do", "  empty $x", "enddo", "log $x"), ["$x"]);
  assert.deepEqual(alarms("$x = 5", "do", "  forget $x", "  log $x", "enddo"), ["$x"]);
  // The names of "Repeat" are gone behind it, those of the other loops are not.
  assert.deepEqual(alarms("repeat 3 with $i $last", "  log $i $last", "endwith", "log $i"), ["$i"]);
  // Nothing is sent along to main.
  assert.deepEqual(alarms("log $1 `Price: $5`"), ["$1", "$5"]);
  assert.equal(missingText(["$rate"]), "$rate has no value here yet.");
  assert.equal(missingText(["$5"]), "$5 is the 5th value sent along, and here is none. To write it as letters, put a backslash before it: \\$5.");
  assert.equal(missingText(["$rate", "$1"]), "$rate has no value here yet. $1 is the 1st value sent along, and here is none. To write it as letters, put a backslash before it: \\$1.");
  assert.equal(missingText(["$a", "$b", "$c"]), "$a, $b and $c have no value here yet.");
});

test("no false alarm: where it is not certain, nothing is said", () => {
  const silent: string[][] = [
    ["$c = 1", "if $c == 1", "  $x = 5", "endif", "log $x"],
    ["for $i in [1, 2]", "  if $i == 2", "    log $last", "  endif", "  $last = $i", "endfor"],
    ["for $i in [1, 2]", "  log $i", "endfor", "log $i"],
    ["while $left > 0", "  $left = 0", "endwhile"],
    ["if $x == null", "  $x = 1", "endif"],
    ["if not $late", "  log 1", "endif"],
    ["has $x", "set $y as $x 5", "log `$(set $z as 5)`", "log $z"],
    ["$x = = 5", "log $x"],
    ["$x = = 5", "log $x", "def f", "  return 1", "enddef"],
    ["on \"go\"", "  $seen = $rate", "endon", "$rate = 1", "emit \"go\"", "log $seen"],
    ["def f", "  return $1 + $2", "enddef", "on \"go\"", "  log $1 $args", "endon"],
    ["log \"$x\" '$x' hello", "log $"],
    ["do", "  $x = 1", "  math.divide 1 0", "catch $e", "  log $x $e", "enddo", "log $e"],
    ["together", "  do", "    $x = 1", "  enddo", "  log $x", "endtogether"],
    ["if $a > 1", "  log $x"],
    ["$x = 5", "do", "  forget $x", "enddo", "log $x"],
    ["$x = 5", "forget $x", "test.assertEqual $x null \"gone\""],
    ["$x = 5", "$c = 1", "if $c == 1", "  forget $x", "endif", "log $x"],
    ["$x = 5", "forget $x", "$x = 6", "log $x"],
    ["repeat 3 with", "  log $1 $2", "endwith", "log `It costs \\$5`"],
    ["on \"go\"", "  log 1", "endon", "emit \"go\" 1", "log $1"],
    ["$mail = 1", "ask \"Read $mail, and $5\" from \"Kai\" as json into $a", "log $a.b"],
  ];
  for (const lines of silent) assert.deepEqual(alarms(...lines), [], lines.join("\n"));
  assert.deepEqual([...missing(ORDERS)], []);
});

test("numbers, callers and inputs, as the start cards say them", () => {
  const [, make, told] = ORDERS.parts;
  const numbers = numbersOf(ORDERS);
  assert.deepEqual(callersOf(ORDERS, make).map((id) => numbers.get(id)), [13]);
  assert.deepEqual(callersOf(ORDERS, told).map((id) => numbers.get(id)), [18]);
  assert.deepEqual([inputsOf(ORDERS, make), inputsOf(ORDERS, told)], [["$order", "$number", "$tax"], ["$1"]]);
  assert.deepEqual(callersOf(ORDERS, ORDERS.parts[0]), []);
});

test("what comes back from a prompt is what was asked for", () => {
  const kind = (as: string) => {
    const script = read(`ask "How many?"${as} into $n`, "log $n");
    return namesAt(script, idOf(script, "log $n"))[0].kind;
  };
  assert.deepEqual(["", " as text", " as number", " as boolean", " as json"].map(kind), ["text", "text", "number", "yes or no", ""]);
});

test("a name in a prompt is used there", () => {
  const script = read("$mail = 1", "ask \"Read $mail\" into $a", "approve \"Send $a?\"", "endapprove");
  assert.deepEqual(makersOf(script, idOf(script, "ask")).map(({ name }) => name), ["$mail"]);
  assert.deepEqual(makersOf(script, idOf(script, "approve")).map(({ name }) => name), ["$a"]);
});

test("behind a group a name has the value again that was forgotten in it", () => {
  const script = read("$x = 5", "do", "  forget $x", "  $x = 6", "  log `$x`", "enddo", "log $x");
  const from = (start: string) => makersOf(script, idOf(script, start))[0].by.map(({ id }) => startOf(script, id));
  assert.deepEqual([from("log `$x`"), from("log $x")], [["$x = 6"], ["$x = 5"]]);
});

test("in \"Repeat\" the first name is a number", () => {
  const script = read("repeat 3 with $i $last", "  log $i", "endwith");
  assert.deepEqual(namesAt(script, idOf(script, "log $i")).map(({ name, kind, how }) => [name, kind, how]), [["$i", "number", "loop"], ["$last", "", "loop"]]);
});

test("only who reaches a function or an event is its caller", () => {
  /** The steps by their number that call the parts, one after the other. */
  const callers = (...lines: string[]) => {
    const script = read(...lines);
    const numbers = numbersOf(script);
    return script.parts.slice(1).map((part) => callersOf(script, part).map((id) => numbers.get(id)));
  };
  // The language takes its own "print".
  assert.deepEqual(callers("def print $x", "  log $x", "enddef", "print 1"), [[]]);
  // What a function makes inside is known only there.
  assert.deepEqual(callers("def h", "  def inner", "    log 1", "  enddef", "  inner", "enddef", "h", "inner"), [[1], [1]]);
  // The later one of two takes the place of the first from there on.
  assert.deepEqual(callers("def f", "  log 1", "enddef", "def f", "  log 2", "enddef", "f"), [[], [1]]);
  assert.deepEqual(callers("def f", "  log 1", "enddef", "f", "def f", "  log 2", "enddef", "f"), [[1], [2]]);
  // It stands too low, but it is what the step means.
  assert.deepEqual(callers("f", "def f", "  log 1", "enddef"), [[1]]);
  assert.deepEqual(callers("def f", "  g", "enddef", "def g", "  log 1", "enddef", "f"), [[1], [1]]);
  // An event is heard only where it was sent, not outside of a function or of steps behind "with".
  assert.deepEqual(callers("def f", "  emit \"go\"", "enddef", "on \"go\"", "  log 1", "endon", "repeat 2 with", "  emit \"go\"", "endwith", "do", "  emit \"go\"", "enddo", "do $a", "  emit \"go\"", "enddo"), [[], [4]]);
});

test("a name that should keep its value, and gets a new one", () => {
  const over = (start: string, nth: number, ...lines: string[]) => {
    const script = read(...lines);
    const found = constBefore(script, idOf(script, start, nth));
    return found && [found.name, startOf(script, found.by)];
  };
  assert.deepEqual(over("$rate = 2", 0, "const $rate 1", "$rate = 2"), ["$rate", "const $rate 1"]);
  assert.deepEqual(over("math.add", 0, "const $sum 0", "for $i in [1, 2]", "  math.add $sum $i into $sum", "endfor"), ["$sum", "const $sum 0"]);
  assert.deepEqual(over("const $rate 2", 0, "const $rate 1", "const $rate 2"), ["$rate", "const $rate 1"]);
  assert.equal(over("const $rate 2", 0, "$c = 1", "if $c == 1", "  const $rate 1", "else", "  const $rate 2", "endif"), null);
  assert.equal(over("$rate = 2", 0, "$rate = 1", "$rate = 2"), null);
  // A function has names of its own.
  assert.equal(over("$rate = 2", 0, "const $rate 1", "def f", "  $rate = 2", "enddef"), null);
});

test("many loops inside of each other, and a name made in hundreds of ways, stay cheap", () => {
  const deep = Array.from({ length: 25 }, (_, depth) => `${" ".repeat(depth)}for $i${depth} in $list`);
  const ends = deep.map((_, depth) => `${" ".repeat(24 - depth)}endfor`);
  const script = read("$list = [1, 2]", "$x = 0", ...deep, `${" ".repeat(25)}math.add $x $i24 into $x`, ...ends, "log $x");
  assert.equal(names(script, "math.add").length, 27);
  const often = read("$c = 1", ...Array.from({ length: 700 }, (_, at) => `if $c == ${at}\n  $x = ${at}\nendif`), "log $x");
  assert.ok(makersOf(often, idOf(often, "log $x"))[0].by.length > 50);
});

test("a workflow of 2,000 steps is not slow", () => {
  const block = (at: number) => [`set $a${at} as ${at}`, `math.add $a${at} $total into $total`, `for $o${at} in $orders`, `  if $o${at}.total > $a${at}`, `    log $o${at}.id \`now $total\``, "  else", `    $rest = $o${at}`, "  endif", "endfor", `log $rest`];
  const text = ["$total = 0", "$orders = []", ...Array.from({ length: 290 }, (_, at) => block(at)).flat()].join("\n");
  let best = Infinity;
  for (let round = 0; round < 5; round++) {
    const script = readScript(text);
    assert.ok(sizeOf(script) >= 2000);
    // The time of this process only: a Mac that is busy with something else is no slow reader.
    const start = process.cpuUsage();
    missing(script);
    namesAt(script, { list: "main", at: script.parts[0].list.items.length });
    best = Math.min(best, process.cpuUsage(start).user / 1000);
  }
  assert.ok(best < 250, `${best} ms; it takes about 12, and this only catches names that have become slow`);
});

function sizeOf(script: Script): number {
  let count = 0;
  for (const { list } of listsOf(script).values()) count += list.items.length;
  return count;
}

test("what a person chooses with an approval is there for the steps inside, and after it only perhaps", () => {
  const script = read("$text = 1", "approve \"Save?\" choose \"docs\" into $docs", "  log $docs", "endapprove");
  assert.equal(missing(script).size, 0);
  const without = read("approve \"Save?\"", "  log $docs", "endapprove");
  assert.equal(missing(without).size, 1);
});
