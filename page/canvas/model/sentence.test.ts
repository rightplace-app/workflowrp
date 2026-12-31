import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { makeCatalog, withFunctions } from "./catalog.ts";
import type { CatalogStep } from "./catalog.ts";
import { childrenOf } from "./edit-condition.ts";
import { idOf } from "./edit-testing.ts";
import { readValue } from "./expr.ts";
import { findStep, readScript, stepsOf, walk } from "./read.ts";
import { blockWords, conditionAtoms, draftSentence, foldedSentence, partSentence, say, sentence, tell, waySentence } from "./sentence.ts";
import type { Ctx, Sentence } from "./sentence.ts";
import type { Expr, Step } from "./types.ts";

const modules = JSON.parse(readFileSync(new URL("../../vendor/robinpath-react/src/RobinPathNodes/data/nativeModuleMetadata.json", import.meta.url), "utf8")) as typeof import("../../vendor/robinpath-react/entry.js").nativeModules;
const catalog = makeCatalog(modules);
const ctxOf = (text: string): Ctx => ({ script: readScript(text), catalog });

/** The first step of a script, with its context. */
function first(text: string): { step: Step; ctx: Ctx; said: Sentence } {
  const ctx = ctxOf(text);
  const [step] = stepsOf(ctx.script.parts[0].list);
  return { step, ctx, said: sentence(step, ctx) };
}
const rowsOf = ({ rows = [] }: Pick<Sentence, "rows">): string[] => rows.map(({ label, atom }) => `${label}: ${atom.s}`);
/** The atoms with their kind: `b:Set n:$total w:to v:0`. */
const kinds = ({ atoms }: Pick<Sentence, "atoms">): string => atoms.map(({ t, s }) => `${t}:${s}`).join(" ");
const step = (id: string): CatalogStep => catalog.byId.get(id) ?? assert.fail(`${id} is not in the catalog`);

/** The workflow of the mockup, letter for letter. */
const ORDERS = `# Makes an invoice for every paid order of the day and tells the team how it went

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

# Load the orders
set $taxRate as 0.1
set $nextNumber as 1001
set $total as 0
file.read "orders/today.json" into $text
json.parse $text into $orders
array.length $orders into $count

# Stop early when there is nothing to do
if $count == 0
  log "No orders today"
  return
endif

# Make an invoice for every paid order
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

# Tell the team
string.concat "Invoiced today: " $total into $summary
emit "orders.invoiced" $summary
log "Done"`;

test("the workflow of the mockup reads as it does there", () => {
  const ctx = ctxOf(ORDERS);
  const lines = ctx.script.parts.map((part) => {
    const all: string[] = [];
    walk(part, (one) => {
      const { atoms, result } = sentence(one, ctx);
      all.push(say(atoms) + (result ? ` -> ${result.s}` : ""));
    });
    return all;
  });
  assert.deepEqual(lines[0], [
    "Set $taxRate to 0.1", "Set $nextNumber to 1001", "Set $total to 0", "Read the file \"orders/today.json\" -> $text", "Read $text as JSON -> $orders", "Count the items in $orders -> $count",
    "If $count is 0", "Log \"No orders today\"", "End the workflow",
    "For each $order in $orders", "If $order.status is \"paid\"", "Multiply $order.total by $taxRate -> $tax", "makeInvoice -> $invoice", "Add 1 to $nextNumber -> $nextNumber", "Add $invoice.gross to $total -> $total", "Log \"Waiting for payment:\" $order.id",
    "Join \"Invoiced today: \" and $total -> $summary", "Send the event \"orders.invoiced\" with $summary", "Log \"Done\"",
  ]);
  assert.deepEqual(lines[1], ["Set $gross to $order.total + $tax", "Set $invoice", "Write $invoice as JSON -> $text", "Join \"outbox/invoice-\", $number and \".json\" -> $path", "Write $text to the file $path", "Return $invoice"]);
  assert.deepEqual(lines[2], ["Log \"Told the team:\" $1", "Write $1 to the file \"outbox/summary.txt\""]);

  const at = (start: string) => findStep(ctx.script, idOf(ctx.script, start))!;
  const call = sentence(at("makeInvoice"), ctx);
  assert.deepEqual([rowsOf(call), call.own, call.icon], [["order: $order", "number: $nextNumber", "tax: $tax"], true, "SquareFunction"]);
  assert.deepEqual(rowsOf(sentence(at("$invoice ="), ctx)), ["number: $number", "customer: $order.customer", "address: {street, city}", "tags: [2 items]", "gross: $gross"]);
  assert.equal(kinds(sentence(at("$gross ="), ctx)), "b:Set n:$gross w:to v:$order.total + $tax");
  assert.equal(say(sentence(at("for $order"), ctx).foot!), "Next $order");
  assert.deepEqual(at("if $order.status").ways.map((way) => say(waySentence(at("if $order.status"), way, ctx))), ["Then", "Otherwise"]);
});

test("the start cards of the mockup", () => {
  const ctx = { ...ctxOf(ORDERS), title: "Order processing" };
  const [main, make, told] = ctx.script.parts.map((part) => partSentence(part, ctx));
  assert.equal(say(main.atoms), "Order processing");
  assert.equal(main.note!.text, "Makes an invoice for every paid order of the day and tells the team how it went");
  assert.equal(main.note!.section, ctx.script.parts[0].list.items[0].id);
  assert.deepEqual(rowsOf(main), ["has: makeInvoice", ": on orders.invoiced"]);
  assert.deepEqual(main.rows.map((row) => row.to), ctx.script.parts.slice(1).map((part) => part.id));
  assert.deepEqual([say(make.atoms), rowsOf(make)], ["makeInvoice", ["gets: $order", ": $number", ": $tax", "called from: main, step 13"]]);
  assert.deepEqual([say(told.atoms), rowsOf(told)], ["When \"orders.invoiced\" happens", ["gets: $1", "sent by: main, step 18"]]);
  assert.equal(make.rows[3].to, "main");
  assert.equal(findStep(ctx.script, make.rows[3].step!)!.name, "makeInvoice");
  const lonely = ctxOf("def f $a\n  log $a\nenddef");
  assert.deepEqual(rowsOf(partSentence(lonely.script.parts[1], lonely)), ["gets: $a", "called from: nothing yet"]);
});

/** Every kind of the language's own steps, as `kinds` in the mockup shows them. */
const LANGUAGE: [script: string, sentence: string, below?: Partial<{ rows: string[]; body: string; more: string; foot: string }>][] = [
  ["set $taxRate as 0.1", "Set $taxRate to 0.1"],
  ["default $taxRate as 0.1", "Set $taxRate to 0.1 if it is nothing or an empty text"],
  // The language looks at the name alone, not at what stands behind it.
  ["default $shop.rate to 5", "Set $shop.rate to 5 if $shop is nothing or an empty text"],
  ["default $x to $a $b", "Set $x to $a, or to $b, if it is nothing or an empty text"],
  ["const $taxRate as 0.1", "Set $taxRate to 0.1 and keep it"],
  ["set $name as $given \"Guest\"", "Set $name to $given, or to \"Guest\" if that is nothing or an empty text"],
  ["var $x", "Set $x to nothing"],
  ["$order.total = 129.5", "Set $order.total to 129.5"],
  ["$paid = true", "Set $paid to yes"],
  ["$old = null", "Set $old to nothing"],
  ["set $due as (($order.total + $shipping) * (1 + $taxRate)) - $discount", "Set $due to", { body: "(($order.total + $shipping) * (1 + $taxRate)) - $discount" }],
  ["set $expected as ($count * 120 + $count * 40)", "Set $expected to ($count * 120 + $count * 40)"],
  ["$orders = [{id: 1}, {id: 2}]", "Set $orders to [2 items]"],
  ["$sums = [120, 80, 5, 6, 7]", "Set $sums to [120, 80, +3]"],
  ["$row = {}", "Set $row to an empty object"],
  ["$list = []", "Set $list to an empty list"],
  ["$x = $ + 1", "Set $x to the last value + 1"],
  ["set $o to {name: $user.name, role: \"x\"} 5", "Set $o to", { rows: ["name: $user.name", "role: \"x\"", "if empty: 5"] }],
  ["const $row = {id: 1042, name: $name}", "Set $row and keep it", { rows: ["id: 1042", "name: $name"] }],
  ["log \"Waiting for payment:\" $order.id", "Log \"Waiting for payment:\" $order.id"],
  ["log {id: 1042, total: 129.5, status: \"paid\"}", "Log {id: 1042, total: 129.5, +1}"],
  ["rightplace.hook \"sent\" {id: $resourceId}", "rightplace.hook \"sent\" {id: $resourceId}"],
  ["log [{a: 1}, {a: 2}]", "Log [{a: 1}, {a: 2}]"],
  ["log $ $.total", "Log the last value total of the last value"],
  ["if $order.status == \"paid\"\n  log 1\nendif", "If $order.status is \"paid\""],
  ["if $a == 1 then log 1 else log 2", "If $a is 1"],
  ["iftrue log 1", "If the last value counts as yes"],
  ["iffalse log 1", "If the last value does not count as yes"],
  ["if $a == 1\n  log 1\nelseif $a == 2\n  log 2\nendif", "Choose the first that is true"],
  ["for $order in $orders\nendfor", "For each $order in $orders", { foot: "Next $order" }],
  ["for $order in $orders key $i\nendfor", "For each $order in $orders, its place is $i", { foot: "Next $order" }],
  ["for $i from 1 to 10\nendfor", "Count $i from 1 to 10", { foot: "Next $i" }],
  ["for $i from 1 to 10 by 2\nendfor", "Count $i from 1 to 10, by 2", { foot: "Next $i" }],
  ["for $i in range 1 10\nendfor", "Count $i from 1 to 10", { foot: "Next $i" }],
  ["for $i in array.range($a, $b, 2) key $k\nendfor", "Count $i from $a to $b, by 2, its place is $k", { foot: "Next $i" }],
  ["repeat 3 with\n  log 1\nendwith", "Repeat 3 times", { foot: "Next round" }],
  ["repeat 1 with\n  log 1\nendwith", "Repeat 1 time", { foot: "Next round" }],
  ["repeat 3 with $i\n  log $i\nendwith", "Repeat 3 times, the number of the round is $i", { foot: "Next $i" }],
  ["repeat 3 into $r with $i $last\n  log $i\nendwith", "Repeat 3 times, the number of the round is $i, the result of the round before is $last", { foot: "Next $i" }],
  ["repeat(3) with $i\n  log $i\nendwith", "Repeat 3 times, the number of the round is $i", { foot: "Next $i" }],
  ["repeat 3\n  log 1\nendrepeat", "Repeat 3 times", { foot: "Next round" }],
  ["while $left > 0\nendwhile", "Repeat while $left is more than 0", { foot: "Check again" }],
  ["do\n  log 1\nenddo", "Do group"],
  ["do \"Load the orders\"\n  log 1\nenddo", "Load the orders"],
  ["do $a $b into $x\n  log 1\nenddo", "Do group, with only $a, $b"],
  ["together\n  log 1\nendtogether", "At the same time"],
  ["do\n  log 1\ncatch $error\n  log 2\nenddo", "Try"],
  ["do catch $error\n  log 1\nenddo", "Try, if it fails, $error"],
  ["catch $error\n  log 1\nendcatch", "Try, if it fails, $error"],
  ["return", "End the workflow"],
  ["return $invoice", "Return $invoice"],
  ["emit \"orders.invoiced\"", "Send the event \"orders.invoiced\""],
  ["trigger done $a $b 3", "Send the event \"done\" with $a, $b and 3"],
  ["ask \"Send 3 invoices?\" into $answer", "Ask \"Send 3 invoices?\""],
  ["ask \"Send?\" from \"Kai\"", "Ask \"Send?\", by \"Kai\""],
  ["ask \"Read it\" from \"Kai\" as json like {\"a\": 1} into $x", "Ask \"Read it\", by \"Kai\", as json"],
  ["approve \"Send 3 invoices\"", "Wait for approval \"Send 3 invoices\""],
  ["approve \"Send\" \"3 invoices\"", "Wait for approval \"Send\": \"3 invoices\""],
  ["think into $text\n  Write one friendly sentence\n    about the day\nendthink", "Ask the model", { body: "Write one friendly sentence\n  about the day" }],
  ["think \"fast\" memory \"orders\" into $text\n  Say hello\nendthink", "Ask the model \"fast\"", { body: "Say hello", rows: ["memory: \"orders\""] }],
  ["remember \"tax rate\" \"0.1\"", "Remember \"tax rate\": \"0.1\""],
  ["remember \"tax rate\"\n  It is 0.1\nendremember", "Remember \"tax rate\"", { body: "It is 0.1" }],
  ["unremember \"tax rate\"", "Forget \"tax rate\""],
  ["import \"prices\" as prices", "Use \"prices\" as prices"],
  ["$total", "Take $total"],
  ["$", "Take the last value"],
  ["reports.monthly $month $orders into $report", "reports.monthly $month $orders"],
  ["reports.monthly $month format=\"pdf\"", "reports.monthly $month", { rows: ["format: \"pdf\""] }],
  ["$x = = 5", "Script", { body: "$x = = 5" }],
];

test("each kind of step says what it does", () => {
  for (const [text, expected, below = {}] of LANGUAGE) {
    const { said } = first(text);
    assert.equal(say(said.atoms), expected, text);
    assert.deepEqual({ rows: rowsOf(said), body: said.body, more: said.more, foot: said.foot && say(said.foot) }, { rows: [], body: undefined, more: undefined, foot: undefined, ...below }, text);
    assert.ok(said.icon, text);
  }
});

const MODULES: [script: string, sentence: string][] = [
  ["math.add 1 2 3", "Add 1, 2 and 3"],
  ["math.subtract $left 1", "Take 1 from $left"],
  ["math.divide $total 2", "Divide $total by 2"],
  ["math.mod 17 5", "Get the remainder of 17 divided by 5"],
  ["math.pow 2 3", "Raise 2 to the power of 3"],
  ["math.abs $x", "Remove the minus sign from $x"],
  ["math.round $x", "Round $x"],
  ["math.round $x 1", "Round $x to 1 place"],
  ["math.round $x 2", "Round $x to 2 places"],
  ["math.ceil 3.2", "Round 3.2 up"],
  ["math.max 1 5 3", "Find the largest of 1, 5 and 3"],
  ["math.random 1 6", "Pick a random whole number from 1 to 6"],
  ["math.pi", "The number pi"],
  ["string.length $t", "Count the characters in $t"],
  ["string.toUpperCase $t", "Change $t to capital letters"],
  ["string.split \"a,b\" \",\"", "Split \"a,b\" at each \",\""],
  ["string.contains $t \"x\"", "Check whether $t contains \"x\""],
  ["string.replace $t \"a\" \"b\"", "Replace every \"a\" with \"b\" in $t"],
  ["string.padStart $n 3 \"0\"", "Fill the start of $n with \"0\" up to 3 characters"],
  ["array.get $orders 0", "Get the item at position 0 of $orders"],
  ["array.push $list {id: 1}", "Add {id: 1} to the end of $list"],
  ["array.slice $list 1 3", "Get the items of $list from position 1 to just before 3"],
  ["array.sort $list", "Sort $list"],
  ["array.join $list \", \"", "Join the items of $list with \", \" between them"],
  ["array.create", "Make an empty list"],
  ["array.create 1 2", "Make a list of 1 and 2"],
  ["object.keys $o", "List the names in the object $o"],
  ["object.merge $a $b", "Merge the objects $a and $b"],
  ["json.stringify $a 2", "Write $a as JSON, indented by 2 spaces"],
  ["file.append \"log.txt\" $line", "Add $line to the end of the file \"log.txt\""],
  ["file.exists \"a.txt\"", "Check whether the file \"a.txt\" exists"],
  ["http.get \"https://example.com\"", "Fetch \"https://example.com\""],
  ["http.post \"https://example.com\" $body", "Send $body to the web address \"https://example.com\""],
  ["time.now", "The time now"],
  ["time.addDays $date 14", "Add 14 days to $date"],
  ["time.addDays $date 1", "Add 1 day to $date"],
  ["time.diffDays $a $b", "Days between $a and $b"],
  ["time.sleep 500", "Wait 500 milliseconds"],
  ["random.choice $list", "Pick a random item from $list"],
  ["crypto.hash \"a\" \"md5\"", "Make the hash of \"a\" with \"md5\""],
  ["env.get \"HOME\"", "Read the environment value \"HOME\""],
  ["test.assertEqual $a 5 \"no\"", "Test that $a is 5, or say \"no\""],
  ["$sum = math.add($a, 1)", "Add 1 to $a"],
];

test("the steps of the modules say what they do", () => {
  for (const [text, expected] of MODULES) {
    const { said } = first(text);
    assert.equal(say(said.atoms), expected, text);
    assert.equal(said.rows, undefined, text);
  }
});

test("bold is the verb and what it works on, not the small words", () => {
  const bold = (text: string) => first(text).said.atoms.filter((atom) => atom.t === "b").map((atom) => atom.s).join(" ");
  assert.equal(bold("file.read \"a\""), "Read the file");
  assert.equal(bold("json.parse $a"), "Read as JSON");
  assert.equal(bold("file.write \"a\" $b"), "Write to the file");
  assert.equal(bold("emit \"a\" $b"), "Send the event");
  assert.equal(bold("approve \"a\""), "Wait for approval");
  assert.equal(bold("math.multiply $a $b"), "Multiply");
  assert.equal(bold("time.addDays $a 14"), "Add");
  assert.equal(bold("import \"prices\" as prices"), "Use");
  assert.equal(bold("break"), "Leave the loop");
  assert.equal(bold("continue"), "Go to the next round");
});

test("nothing of the script is hidden: values without a place get a row", () => {
  const post = first("http.post \"https://example.com/api\" $invoice {type: \"json\", agent: \"workflow\", retry: 3} into $answer").said;
  assert.deepEqual([kinds(post), rowsOf(post), post.result!.s], ["b:Send to a web address", ["address: \"https://example.com/api\"", "body: $invoice", "headers: {type: \"json\", +2}"], "$answer"]);
  const extra = first("math.subtract $a 1 2").said;
  assert.deepEqual([say(extra.atoms), rowsOf(extra)], ["Take 1 from $a", ["value 3: 2"]]);
  const named = first("http.get url=\"https://example.com\"").said;
  assert.deepEqual([kinds(named).includes("g:"), rowsOf(named)], [false, ["url: \"https://example.com\""]]);
  // Each value of a step is said once: in the sentence, in a row or as the text below.
  for (const [text] of [...LANGUAGE, ...MODULES.map(([line]) => [line] as [string])]) {
    const { step: one, said } = first(text);
    if (one.kind === "code") continue;
    const keys = [...said.atoms, ...(said.rows ?? []).map((row) => row.atom)].map((atom) => atom.key);
    // The owner's picture of an "Ask" card has the prompt, who answers and the form (docs/mockups/ask-prompt). The example is in the panel.
    const isInPanel = (key: string) => one.kind === "ask" && key === "like";
    for (const { key } of one.slots) assert.ok(keys.includes(key) || said.body !== undefined || isInPanel(key), `${text}: ${key} is not shown`);
  }
});

test("what is missing in the script is a gap", () => {
  assert.equal(kinds(first("array.length").said), "b:Count b:the items in g:list");
  assert.equal(kinds(first("if\n  log 1\nendif").said), "b:If g:condition");
  assert.equal(kinds(first("think into $x\nendthink").said), "b:Ask b:the model w:: g:instruction");
});

test("return ends the workflow only where nothing goes on after it", () => {
  const all = (text: string) => {
    const ctx = ctxOf(text);
    const lines: string[] = [];
    for (const part of ctx.script.parts) walk(part, (one) => void (one.kind === "return" && lines.push(say(sentence(one, ctx).atoms))));
    return lines;
  };
  assert.deepEqual(all("for $a in $b\n  if $a == 1\n    return\n  endif\nendfor"), ["End the workflow"]);
  assert.deepEqual(all("do\n  return\nenddo\ndef f\n  return\nenddef\non \"go\"\n  return\nendon"), ["Return", "Return", "Return"]);
});

/* -------------------------------------------------------------- conditions */

const CONDITIONS: [written: string, said: string][] = [
  ["$count == 0", "$count is 0"],
  ["$count != 0", "$count is not 0"],
  ["$a > 1", "$a is more than 1"],
  ["$a >= 1", "$a is at least 1"],
  ["$a < 1", "$a is less than 1"],
  ["$a <= 1", "$a is at most 1"],
  // The text "no" and the number 5 count as yes, too. That is another thing than being yes.
  ["$late", "$late counts as yes"],
  ["$late == true", "$late is yes"],
  // The finding of the audit: this was drawn as "if $paid", its opposite.
  ["not $paid", "$paid does not count as yes"],
  ["not ($paid)", "$paid does not count as yes"],
  ["$paid == false", "$paid is no"],
  ["$paid != true", "$paid is not yes"],
  ["$x == null", "$x is nothing"],
  ["$x != null and $x != \"\"", "$x has a value and $x is not an empty text"],
  ["$a == 1 and not $b", "$a is 1 and $b does not count as yes"],
  ["not ($a == 1)", "not ($a is 1)"],
  ["not ($a or $b)", "not ($a counts as yes or $b counts as yes)"],
  ["not not $a", "not ($a does not count as yes)"],
  // "not" takes only the value right behind it.
  ["$a == not $b", "$a is (not $b)"],
  ["$a == (not $b)", "$a is (not $b)"],
  ["not $status == \"paid\"", "(not $status) is \"paid\""],
  ["not $a + 1 > 2", "(not $a) + 1 is more than 2"],
  ["$a == 1 == $b", "($a == 1) is $b"],
  ["($a == 1)", "$a is 1"],
  ["($a == 1) and ($b == 2)", "$a is 1 and $b is 2"],
  ["(($count == 0) || $late) && $rate == 0.1", "($count is 0 or $late counts as yes) and $rate is 0.1"],
  ["($count > 100 && $taxRate > 0.25) || $orders[0].total > 5000", "($count is more than 100 and $taxRate is more than 0.25) or $orders[0].total is more than 5000"],
  ["$a and $b or $c", "($a counts as yes and $b counts as yes) or $c counts as yes"],
  ["$a and $b and $c", "$a counts as yes and $b counts as yes and $c counts as yes"],
  ["$a and ($b and $c)", "$a counts as yes and ($b counts as yes and $c counts as yes)"],
  ["($a + 1) * 2 > $b", "($a + 1) * 2 is more than $b"],
  ["string.contains($a, \"x\")", "$a contains \"x\""],
  ["not string.contains $a \"x\"", "not ($a contains \"x\")"],
  ["file.exists(\"a.txt\") and $b == 1", "the file \"a.txt\" exists and $b is 1"],
  ["string.contains($a, \"x\") == false", "string.contains($a, \"x\") is no"],
  ["makeInvoice($a)", "makeInvoice($a) counts as yes"],
  ["array.length $list > 0", "(array.length $list) is more than 0"],
  ["$", "the last value counts as yes"],
  ["$.total > 3", "total of the last value is more than 3"],
  ["$n % 2", "$n % 2 is not 0"],
  ["not ($n % 2)", "$n % 2 is 0"],
  ["$a + $b", "$a + $b counts as yes"],
  // What does not depend on anything is said at once: it is nearly always a mistake.
  ["true", "yes, so always"],
  ["not true", "not yes, so never"],
  ["null", "nothing, so never"],
  ["0", "0, so never"],
  ["\"paid\"", "\"paid\", so always"],
  ["false == true", "no is yes, so never"],
  ["$a == 1 or 2", "$a is 1 or 2 counts as yes, so always"],
];

test("a condition says what it means, also with \"not\" and with brackets", () => {
  for (const [written, expected] of CONDITIONS) {
    const { said } = first(`if ${written}\n  log 1\nendif`);
    assert.equal(say(said.atoms), `If ${expected}`, written);
    const loop = first(`while ${written}\n  log 1\nendwhile`).said;
    assert.equal(say(loop.atoms), `Repeat while ${expected}`, written);
  }
});

test("each value in a condition says where it stands", () => {
  for (const [written] of CONDITIONS) {
    const whole = readValue(written)!;
    const atoms = conditionAtoms(written, whole, "0:cond").filter((atom) => atom.key !== undefined);
    assert.ok(atoms.length > 0, written);
    for (const { s, code, path = [], key } of atoms) {
      const there = path.reduce<Expr>((expr, index) => childrenOf(expr)[index], whole);
      assert.equal(written.slice(there.span.from, there.span.to), code ?? s, written);
      assert.equal(key, "0:cond");
    }
  }
});

test("\"and\", \"or\" and brackets are atoms of their own, for the rail beside them", () => {
  const { said } = first("if ($count == 0 || $late) && $rate == 0.1\n  log 1\nendif");
  assert.equal(kinds(said), "b:If w:( n:$count w:is v:0 w:or n:$late w:counts as yes w:) w:and n:$rate w:is v:0.1");
});

/* ------------------------------------------------------- ways and folding */

test("the ways of a block, and a folded block in words", () => {
  const ways = (text: string) => {
    const { step: one, ctx } = first(text);
    return one.ways.map((way) => say(waySentence(one, way, ctx)));
  };
  const chain = "if $count > 10 && $rate > 0\n  log 1\n  log 2\nelseif $count == 0\n  log 3\nelse\nendif";
  assert.deepEqual(ways(chain), ["If $count is more than 10 and $rate is more than 0", "Otherwise if $count is 0", "Otherwise"]);
  assert.deepEqual(ways("do\n  log 1\ncatch $error\n  log 2\nenddo"), ["Try", "If it fails, $error"]);
  assert.deepEqual(ways("together\n  log 1\n  @title \"Send it\"\n  do\n    log 2\n  enddo\n  do $a into $x\n    log 3\n  enddo\nendtogether"), ["Lane 1", "Send it", "Lane 3, with only $a, gives $x"]);
  assert.deepEqual(ways("if $a\n  log 1\nendif"), [""]);

  const folded = first(chain);
  const { atoms, words } = foldedSentence(folded.step, folded.ctx);
  assert.equal(say(atoms), "If $count is more than 10 and $rate is more than 0, and 2 other ways");
  assert.equal(words, "2 steps. $count is 0: 1 step. Otherwise: empty");

  const ctx = ctxOf(ORDERS);
  const at = (start: string) => findStep(ctx.script, idOf(ctx.script, start))!;
  assert.equal(blockWords(at("for $order").ways[0], ctx), "6 steps: If, Multiply, makeInvoice, Add, Log");
  assert.equal(blockWords(at("if $count").ways[0], ctx), "2 steps: Log, End the workflow");
  assert.equal(blockWords(at("if $order.status").ways[1], ctx), "1 step: Log \"Waiting for payment:\" $order.id");
  assert.equal(foldedSentence(at("if $order.status"), ctx).words, "Then: 4 steps. Otherwise: 1 step");
});

/* ------------------------------------------------- values, texts, drafts */

test("a value that is shown shorter keeps its own text", () => {
  const value = (text: string) => first(`$x = ${text}`).said.atoms[3];
  assert.deepEqual(value("true"), { t: "v", s: "yes", key: "value", code: "true" });
  assert.deepEqual(value("'paid'"), { t: "v", s: "\"paid\"", key: "value", code: "'paid'" });
  assert.deepEqual(value("\"paid\""), { t: "v", s: "\"paid\"", key: "value" });
  assert.equal(value("`Hello $name`").s, "`Hello $name`");
  assert.equal(value("[\"invoice\", \"web\"]").s, "[2 items]");
  assert.equal(value("[]").s, "an empty list");
  assert.equal(value("[1,\n  2]").s, "[1, 2]");
  assert.deepEqual(value("$"), { t: "n", s: "the last value", key: "value", code: "$" });
  // What can not be seen in a text is said, and a quote in it does not end it.
  assert.equal(value("\"a\\nb\\t\"").s, "\"a\\nb\\t\"");
  assert.equal(value("\"a\nb\"").s, "\"a\\nb\"");
  assert.equal(value("`a\n  $b`").s, "`a\\n  $b`");
  assert.equal(value("\"He said \\\"hi\\\"\"").s, "\"He said \\\"hi\\\"\"");
  assert.equal(value("'a \"b\"'").s, "\"a \\\"b\\\"\"");
});

test("a line of text for the step list says all of the step", () => {
  const line = (text: string) => tell(first(text).said);
  assert.equal(line("set $due as (($order.total + $shipping) * (1 + $taxRate)) - $discount"), "Set $due to (($order.total + $shipping) * (1 + $taxRate)) - $discount");
  assert.equal(line("think\n  Say hello\n  to all\nendthink"), "Ask the model: Say hello to all");
  assert.equal(line("$row = {id: 1, name: $name}"), "Set $row: id 1, name $name");
  assert.equal(line("log 1"), "Log 1");
});

test("a call of an own function shows its values, and more than two of them as rows", () => {
  const ctx = ctxOf("def f $a $b\n  log $a\nenddef\nf $x 1\nf $x 1 2\nf $x $b=2");
  const said = stepsOf(ctx.script.parts[0].list).map((one) => sentence(one, ctx));
  assert.deepEqual(said.map((one) => kinds(one)), ["b:f n:$x v:1", "b:f", "b:f n:$x"]);
  assert.deepEqual(said.map(rowsOf), [[], ["a: $x", "b: 1", "value 3: 2"], ["b: 2"]]);
  assert.ok(said.every((one) => one.own));
});

test("a long piece of script shows its first line and how much more there is", () => {
  const { said } = first("---\nfree text\nmore of it\n---");
  assert.deepEqual([say(said.atoms), said.body, said.more], ["Script", "---", "+3 lines"]);
});

test("a step that is not finished shows its gaps", () => {
  assert.equal(kinds(draftSentence(step("time.addDays"), {})), "b:Add g:number w:days to g:date");
  assert.equal(kinds(draftSentence(step("time.addDays"), { "arg:1": "1" })), "b:Add v:1 w:day to g:date");
  assert.equal(kinds(draftSentence(step("if"), {})), "b:If g:condition");
  assert.equal(kinds(draftSentence(step("if"), { cond: "not $paid" })), "b:If n:$paid w:does not count as yes");
  assert.equal(kinds(draftSentence(step("for"), { list: "$orders" })), "b:For each g:item w:in n:$orders");
  assert.equal(kinds(draftSentence(step("for"), { item: "$o", list: "$orders" })), "b:For each n:$o w:in n:$orders");
  assert.equal(draftSentence(step("math.add"), {}, "$sum").result!.s, "$sum");
  const own = withFunctions(catalog, [{ name: "makeInvoice", params: ["$order", "$number"] }]).byId.get("own:makeInvoice")!;
  assert.deepEqual([kinds(draftSentence(own, { "arg:0": "$order" })), draftSentence(own, {}).own], ["b:makeInvoice n:$order g:number", true]);
});
