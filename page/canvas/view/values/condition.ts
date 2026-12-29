/**
 * A condition as rows: one for each test, and a set-in group for what stands in brackets.
 *
 * The rows are only a way to look at the text of the condition. Every change goes through the helpers
 * of `model/edit-condition.ts`, which keep the brackets that are there and add those that are needed.
 */
import { addGroup, addTest, moveTest, removeTest, replaceTest, setJoin } from "../../model/edit.ts";
import type { Join } from "../../model/edit.ts";
import { EMPTY_TEST } from "../../model/gap.ts";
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
  op: Op;
  left: Side;
  right: Side | null;
}

export interface Group {
  kind: "group";
  /** The place of what is joined, inside of the brackets, and the same with the brackets, and with the "not" before them. */
  path: Path;
  outer: Path;
  join: Join;
  /** `not ( … )`: it is turned round. Only then a group can have a single member. */
  not: boolean;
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
const isCheck = (expr: Expr): expr is Extract<Expr, { type: "call" }> => expr.type === "call" && expr.args.length === 2 && CHECKS[expr.name] !== undefined;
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
  if (isJoined(expr)) return groupOf(expr, path, outer, false);
  if (expr.type === "not") {
    const [inner, within] = bare(expr.value, [...path, 0]);
    if (isJoined(inner)) return groupOf(inner, within, outer, true);
    // `not ($a > 1)` is not the same as `$a <= 1`: nothing is neither. So the test stays as it is written, and the "not" stands before it.
    if (isTest(inner) || (isCheck(inner) && CHECKS[inner.name][1] === null)) return { kind: "group", path: within, outer, join: "and", not: true, members: [nodeOf(inner, within)] };
  }
  return testOf(expr, path, outer);
}

function groupOf(expr: Joined, path: Path, outer: Path, not: boolean): Group {
  const members: (Test | Group)[] = [];
  // `a and b and c` is one group of three. With brackets of its own a part of it stays a group.
  const collect = (one: Expr, at: Path) => {
    if (isJoined(one) && one.op === expr.op) {
      collect(one.left, [...at, 0]);
      collect(one.right, [...at, 1]);
    } else members.push(nodeOf(one, at));
  };
  collect(expr, path);
  return { kind: "group", path, outer, join: expr.op, not, members };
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
  if (isCheck(inner)) {
    const op = CHECKS[inner.name][expr.type === "not" ? 1 : 0];
    if (op) return of(op, { path: [...within, 0], expr: inner.args[0] }, { path: [...within, 1], expr: inner.args[1] });
  }
  return expr.type === "not" ? of("no", { path: within, expr: inner }) : of("yes", { path, expr });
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
 * nothing it did not do. In a block that is not in the script yet it is empty: that one waits for it.
 */
export function moreTest(condition: string, group: Group | null, isNew = false): Added | null {
  const [path, join] = group ? [group.path, group.join] : [[], "and" as Join];
  const text = addTest(condition, path, join, isNew ? EMPTY_TEST : join === "and" ? "true" : "false");
  return text === null ? null : { text, path: [...behind(text, path), ...(isNew ? [0] : [])] };
}

/** One more group. It has two tests to begin with, for brackets around one say nothing, and the other word between them. */
export function moreGroup(condition: string, group: Group | null, isNew = false): Added | null {
  const [path, join] = group ? [group.path, group.join] : [[], "and" as Join];
  const [one, other] = [isNew ? EMPTY_TEST : join === "and" ? "true" : "false", join === "and" ? "or" : "and"];
  const text = addGroup(condition, path, join, `${one} ${other} ${one}`);
  return text === null ? null : { text, path: [...behind(text, path), 0, 0, ...(isNew ? [0] : [])] };
}

export const without = (condition: string, one: Test | Group): string | null => removeTest(condition, one.outer);
export const joinAs = (condition: string, group: Group, join: Join): string | null => setJoin(condition, group.path, join);

/** The groups around a test, the one around everything first. */
const around = (node: Test | Group, test: Test): Group[] => (node.kind === "test" ? [] : testsOf(node).includes(test) ? [node, ...node.members.flatMap((one) => around(one, test))] : []);

/** What moves when a test is moved: with the only test of `not ( … )` its "not" goes along, or it would say the opposite. */
function unitOf(tree: Test | Group, test: Test): { one: Test | Group; own: Group | undefined } {
  const groups = around(tree, test);
  let one: Test | Group = test;
  while (groups.length > 0 && groups[groups.length - 1].members.length === 1) one = groups.pop()!;
  return { one, own: groups.at(-1) };
}

/** Beside a member of a group, and so into that group. A group that is a member is passed as a whole. */
const beside = (condition: string, one: Test | Group, member: Test | Group, side: "before" | "after"): string | null => moveTest(condition, one.outer, member.outer, side);

export interface Moved { text: string; /** The number the test has now. */ index: number }

/**
 * One press of an arrow key: past the next thing in its own group, a test or a whole group. At the edge of
 * its group a test stops. In another one "and" would become "or", and nobody asked for that; so what one key did the other takes back.
 */
export function stepTo(condition: string, from: number, by: 1 | -1): Moved | null {
  const tree = treeOf(condition);
  const test = tree && testsOf(tree)[from];
  const { one, own } = test ? unitOf(tree, test) : {};
  if (!one || !own) return null;
  const next = own.members[own.members.indexOf(one) + by];
  const text = next ? beside(condition, one, next, by < 0 ? "before" : "after") : null;
  return text === null ? null : { text, index: from + by * testsOf(next).length };
}

/**
 * Puts the test with this number where another one is. Into another group it only goes between two of its
 * tests. At the edge of one it stays beside it, or in the group it is in already.
 */
export function moveTo(condition: string, from: number, to: number): string | null {
  const tree = treeOf(condition);
  const tests = tree ? testsOf(tree) : [];
  const test = tests[from];
  if (!tree || !test || !tests[to] || from === to) return null;
  const others = tests.filter((one) => one !== test);
  const [above, below] = [others[to - 1] as Test | undefined, others[to] as Test | undefined];
  const [over, under] = [above, below].map((one) => (one ? around(tree, one) : null));
  const { one: moved, own } = unitOf(tree, test);
  if (!own) return null;
  const inBoth = over && under ? over.filter((one) => under.includes(one)).at(-1)! : (tree as Group);
  const isAtOwn = over?.includes(own) || under?.includes(own);
  const group = isAtOwn && testsOf(inBoth).length > testsOf(own).length ? own : inBoth;
  const memberOf = (one: Test | undefined) => (one ? group.members.find((member) => member !== moved && testsOf(member).includes(one)) : undefined);
  const [first, second] = [memberOf(above), memberOf(below)];
  if (first) return beside(condition, moved, first, "after");
  return second ? beside(condition, moved, second, "before") : null;
}
