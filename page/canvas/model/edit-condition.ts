/**
 * Changes a condition: `$a > 1 && ($b > 1 || $c > 1)`.
 *
 * Every function takes the text of a condition and gives the new text, or `null` when there is no such
 * place in it. A place is told by its path, as `ValueAt.path` does: the numbers of the children from the
 * outside in. A calculation or a comparison has the children 0 and 1, `not`, `-` and a bracket have 0, a
 * list, an object and a call have one for each value.
 *
 * What is not changed keeps its letters, also brackets, line breaks and comments. Brackets are added
 * where the new meaning needs them, and between "and" and "or": the language knows which of them goes
 * first, but hardly anybody who reads it does. The new text is read once more: it has to mean what was asked for.
 */
import { readValue } from "./expr.ts";
import type { BinaryOp, Expr } from "./types.ts";

export type Join = "and" | "or";

/** A value with its text in pieces: letters at the even places, the values in it at the odd ones. */
interface Node {
  type: Expr["type"];
  op: BinaryOp | "";
  /** Where the sign stands in the letters between the two sides. */
  sign: [from: number, to: number];
  brackets: boolean;
  pieces: (string | Node)[];
  /** Stays the same when something in the value changes. */
  self: object;
  /** An "and" that somebody wrote beside an "or" without brackets, or the other way round: the value it stood in. */
  bare?: object;
}

/** The values in a value, in the order of the path. */
export function childrenOf(expr: Expr): Expr[] {
  switch (expr.type) {
    case "binary": return [expr.left, expr.right];
    case "not": case "minus": return [expr.value];
    case "group": return [expr.inner];
    case "list": return expr.items;
    case "object": return expr.entries.map((entry) => entry.value);
    case "call": return expr.args;
    default: return [];
  }
}

function nodeOf(text: string, expr: Expr): Node {
  const pieces: (string | Node)[] = [];
  const self = {};
  let at = expr.span.from;
  for (const child of childrenOf(expr)) {
    const node = nodeOf(text, child);
    if (expr.type === "binary" && isJoin(node) && (expr.op === "and" || expr.op === "or") && node.op !== expr.op) node.bare = self;
    pieces.push(text.slice(at, child.span.from), node);
    at = child.span.to;
  }
  pieces.push(text.slice(at, expr.span.to));
  const sign: [number, number] = expr.type === "binary" ? [expr.opSpan.from - expr.left.span.to, expr.opSpan.to - expr.left.span.to] : [0, 0];
  return { type: expr.type, op: expr.type === "binary" ? expr.op : "", sign, brackets: expr.type === "call" && expr.brackets, pieces, self };
}

function parse(text: string): Node | null {
  const expr = readValue(text);
  return expr && nodeOf(text, expr);
}

const kids = (node: Node): Node[] => node.pieces.filter((piece): piece is Node => typeof piece !== "string");
const isJoin = (node: Node): boolean => node.op === "and" || node.op === "or";

/* ----------------------------------------------------------------- writing */

const LEVELS: Record<BinaryOp, number> = { or: 1, and: 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };

/** How tightly a value holds together: the loosest needs brackets nearly everywhere. */
const levelOf = (node: Node): number => (node.op !== "" ? LEVELS[node.op] : node.type === "not" || node.type === "minus" ? 7 : 8);

/** Whether the value at this place would fall apart, or take in what follows, without brackets. */
function needsBrackets(parent: Node, index: number, child: Node): boolean {
  if (parent.op !== "") {
    if (isJoin(parent) && isJoin(child) && parent.op !== child.op && child.bare !== parent.self) return true;
    // `a and (b and c)` is the same as `a and b and c`; `a - (b - c)` is not.
    return index === 0 || isJoin(parent) ? levelOf(child) < levelOf(parent) : levelOf(child) <= levelOf(parent);
  }
  if (parent.type === "not" || parent.type === "minus") return levelOf(child) < 7;
  if (parent.type !== "call" || parent.brackets) return false;
  return levelOf(child) < 8 || (child.type === "call" && !child.brackets && index < kids(parent).length - 1);
}

function write(node: Node): string {
  return node.pieces.map((piece, at) => (typeof piece === "string" ? piece : needsBrackets(node, (at - 1) / 2, piece) ? `(${write(piece)})` : write(piece))).join("");
}

/** What a value means, without brackets and without the way it is written. */
function meaning(node: Node): string {
  if (node.type === "group") return meaning(kids(node)[0]);
  if (isJoin(node)) {
    const members = (one: Node): string[] => (one.type === "group" ? members(kids(one)[0]) : one.op === node.op ? kids(one).flatMap(members) : [meaning(one)]);
    return `${node.op}<${members(node).join("\u0001")}>`;
  }
  const inner = kids(node).map(meaning);
  if (inner.length === 0) return node.pieces.join("");
  const letters = node.op || [node.type, ...node.pieces.filter((piece) => typeof piece === "string")].join("\u0003");
  return `${letters}<${inner.join("\u0002")}>`;
}

/** The new text, when it reads as what was meant. */
function told(node: Node | null | false): string | null {
  if (!node) return null;
  const text = write(node);
  const again = parse(text);
  return again && meaning(again) === meaning(node) ? text : null;
}

/* ------------------------------------------------------------------ places */

function nodeAt(node: Node | undefined, path: readonly number[]): Node | null {
  for (const index of path) node = node && kids(node)[index];
  return node ?? null;
}

/** The same value with another one at this place. */
function put(node: Node, path: readonly number[], next: Node): Node {
  if (path.length === 0) return next;
  const [index, ...rest] = path;
  return { ...node, pieces: node.pieces.map((piece, at) => (typeof piece !== "string" && at === index * 2 + 1 ? put(piece, rest, next) : piece)) };
}

/** A test, or a group of tests: something that is true or false for the condition as a whole. */
function isTest(node: Node, path: readonly number[]): boolean {
  let at: Node | undefined = node;
  for (const index of path) {
    if (!isJoin(at) && at.type !== "group" && at.type !== "not") return false;
    at = kids(at)[index];
    if (!at) return false;
  }
  return true;
}

/** "and" as this condition writes it: `and`, `AND` or `&&`. */
function wordFor(node: Node, join: Join): string {
  const signs: string[] = [];
  const look = (one: Node) => {
    if (isJoin(one)) signs.push((one.pieces[2] as string).slice(...one.sign));
    kids(one).forEach(look);
  };
  look(node);
  const [sign] = signs;
  if (sign === "&&" || sign === "||") return join === "and" ? "&&" : "||";
  return sign !== undefined && sign === sign.toUpperCase() ? join.toUpperCase() : join;
}

const joined = (left: Node, join: Join, right: Node, word: string): Node => ({ type: "binary", op: join, sign: [1, 1 + word.length], brackets: false, pieces: ["", left, ` ${word} `, right, ""], self: {} });

/* --------------------------------------------------------------- the edits */

/** Another value at this place, also for one side of a comparison. */
export function replaceTest(condition: string, path: readonly number[], text: string): string | null {
  const [root, next] = [parse(condition), parse(text)];
  return root && next && nodeAt(root, path) ? told(put(root, path, next)) : null;
}

/** One more test beside the test or the group at `path`; with `[]` beside all of them. The others go on meaning what they meant. */
export function addTest(condition: string, path: readonly number[], join: Join, text: string): string | null {
  const [root, next] = [parse(condition), parse(text)];
  return root && next && beside(root, path, join, next, false);
}

/** One more group in brackets, with one test in it to begin with. */
export function addGroup(condition: string, path: readonly number[], join: Join, text: string): string | null {
  const [root, next] = [parse(condition), parse(text)];
  if (!root || !next) return null;
  return beside(root, path, join, next.type === "group" ? next : { type: "group", op: "", sign: [0, 0], brackets: false, pieces: ["(", next, ")"], self: {} }, false);
}

function beside(root: Node, path: readonly number[], join: Join, next: Node, before: boolean): string | null {
  const node = nodeAt(root, path);
  if (!node || !isTest(root, path)) return null;
  const word = wordFor(root, join);
  return told(put(root, path, before ? joined(next, join, node, word) : joined(node, join, next, word)));
}

/** Without the test or the group at `path`. `null` also when nothing would be left. */
export function removeTest(condition: string, path: readonly number[]): string | null {
  const root = parse(condition);
  return root && isTest(root, path) ? told(without(root, path)) : null;
}

/** `null`: nothing is left of this value. What stood beside the removed one takes the place of both. */
function without(node: Node, path: readonly number[]): Node | null {
  if (path.length === 0) return null;
  const [index, ...rest] = path;
  const left = without(kids(node)[index], rest);
  if (left) return put(node, [index], left);
  return isJoin(node) ? kids(node)[1 - index] : null;
}

/** "All of these are true" or "any of these is true", for the group at `path`; `[]` is the whole condition. */
export function setJoin(condition: string, path: readonly number[], join: Join): string | null {
  const root = parse(condition);
  if (!root || !isTest(root, path)) return null;
  const place = [...path];
  let node = nodeAt(root, place);
  while (node?.type === "group") {
    place.push(0);
    node = kids(node)[0];
  }
  if (!node || !isJoin(node)) return null;
  const { op } = node;
  const word = wordFor(root, join);
  const turn = (one: Node): Node => {
    if (one.op !== op) return one;
    const [left, right] = kids(one);
    const between = one.pieces[2] as string;
    const [from, to] = one.sign;
    return { ...one, op: join, sign: [from, from + word.length], pieces: [one.pieces[0], turn(left), between.slice(0, from) + word + between.slice(to), turn(right), one.pieces[4]] };
  };
  return op === join ? condition : told(put(root, place, turn(node)));
}

/** Takes the test at `from` away and puts it before or behind the one at `to`, into the group of that one. */
export function moveTest(condition: string, from: readonly number[], to: readonly number[], side: "before" | "after"): string | null {
  const root = parse(condition);
  if (!root || !isTest(root, from) || !isTest(root, to) || from.length === 0 || startsWith(to, from)) return null;
  const node = nodeAt(root, from)!;
  const target = nodeAt(root, to)!;
  const join = (joinAround(root, to) || joinAround(root, from) || "and") as Join;
  const word = wordFor(root, join);
  const next = put(root, to, side === "before" ? joined(node, join, target, word) : joined(target, join, node, word));
  // When it comes out of `to` itself, it now stands one step deeper.
  const place = startsWith(from, to) ? [...to, side === "before" ? 1 : 0, ...from.slice(to.length)] : from;
  return told(without(next, place));
}

const startsWith = (path: readonly number[], start: readonly number[]): boolean => start.every((index, at) => path[at] === index);

/** What holds a test together with the one beside it; "" when it stands alone. */
function joinAround(root: Node, path: readonly number[]): string {
  const parent = path.length > 0 ? nodeAt(root, path.slice(0, -1)) : null;
  return parent && isJoin(parent) ? parent.op : "";
}
