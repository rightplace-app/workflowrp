import assert from "node:assert/strict";
import { test } from "node:test";
import { addGroup, addTest, childrenOf, moveTest, removeTest, replaceTest, setJoin } from "./edit-condition.ts";
import type { Join } from "./edit-condition.ts";
import { dice } from "./edit-testing.ts";
import { readValue } from "./expr.ts";
import type { Expr } from "./types.ts";

/* ----------------------------------------------------------- what is true */

type Names = Record<string, boolean>;

function worth(expr: Expr, names: Names): boolean {
  switch (expr.type) {
    case "name": return names[expr.name];
    case "not": return !worth(expr.value, names);
    case "group": return worth(expr.inner, names);
    case "binary": {
      const [a, b] = [worth(expr.left, names), worth(expr.right, names)];
      return expr.op === "and" ? a && b : expr.op === "or" ? a || b : expr.op === "==" ? a === b : assert.fail(expr.op);
    }
    default: return assert.fail(expr.type);
  }
}

const NAMES = ["$a", "$b", "$c", "$d", "$e", "$f"];
const ROWS: Names[] = Array.from({ length: 64 }, (_, row) => Object.fromEntries(NAMES.map((name, bit) => [name, (row >> bit) % 2 === 1])));

const parsed = (text: string): Expr => readValue(text) ?? assert.fail(`${text} is not one value`);
const at = (expr: Expr, path: readonly number[]): Expr => path.reduce((one, index) => childrenOf(one)[index], expr);

/** The tree with something else at one place: what the edit should mean, worked out without any text. */
function swap(expr: Expr, path: readonly number[], change: (old: Expr) => Expr): Expr {
  if (path.length === 0) return change(expr);
  const [index, ...rest] = path;
  switch (expr.type) {
    case "not": return { ...expr, value: swap(expr.value, rest, change) };
    case "group": return { ...expr, inner: swap(expr.inner, rest, change) };
    case "binary": return index === 0 ? { ...expr, left: swap(expr.left, rest, change) } : { ...expr, right: swap(expr.right, rest, change) };
    default: return assert.fail(expr.type);
  }
}
const both = (left: Expr, op: Join, right: Expr): Expr => ({ type: "binary", span: left.span, opSpan: left.span, op, left, right });

function cut(expr: Expr, path: readonly number[]): Expr | null {
  if (path.length === 0) return null;
  const [index, ...rest] = path;
  const left = cut(childrenOf(expr)[index], rest);
  if (left) return swap(expr, [index], () => left);
  return expr.type === "binary" ? childrenOf(expr)[1 - index] : null;
}

function turned(expr: Expr, op: string, join: Join): Expr {
  return expr.type === "binary" && expr.op === op ? { ...expr, op: join, left: turned(expr.left, op, join), right: turned(expr.right, op, join) } : expr;
}

/** Every place that is true or false for the condition as a whole. */
function places(expr: Expr, path: number[] = []): number[][] {
  const goesOn = expr.type === "group" || expr.type === "not" || (expr.type === "binary" && (expr.op === "and" || expr.op === "or"));
  return [path, ...(goesOn ? childrenOf(expr).flatMap((child, index) => places(child, [...path, index])) : [])];
}

const means = (text: string | null, wanted: Expr, from: string): void => {
  assert.ok(text !== null, `nothing came back from ${from}`);
  const now = parsed(text);
  for (const names of ROWS) assert.equal(worth(now, names), worth(wanted, names), `${from} became ${text}`);
};

/* ------------------------------------------------------------------ tests */

test("A8: changing one number keeps the brackets and the signs", () => {
  assert.equal(replaceTest("$a > 1 && ($b > 1 || $c > 1)", [1, 0, 1, 1], "5"), "$a > 1 && ($b > 1 || $c > 5)");
  assert.equal(replaceTest("($a  >  1)and not $b", [0, 0, 0], "$order.total"), "($order.total  >  1)and not $b");
});

test("brackets are added where the meaning needs them, and where \"and\" would stand beside \"or\"", () => {
  assert.equal(addTest("$a > 1 && $b > 1", [], "or", "$c"), "($a > 1 && $b > 1) || $c");
  assert.equal(addTest("$a or $b", [1], "and", "$d"), "$a or ($b and $d)");
  assert.equal(addGroup("$a or $b", [1], "and", "$d"), "$a or ($b and ($d))");
  assert.equal(moveTest("$a or ($b and $c)", [1, 0], [0], "after"), "$a or ($b and $c)");
  assert.equal(moveTest("$a or ($b and $c)", [1, 0, 0], [0], "after"), "$a or $b or ($c)");
  assert.equal(replaceTest("$a or $b", [1], "$c and $d"), "$a or ($c and $d)");
  assert.equal(setJoin("$a or $b or $c", [0], "and"), "($a and $b) or $c");
  // What somebody wrote without them is not written anew.
  assert.equal(addTest("$a and $b or $c", [], "or", "$d"), "$a and $b or $c or $d");
  assert.equal(replaceTest("$a and $b or $c", [0, 1], "$d"), "$a and $d or $c");
  assert.equal(addTest("$a or $b", [], "and", "$c"), "($a or $b) and $c");
  assert.equal(addTest("$a and $b", [1], "or", "$c"), "$a and ($b or $c)");
  assert.equal(addTest("$a and $b", [], "and", "$c or $d"), "$a and $b and ($c or $d)");
  assert.equal(replaceTest("$a * 2 > 5", [0, 0], "$b + 1"), "($b + 1) * 2 > 5");
  assert.equal(replaceTest("$a - $b > 5", [0, 1], "$b - 1"), "$a - ($b - 1) > 5");
  assert.equal(replaceTest("not $a", [0], "$a and $b"), "not ($a and $b)");
});

test("the writing is taken from the condition", () => {
  assert.equal(addTest("$a AND $b", [], "or", "$c"), "($a AND $b) OR $c");
  assert.equal(addTest("$a || $b", [1], "and", "$c"), "$a || ($b && $c)");
  assert.equal(addTest("$a", [], "and", "$b"), "$a and $b");
  assert.equal(addGroup("$a && $b", [], "or", "$c > 1"), "($a && $b) || ($c > 1)");
  assert.equal(setJoin("$a && $b && $c", [], "or"), "$a || $b || $c");
  assert.equal(setJoin("$a and ($b or $c)", [1], "and"), "$a and ($b and $c)");
});

test("a test is taken away together with its sign", () => {
  assert.equal(removeTest("$a and $b or $c", [0, 1]), "$a or $c");
  assert.equal(removeTest("$a and ($b or $c)", [1]), "$a");
  assert.equal(removeTest("$a and not ($b)", [1, 0, 0]), "$a");
  assert.equal(removeTest("$a", []), null, "nothing would be left");
  assert.equal(removeTest("($a)", [0]), null);
  assert.equal(removeTest("$a > 1", [0]), null, "one side of a comparison is no test");
});

test("a test moves in its group and into another one", () => {
  assert.equal(moveTest("$a and $b and $c", [1], [0, 0], "before"), "$c and $a and $b");
  assert.equal(moveTest("($a or $b) and $c", [1], [0, 0, 0], "after"), "($a or $c or $b)");
  assert.equal(moveTest("($a or $b) and $c", [0, 0, 1], [0], "after"), "($a) and $b and $c");
  assert.equal(moveTest("($a or $b) and $c", [0], [0, 0, 1], "after"), null, "not into itself");
});

test("half a condition, or a place that is not there, gives nothing", () => {
  assert.equal(addTest("$a and", [], "and", "$b"), null);
  assert.equal(addTest("$a", [], "and", "$b or"), null);
  assert.equal(replaceTest("$a", [0], "$b"), null);
  assert.equal(setJoin("$a", [], "or"), null);
});

test("over 400 conditions every edit means what it says", () => {
  const random = dice(11);
  const pick = <T>(of: readonly T[]): T => of[random(of.length)];
  const made = (deep: number): string => {
    const kind = deep === 0 ? 0 : random(6);
    if (kind === 0) return pick(["$a", "$b", "$c", "$d"]);
    if (kind === 1) return `not ${made(deep - 1)}`;
    if (kind === 2) return `(${made(deep - 1)})`;
    return `${made(deep - 1)}${pick([" and ", " or ", " && ", " || ", " == ", " and\t"])}${made(deep - 1)}`;
  };
  for (let round = 0; round < 400; round++) {
    const text = made(4);
    const tree = parsed(text);
    const all = places(tree);
    const path = pick(all);
    const join = pick(["and", "or"] as const);
    const added = pick(["$e", "$e or $f", "$e and $f", "not $e", "$e == $f"]);
    const from = `${JSON.stringify(text)} at [${path}] with ${join} ${added}`;

    means(replaceTest(text, path, added), swap(tree, path, () => parsed(added)), `replaceTest ${from}`);
    means(addTest(text, path, join, added), swap(tree, path, (old) => both(old, join, parsed(added))), `addTest ${from}`);
    means(addGroup(text, path, join, added), swap(tree, path, (old) => both(old, join, parsed(added))), `addGroup ${from}`);

    const less = cut(tree, path);
    if (less) means(removeTest(text, path), less, `removeTest ${from}`);
    else assert.equal(removeTest(text, path), null);

    const place = [...path];
    while (at(tree, place).type === "group") place.push(0);
    const group = at(tree, place);
    if (group.type === "binary" && (group.op === "and" || group.op === "or")) means(setJoin(text, path, join), swap(tree, place, (old) => turned(old, group.op, join)), `setJoin ${from}`);
    else assert.equal(setJoin(text, path, join), null);

    const to = pick(all);
    const moved = moveTest(text, path, to, pick(["before", "after"] as const));
    const inside = path.every((index, step) => to[step] === index);
    assert.equal(moved === null, inside, `moveTest from [${path}] to [${to}] in ${JSON.stringify(text)}`);
    if (moved !== null) assert.deepEqual(moved.match(/\$\w/g)!.sort(), text.match(/\$\w/g)!.sort());
  }
});
