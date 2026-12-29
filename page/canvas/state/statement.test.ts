import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "../layout/layout-testing.ts";
import { readScript, stepsOf } from "../model/read.ts";
import { stopsOf } from "../model/runner.ts";
import { itemNameFor, missingIn, refusedIn, statementFor, whyRefused } from "./statement.ts";

const written = (id: string, values: Record<string, string> = {}, result: string | null = null): string => {
  const statement = statementFor(catalog.byId.get(id)!, values, result);
  return "why" in statement ? `refused: ${statement.why}` : statement.text;
};

test("a picked step is written as the language wants it", () => {
  assert.equal(written("log", { "arg:0": '"Hello"' }), 'log "Hello"\n');
  assert.equal(written("math.add", { "arg:0": "1", "arg:1": "$b" }, "$sum"), "math.add 1 $b into $sum\n");
  assert.match(written("for", { name: "$order", list: "$orders" }), /^for \$order in \$orders\n\nendfor\n$/);
  assert.match(written("if", { "0:cond": "$a > 1" }), /^if \$a > 1 then\n\nendif\n$/);
  assert.match(written("group"), /^do\n\nenddo\n$/);
});

test("every step of the list can be written with a value in all it needs, and be read again", () => {
  const sample: Record<string, string> = { list: "[1]", name: "$x", "0:cond": "$a > 1", from: "1", to: "2", times: "2" };
  const wrong: string[] = [];
  let count = 0;
  for (const entry of catalog.byId.values()) {
    if (entry.adds) continue;
    const values: Record<string, string> = {};
    for (let guard = 0; guard < 12; guard++) {
      const [key] = missingIn(entry, values);
      if (key === undefined) break;
      values[key] = sample[key] ?? (["think", "remember"].includes(entry.id) && key === "text" ? "Words" : '"a"');
    }
    const text = written(entry.id, values);
    const script = readScript(text);
    count++;
    if (text.startsWith("refused") || script.problems.length > 0 || stepsOf(script.parts[0].list).length !== 1 || stopsOf(text).length > 0) wrong.push(`${entry.id}: ${text}`);
  }
  assert.deepEqual(wrong.slice(0, 10), []);
  assert.ok(count > 50, `only ${count} steps were tried`);
});

test("the item of a loop is named after its list", () => {
  assert.deepEqual(["$orders", "$order.lines", "$entries", "$boxes", "$news.data", "$status", "[1, 2]", "$s"].map(itemNameFor), ["order", "line", "entry", "box", "item", "item", "item", "item"]);
});

test("a refusal says which value it is about, and does not blame one for what another still lacks", () => {
  const post = catalog.byId.get("http.post")!;
  assert.equal(whyRefused(post, { "arg:0": '"https://x.y"' }, "arg:0"), null);
  assert.equal(whyRefused(post, { "arg:2": "{a: 1}" }, "arg:2"), null, "that the address is empty is no fault of the headers");
  const file = catalog.byId.get("import")!;
  assert.match(whyRefused(file, { alias: "a b" }, "alias") ?? "", /^A name begins with a letter/);
  assert.equal(refusedIn(file, { values: { alias: "a b", path: '"prices"' }, result: null })?.key, "alias");
  assert.equal(refusedIn(file, { values: { alias: "p", path: '"prices"' }, result: null }), null);
});
