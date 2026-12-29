/**
 * A condition as rows: one for each test, and a set-in group for what stands in brackets.
 *
 * The rows are only a way to look at the text of the condition. Every change goes through the helpers
 * of `model/edit-condition.ts`, which keep the brackets that are there and add those that are needed.
 */
import { addGroup, addTest, moveTest, removeTest, replaceTest, setJoin } from "../../model/edit.ts";
import type { Join } from "../../model/edit.ts";
import { readValue } from "../../model/read.ts";
import type { BinaryOp, Expr } from "../../model/types.ts";
import { partAt, textAt } from "./pieces.ts";
import type { Path } from "./pieces.ts";

export interface Side { path: Path; expr: Expr }

export interface Test {
  kind: "test";
  /** The place of the test, and the same with the brackets that stand around it alone. */
  path: Path;
  outer: Path;
  /** `null`: the form has no words for it, so it is one field with its text. */
  op: Op | null;
  left: Side;
  right: Side | null;
}

export interface Group {
  kind: "group";
  /** The place of what is joined, inside of the brackets, and the same with the brackets. */
  path: Path;
  outer: Path;
  join: Join;
  members: (Test | Group)[];
}

export type Op = "is" | "not" | "more" | "atLeast" | "less" | "atMost" | "has" | "nothing" | "contains" | "lacks" | "starts" | "ends" | "holds" | "misses" | "yes" | "no";

interface OpWords {
  words: string;
  /** The test with a 0 where the values go. The model puts them in, with brackets where they are needed. */
  form: string;
  left: Path;
  right?: Path;
}

/** In the order of the menu, with a line between the groups. The words are those of the card. */
export const OPS: Record<Op, OpWords> = {
  is: { words: "is", form: "0 == 0", left: [0], right: [1] },
  not: { words: "is not", form: "0 != 0", left: [0], right: [1] },
  more: { words: "is more than", form: "0 > 0", left: [0], right: [1] },
  atLeast: { words: "is at least", form: "0 >= 0", left: [0], right: [1] },
  less: { words: "is less than", form: "0 < 0", left: [0], right: [1] },
  atMost: { words: "is at most", form: "0 <= 0", left: [0], right: [1] },
  has: { words: "has a value", form: "0 != null", left: [0] },
  nothing: { words: "is nothing", form: "0 == null", left: [0] },
  contains: { words: "contains the text", form: "string.contains(0, 0)", left: [0], right: [1] },
  lacks: { words: "does not contain the text", form: "not string.contains(0, 0)", left: [0, 0], right: [0, 1] },
  starts: { words: "starts with", form: "string.startsWith(0, 0)", left: [0], right: [1] },
  ends: { words: "ends with", form: "string.endsWith(0, 0)", left: [0], right: [1] },
  holds: { words: "contains the item", form: "array.contains(0, 0)", left: [0], right: [1] },
  misses: { words: "does not contain the item", form: "not array.contains(0, 0)", left: [0, 0], right: [0, 1] },
  yes: { words: "counts as yes", form: "0", left: [] },
  no: { words: "does not count as yes", form: "not 0", left: [0] },
};
export const OP_GROUPS: readonly (readonly Op[])[] = [["is", "not", "more", "atLeast", "less", "atMost"], ["has", "nothing", "yes", "no"], ["contains", "lacks", "starts", "ends"], ["holds", "misses"]];

const SIGNS: Partial<Record<BinaryOp, Op>> = { "==": "is", "!=": "not", ">": "more", ">=": "atLeast", "<": "less", "<=": "atMost" };
const CHECKS: Record<string, [yes: Op, no: Op | null]> = { "string.contains": ["contains", "lacks"], "string.startsWith": ["starts", null], "string.endsWith": ["ends", null], "array.contains": ["holds", "misses"] };

type Joined = Extract<Expr, { type: "binary" }> & { op: Join };
const isJoined = (expr: Expr): expr is Joined => expr.type === "binary" && (expr.op === "and" || expr.op === "or");
const isTest = (expr: Expr): boolean => expr.type === "not" || (expr.type === "binary" && (isJoined(expr) || SIGNS[expr.op] !== undefined));

/** What stands in the brackets, however many there are. */
function bare(expr: Expr, path: Path): [Expr, Path] {
  while (expr.type === "group") [expr, path] = [expr.inner, [...path, 0]];
  return [expr, path];
}

/** The rows of a condition; `null` when it can not be read or is empty. */
export function treeOf(condition: string): Test | Group | null {
  const expr = readValue(condition);
  return expr && nodeOf(expr, []);
}

function nodeOf(whole: Expr, outer: Path): Test | Group {
  const [expr, path] = bare(whole, outer);
  if (!isJoined(expr)) return testOf(expr, path, outer);
  const members: (Test | Group)[] = [];
  // `a and b and c` is one group of three. With brackets of its own a part of it stays a group.
  const collect = (one: Expr, at: Path) => {
    if (isJoined(one) && one.op === expr.op) {
      collect(one.left, [...at, 0]);
      collect(one.right, [...at, 1]);
    } else members.push(nodeOf(one, at));
  };
  collect(expr, path);
  return { kind: "group", path, outer, join: expr.op, members };
}

function testOf(expr: Expr, path: Path, outer: Path): Test {
  const of = (op: Op, left: Side, right: Side | null = null): Test => ({ kind: "test", path, outer, op, left, right });
  const at = (...rest: number[]): Path => [...path, ...rest];
  if (expr.type === "binary" && SIGNS[expr.op]) {
    const left = { path: at(0), expr: expr.left };
    if (expr.right.type === "empty" && (expr.op === "==" || expr.op === "!=")) return of(expr.op === "==" ? "nothing" : "has", left);
    return of(SIGNS[expr.op]!, left, { path: at(1), expr: expr.right });
  }
  const [inner, within] = expr.type === "not" ? bare(expr.value, at(0)) : [expr, path];
  if (inner.type === "call" && inner.args.length === 2 && CHECKS[inner.name]) {
    const op = CHECKS[inner.name][expr.type === "not" ? 1 : 0];
    if (op) return of(op, { path: [...within, 0], expr: inner.args[0] }, { path: [...within, 1], expr: inner.args[1] });
  }
  if (expr.type === "not") return isTest(inner) || inner.type === "call" ? { ...of("no", { path, expr }), op: null } : of("no", { path: within, expr: inner });
  return of("yes", { path, expr });
}

/** All tests, in the order in which they are read. */
export const testsOf = (node: Test | Group): Test[] => (node.kind === "test" ? [node] : node.members.flatMap(testsOf));

/** All groups, the one around everything first. */
export const groupsOf = (node: Test | Group): Group[] => (node.kind === "test" ? [] : [node, ...node.members.flatMap(groupsOf)]);

/* ----------------------------------------------------------------- changes */

/** The same test with other words between its values. A side it did not have begins as 0, to be typed over. */
export function setOp(condition: string, test: Test, op: Op): string | null {
  const { form, left, right } = OPS[op];
  const first = textAt(condition, test.left.expr);
  let text: string | null = left.length === 0 ? first : replaceTest(form, left, first);
  // Brackets around the first value make its path longer, never the one of the second.
  if (text !== null && right && test.right) text = replaceTest(text, right, textAt(condition, test.right.expr));
  return text === null ? null : replaceTest(condition, test.path, text);
}

/** Where the second value of the test at this place stands. */
export function rightOf(condition: string, outer: Path): Path | null {
  const expr = partAt(condition, outer);
  const node = expr && nodeOf(expr, outer);
  return node?.kind === "test" ? (node.right?.path ?? null) : null;
}

export interface Added { text: string; /** The test to begin with. */ path: Path }

/** The place of what was put behind the thing at `path`. */
function behind(text: string, path: Path): Path {
  let at = path;
  while (partAt(text, at)?.type === "group") at = [...at, 0];
  return [...at, 1];
}

/**
 * One more test. Until it is filled in it says "yes" among tests that all have to be true, and "no"
 * among those of which any is enough: so the condition means the same as before, and the workflow does
 * nothing it did not do.
 */
export function moreTest(condition: string, group: Group | null): Added | null {
  const [path, join] = group ? [group.path, group.join] : [[], "and" as Join];
  const text = addTest(condition, path, join, join === "and" ? "true" : "false");
  return text === null ? null : { text, path: behind(text, path) };
}

/** One more group. It has two tests to begin with, for brackets around one say nothing, and the other word between them. */
export function moreGroup(condition: string, group: Group | null): Added | null {
  const [path, join] = group ? [group.path, group.join] : [[], "and" as Join];
  const text = addGroup(condition, path, join, join === "and" ? "true or true" : "false and false");
  return text === null ? null : { text, path: [...behind(text, path), 0, 0] };
}

export const without = (condition: string, one: Test | Group): string | null => removeTest(condition, one.outer);
export const joinAs = (condition: string, group: Group, join: Join): string | null => setJoin(condition, group.path, join);

/** Puts the test with this number where another one is, also into its group. */
export function moveTo(condition: string, from: number, to: number): string | null {
  const tree = treeOf(condition);
  const tests = tree ? testsOf(tree) : [];
  return tests[from] && tests[to] && from !== to ? moveTest(condition, tests[from].outer, tests[to].outer, from < to ? "after" : "before") : null;
}
