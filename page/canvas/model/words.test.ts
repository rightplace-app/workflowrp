import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTemplate, say, STEP_WORDS } from "./words.ts";
import type { Piece } from "./words.ts";

/** The sentence of a step for the values of a line of script, in the order of the script. */
const line = (id: string, ...values: string[]): string => {
  const keys = values.map((_, i) => `arg:${i}`);
  return say(parseTemplate(STEP_WORDS[id]!.sentence, keys), (key) => values[Number(key.slice(4))] ?? "___");
};

test("a sentence comes apart into its verb, its words and the places of its values", () => {
  assert.deepEqual(parseTemplate("*Add* {1} to the end of {0}"), [
    { kind: "verb", text: "Add" }, { kind: "slot", key: "arg:1" }, { kind: "word", text: "to the end of" }, { kind: "slot", key: "arg:0" },
  ] satisfies Piece[]);
  assert.deepEqual(parseTemplate("*For each* {item} in {list}").filter((p) => p.kind === "slot").map((p) => p.key), ["item", "list"]);
  assert.deepEqual(parseTemplate("*Leave* the loop"), [{ kind: "verb", text: "Leave" }, { kind: "word", text: "the loop" }]);
});

test("what is optional is said only when it is written; a value that is missing keeps its gap", () => {
  assert.equal(line("math.round", "$net", "2"), "Round $net to 2 places");
  assert.equal(line("math.round", "$net"), "Round $net");
  assert.equal(line("math.random"), "Pick a random whole number");
  assert.equal(line("file.write", "$path"), "Write ___ to the file $path");
  assert.equal(line("http.post", "$url", "$order"), "Send $order to the web address $url");
  assert.equal(line("http.post", "$url"), "Send to the web address $url");
  assert.equal(line("http.put", "$url", "$order", "$headers"), "Replace what is at the web address $url with $order, using the headers $headers");
  assert.equal(line("string.padLeft", "$n", "3"), "Fill the start of $n up to 3 characters");
  // Without `written` everything it can say is there.
  assert.equal(say(parseTemplate("*Return*[ {value}]"), () => "$x"), "Return $x");
  assert.equal(say(parseTemplate("*Return*[ {value}]", []), () => "$x"), "Return");
});

test("a step for any number of values reads right with one, two and many", () => {
  assert.equal(line("math.add", "$count"), "Add $count");
  assert.equal(line("math.add", "$count", "1"), "Add 1 to $count");
  assert.equal(line("math.add", "$a", "$b", "3"), "Add $a, $b and 3");
  assert.equal(line("math.add"), "Add ___");
  assert.equal(line("math.max", "$prices"), "Find the largest of $prices");
  assert.equal(line("string.concat", "$first", "\" \"", "$last"), "Join $first, \" \" and $last");
  assert.equal(line("array.create"), "Make an empty list");
  assert.equal(line("array.create", "1", "2"), "Make a list of 1 and 2");
  // Eleven values: the order is that of their numbers, not of their letters.
  const many = Array.from({ length: 11 }, (_, i) => `arg:${i}`);
  assert.deepEqual(parseTemplate("*Add* {all}", [...many].reverse()).filter((p) => p.kind === "slot").map((p) => p.key), many);
  assert.equal(say(parseTemplate("*Log* {each}", ["arg:0", "arg:1"]), (key) => (key === "arg:0" ? "\"Waiting:\"" : "$id")), "Log \"Waiting:\" $id");
});

test("one day, two days", () => {
  assert.equal(line("time.addDays", "$date", "1"), "Add 1 day to $date");
  assert.equal(line("time.addDays", "$date", "14"), "Add 14 days to $date");
  assert.equal(line("time.addDays", "$date", "$days"), "Add $days days to $date");
  assert.equal(line("math.round", "$net", "1"), "Round $net to 1 place");
  // The 1 is the text here, and not the number of times.
  assert.equal(line("string.repeat", "1", "3"), "Repeat the text 1 3 times");
});

test("the sentences are those of the approved design", () => {
  assert.equal(line("file.read", "\"orders/today.json\""), "Read the file \"orders/today.json\"");
  assert.equal(line("json.parse", "$text"), "Read $text as JSON");
  assert.equal(line("json.stringify", "$invoice"), "Write $invoice as JSON");
  assert.equal(line("array.length", "$orders"), "Count the items in $orders");
  assert.equal(line("array.push", "$done", "$order"), "Add $order to the end of $done");
  assert.equal(line("math.multiply", "$order.total", "$taxRate"), "Multiply $order.total by $taxRate");
  assert.equal(line("math.add", "$nextNumber", "1"), "Add 1 to $nextNumber");
  assert.equal(line("math.subtract", "$left", "1"), "Take 1 from $left");
  assert.equal(line("string.concat", "\"outbox/invoice-\"", "$number", "\".json\""), "Join \"outbox/invoice-\", $number and \".json\"");
  assert.equal(line("file.write", "$path", "$text"), "Write $text to the file $path");
  assert.equal(line("file.append", "$path", "$text"), "Add $text to the end of the file $path");
  assert.equal(line("http.get", "$address"), "Fetch $address");
  assert.equal(line("time.now"), "The time now");
  assert.equal(line("time.diffDays", "$a", "$b"), "Days between $a and $b");
});

test("values that are easy to turn round stand in the right place", () => {
  assert.equal(line("math.divide", "10", "2"), "Divide 10 by 2");
  assert.equal(line("math.mod", "17", "5"), "Get the remainder of 17 divided by 5");
  assert.equal(line("math.pow", "2", "8"), "Raise 2 to the power of 8");
  assert.equal(line("string.replace", "$body", "\"old\"", "\"new\""), "Replace every \"old\" with \"new\" in $body");
  assert.equal(line("string.contains", "$email", "\"@\""), "Check whether $email contains \"@\"");
  assert.equal(line("string.indexOf", "$email", "\"@\""), "Find the first position of \"@\" in $email");
  assert.equal(line("string.padLeft", "\"5\"", "3", "\"0\""), "Fill the start of \"5\" with \"0\" up to 3 characters");
  assert.equal(line("array.set", "$items", "0", "\"new\""), "Set the item at position 0 of $items to \"new\"");
  assert.equal(line("array.slice", "$items", "1", "3"), "Get the items of $items from position 1 to just before 3");
  assert.equal(line("crypto.hmac", "$body", "$secret", "\"sha256\""), "Sign $body with the key $secret, using \"sha256\"");
  assert.equal(line("env.get", "\"PATH\"", "\"/bin\""), "Read the environment value \"PATH\", or use \"/bin\"");
  assert.equal(line("test.assertGreater", "$count", "0", "\"no rows\""), "Test that $count is more than 0, or say \"no rows\"");
  assert.equal(line("test.assertTrue", "$ready", "\"not ready\""), "Test that $ready is yes, or say \"not ready\"");
});
