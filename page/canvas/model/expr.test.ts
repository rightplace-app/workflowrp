import assert from "node:assert/strict";
import { test } from "node:test";
import { readValue } from "./expr.ts";
import type { Expr } from "./types.ts";

/** The value with a bracket around every calculation and call, each piece cut out of the text by its span. */
function show(text: string, e: Expr): string {
  const cut = text.slice(e.span.from, e.span.to);
  switch (e.type) {
    case "binary":
      assert.deepEqual(e.span, { from: e.left.span.from, to: e.right.span.to });
      return `(${show(text, e.left)} ${text.slice(e.opSpan.from, e.opSpan.to)}${text.slice(e.opSpan.from, e.opSpan.to) === e.op ? "" : `=${e.op}`} ${show(text, e.right)})`;
    case "not": case "minus":
      return `${e.type}(${show(text, e.value)})`;
    case "group":
      assert.ok(cut.startsWith("(") && cut.endsWith(")"));
      return `group(${show(text, e.inner)})`;
    case "call":
      return `${e.name}${e.brackets ? "()" : ""}<${e.args.map((arg) => show(text, arg)).join(" ; ")}>`;
    case "list":
      return `[${e.items.map((item) => show(text, item)).join(" ; ")}]`;
    case "object":
      return `{${e.entries.map((entry) => `${entry.key}|${text.slice(entry.keySpan.from, entry.keySpan.to)}: ${show(text, entry.value)}`).join(" ; ")}}`;
    case "code": case "run":
      return `${e.type}<${cut}>`;
    default:
      return cut;
  }
}
const read = (text: string): string | null => {
  const value = readValue(text);
  return value && show(text, value);
};

test("plain values say what they are", () => {
  const of = (text: string) => {
    const { span: _span, ...rest } = readValue(text)!;
    return rest;
  };
  assert.deepEqual(of("3.5"), { type: "number", value: 3.5 });
  assert.deepEqual(of("-1"), { type: "number", value: -1 });
  assert.deepEqual(of("TRUE"), { type: "flag", value: true });
  assert.deepEqual(of("null"), { type: "empty" });
  assert.deepEqual(of(`"a\\"b\\n # c"`), { type: "text", value: `a"b\n # c`, quote: `"` });
  assert.deepEqual(of("`Hello $name`"), { type: "text", value: "Hello $name", quote: "`" });
  assert.deepEqual(of("$order.items[0].name"), { type: "name", name: "$order", path: ".items[0].name" });
  assert.deepEqual(of("$rows[$i + 1]"), { type: "name", name: "$rows", path: "[$i + 1]" });
});

test("spaces around a value do not belong to it", () => {
  assert.deepEqual(readValue("  $a  ")!.span, { from: 2, to: 4 });
  assert.deepEqual(readValue("log $a + 1 end", 4, 10)!.span, { from: 4, to: 10 });
});

test("signs bind as the language says", () => {
  assert.equal(read("$a or $b and $c == 1 + 2 * 3"), "($a or ($b and ($c == (1 + (2 * 3)))))");
  assert.equal(read("$a - $b - $c"), "(($a - $b) - $c)");
  assert.equal(read("$a == $b > 1"), "($a == ($b > 1))");
  assert.equal(read("$a && $b || $c"), "(($a &&=and $b) ||=or $c)");
  assert.equal(read("$a AND $b"), "($a AND=and $b)");
});

test("not and minus take only the value beside them", () => {
  assert.equal(read("not $a == 1"), "(not($a) == 1)");
  assert.equal(read("- $a * 2"), "(minus($a) * 2)");
});

test("brackets stay visible", () => {
  assert.equal(read("($a + 1) * 2"), "(group(($a + 1)) * 2)");
  assert.equal(read("not ($a and $b)"), "not(group(($a and $b)))");
});

test("-1 is a number, so $a -1 is two values; $a - 1 is a calculation", () => {
  assert.equal(read("$a -1"), null);
  assert.equal(read("$a - 1"), "($a - 1)");
  assert.equal(read("$a - -1"), "($a - -1)");
});

test("lists and objects go over lines, with comments and a last comma", () => {
  assert.equal(read(`[1, # one\n  $a,\n]`), "[1 ; $a]");
  assert.equal(read(`{id: 1, "full name": [ ], if: {a: $b}}`), `{id|id: 1 ; full name|"full name": [] ; if|if: {a|a: $b}}`);
});

test("calls with and without brackets", () => {
  assert.equal(read(`math.add($a, f(1), 2 + 3)`), "math.add()<$a ; f()<1> ; (2 + 3)>");
  assert.equal(read(`math.max 3 $a.total`), "math.max<3 ; $a.total>");
  assert.equal(read(`string.length $a > 5`), "(string.length<$a> > 5)");
  assert.equal(read(`f`), "f<>");
});

test("what has a place but no form of ours is kept as it is written", () => {
  assert.equal(read("f(1).name"), "code<f(1).name>");
  assert.equal(read("1e5"), "code<1e5>");
  assert.equal(read("$(math.add 1 2) + 1"), "(run<$(math.add 1 2)> + 1)");
});

test("no value, more than one value, or half a value gives nothing", () => {
  for (const text of ["", "  ", "1 2", "1 +", "(1", "[1, 2", `"open`, "$a ~ 5", "if", "{a 1}", "a.b.c", "$a # comment", "1\n2"]) assert.equal(read(text), null, text);
});

test("endless nesting and endless sums end without an error", () => {
  for (const text of ["(".repeat(50000), `${"(".repeat(5000)}1${")".repeat(5000)}`, `1${" + 1".repeat(50000)}`, "not ".repeat(50000) + "1", "{[".repeat(20000), `${"{[".repeat(3000)}1${"]: 1}".repeat(3000)}`, "f ".repeat(50000), "$a" + "[$a".repeat(5000) + "]".repeat(5000)]) {
    assert.doesNotThrow(() => readValue(text));
  }
});
