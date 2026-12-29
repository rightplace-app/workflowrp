/**
 * Reads values: `5`, `$order.total`, `[1, 2]`, `($a > 1 and $b) or not $c`, `math.add($a, 1)`.
 *
 * Order of the signs, from the loosest to the tightest (robinpath-rs/spec/02-parser.md, section 9):
 * or · and · == != · < <= > >= · + - · * / % · not and minus. What cannot be read gives `null`; the
 * caller then keeps the text as it is.
 */
import { KEYWORDS, plainTokens } from "./tokens.ts";
import type { Token } from "./tokens.ts";
import type { BinaryOp, Expr, NameRef, Span } from "./types.ts";

/** A reading place in a list of pieces. */
export interface Cursor {
  text: string;
  tokens: Token[];
  at: number;
  /** The first piece that does not belong to this statement or value. */
  end: number;
  /** How many brackets are open here. In a bracket line breaks and comments do not count. */
  inside: number;
  /** How deep values stand in each other. */
  deep: number;
}

/**
 * Nobody writes deeper or longer than this. Such a line stays text, so that this reader and everybody
 * who walks through its values has enough memory for them.
 */
const DEEPEST = 120;
const LONGEST = 300;

export const cursor = (text: string, tokens: Token[], at: number, end: number): Cursor => ({ text, tokens, at, end, inside: 0, deep: 0 });

/** One complete value, or `null` when the text is not exactly one. */
export function readValue(text: string, from = 0, to = text.length): Expr | null {
  const tokens = plainTokens(text, from, to);
  return tokens && valueIn(text, tokens, 0, tokens.length);
}

/** One value that takes up all of these pieces. */
export function valueIn(text: string, tokens: Token[], at: number, end: number): Expr | null {
  const c = cursor(text, tokens, at, end);
  const value = readExpr(c);
  return value && c.at === end ? value : null;
}

/** One value from here on. The cursor then stands behind it. */
export function readExpr(c: Cursor): Expr | null {
  return binary(c, 1);
}

/** The next piece. In a bracket it steps over line breaks and comments. */
export function peek(c: Cursor): Token | undefined {
  if (c.inside > 0) while (c.at < c.end && (c.tokens[c.at].kind === "line" || c.tokens[c.at].kind === "comment")) c.at++;
  return c.at < c.end ? c.tokens[c.at] : undefined;
}

export function takeSign(c: Cursor, sign: string): boolean {
  const token = peek(c);
  if (token === undefined || token.kind !== "sign" || token.word !== sign) return false;
  c.at++;
  return true;
}

const LEVELS: Record<string, number> = { or: 1, "||": 1, and: 2, "&&": 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };

function levelOf(token: Token | undefined): number {
  if (token === undefined || (token.kind !== "sign" && (token.kind !== "word" || (token.word !== "and" && token.word !== "or")))) return 0;
  return LEVELS[token.word] ?? 0;
}

function binary(c: Cursor, loosest: number): Expr | null {
  let left = unary(c);
  for (let signs = 0; left && signs < LONGEST; signs++) {
    const sign = peek(c);
    const level = levelOf(sign);
    if (level < loosest || level === 0) return left;
    c.at++;
    const right = binary(c, level + 1);
    if (!right) return null;
    const op = (sign!.word === "&&" ? "and" : sign!.word === "||" ? "or" : sign!.word) as BinaryOp;
    left = { type: "binary", span: { from: left.span.from, to: right.span.to }, op, opSpan: spanOf(sign!), left, right };
  }
  return null;
}

const spanOf = (token: Token): Span => ({ from: token.from, to: token.to });

function unary(c: Cursor): Expr | null {
  const token = peek(c);
  if (token === undefined || c.deep >= DEEPEST) return null;
  const type = token.kind === "word" && token.word === "not" ? "not" : token.kind === "sign" && token.word === "-" ? "minus" : null;
  c.deep++;
  let value: Expr | null;
  if (type) {
    c.at++;
    const inner = unary(c);
    value = inner && { type, span: { from: token.from, to: inner.span.to }, value: inner };
  } else value = primary(c);
  c.deep--;
  return value;
}

/** A value without signs around it. */
function primary(c: Cursor): Expr | null {
  const token = peek(c);
  if (token === undefined) return null;
  const value = plain(c, token);
  return value && withPath(c, value);
}

function plain(c: Cursor, token: Token): Expr | null {
  const span = spanOf(token);
  switch (token.kind) {
    case "number":
      c.at++;
      return token.word === "" ? { type: "number", span, value: Number(c.text.slice(token.from, token.to)) } : { type: "code", span };
    case "text":
      if (!token.closed) return null;
      c.at++;
      return { type: "text", span, value: unquoted(c.text, token), quote: c.text[token.from] as '"' | "'" | "`" };
    case "name":
      return readName(c);
    case "word":
      return word(c, token);
    case "sign":
      return bracket(c, token);
    default:
      return null;
  }
}

function bracket(c: Cursor, token: Token): Expr | null {
  if (token.mate < 0 || token.mate >= c.end) return null;
  const span = { from: token.from, to: c.tokens[token.mate].to };
  if (token.word === "$(") {
    c.at = token.mate + 1;
    return { type: "run", span };
  }
  c.at++;
  c.inside++;
  const value: Expr | null = token.word === "(" ? group(c, span) : token.word === "[" ? list(c, span) : token.word === "{" ? object(c, span) : null;
  // Everything between the brackets has to be read, else nothing is.
  const whole = value !== null && peek(c) === c.tokens[token.mate];
  c.inside--;
  if (!whole) return null;
  c.at = token.mate + 1;
  return value;
}

function group(c: Cursor, span: Span): Expr | null {
  const inner = readExpr(c);
  return inner && { type: "group", span, inner };
}

const closes = (c: Cursor, sign: string): boolean => {
  const token = peek(c);
  return token === undefined || (token.kind === "sign" && token.word === sign);
};

function list(c: Cursor, span: Span): Expr | null {
  const items: Expr[] = [];
  while (!closes(c, "]")) {
    const item = readExpr(c);
    if (!item) return null;
    items.push(item);
    if (!takeSign(c, ",")) break;
  }
  return { type: "list", span, items };
}

function object(c: Cursor, span: Span): Expr | null {
  const entries: { key: string; keySpan: Span; value: Expr }[] = [];
  while (!closes(c, "}")) {
    const token = peek(c)!;
    let keySpan = spanOf(token);
    let key = c.text.slice(token.from, token.to);
    if (token.kind === "text" && token.closed) key = unquoted(c.text, token);
    else if (token.kind === "sign" && token.word === "[" && token.mate > 0) {
      // `{[$name]: 1}`: the key is worked out when it runs. It is kept as it is written.
      if (!holdsValue(c, token)) return null;
      keySpan = { from: token.from, to: c.tokens[token.mate].to };
      key = c.text.slice(keySpan.from, keySpan.to);
      c.at = token.mate;
    } else if (token.kind !== "word" && token.kind !== "number") return null;
    c.at++;
    if (!takeSign(c, ":")) return null;
    const value = readExpr(c);
    if (!value) return null;
    entries.push({ key, keySpan, value });
    if (!takeSign(c, ",")) break;
  }
  return { type: "object", span, entries };
}

/** `$order.items[0].name`, `$a[$i + 1]`: the name and what stands behind it without a gap. */
export function readName(c: Cursor): Extract<Expr, { type: "name" }> | null {
  const token = c.tokens[c.at];
  const dot = c.text.slice(token.from, token.to).indexOf(".");
  const nameEnd = dot < 0 ? token.to : token.from + dot;
  c.at++;
  const end = pathEnd(c, token.to);
  if (end < 0) return null;
  return { type: "name", span: { from: token.from, to: end }, name: c.text.slice(token.from, nameEnd), path: c.text.slice(nameEnd, end) };
}

/** Steps over `[…]` and `.word` as long as they touch; gives the end, or -1 when a bracket holds no value. */
function pathEnd(c: Cursor, end: number): number {
  for (;;) {
    const token = c.at < c.end ? c.tokens[c.at] : undefined;
    if (token === undefined || token.kind !== "sign" || token.from !== end) return end;
    if (token.word === "[") {
      if (token.mate < 0 || token.mate >= c.end || !isIndex(c, token)) return -1;
      end = c.tokens[token.mate].to;
      c.at = token.mate + 1;
    } else if (token.word === ".") {
      const next = c.at + 1 < c.end ? c.tokens[c.at + 1] : undefined;
      if (next === undefined || (next.kind !== "word" && next.kind !== "number") || next.from !== token.to) return end;
      end = next.to;
      c.at += 2;
    } else return end;
  }
}

/** Whether exactly one value stands in the bracket the cursor is at. */
function holdsValue(c: Cursor, open: Token): boolean {
  if (c.deep >= DEEPEST) return false;
  const inner: Cursor = { ...c, at: c.at + 1, end: open.mate, inside: 1, deep: c.deep + 1 };
  return readExpr(inner) !== null && peek(inner) === undefined;
}

function isIndex(c: Cursor, open: Token): boolean {
  if (holdsValue(c, open)) return true;
  // The language takes any text without blanks and signs as the name of a field: `$a[to]`.
  const raw = c.text.slice(open.to, c.tokens[open.mate].from);
  return raw !== "" && !/[-+*/% \n]/.test(raw);
}

/**
 * `f(1).name`, `[1, 2][0]`, `$order .total`: a part of a value that no name of ours says. It is kept as
 * it is written. After a gap only a point goes on with the value; `$a [0]` are two values.
 */
function withPath(c: Cursor, value: Expr): Expr | null {
  let end = value.span.to;
  for (;;) {
    const from = end;
    end = pathEnd(c, end);
    if (end < 0) return null;
    const [point, field] = [c.tokens[c.at], c.tokens[c.at + 1]];
    if (c.at + 1 < c.end && point.kind === "sign" && point.word === "." && field.kind === "word" && field.from === point.to) {
      end = field.to;
      c.at += 2;
    } else if (end === from) break;
  }
  if (end === value.span.to) return value;
  // A call without brackets has no end of its own that a point could stand behind: `a.b.c` is nothing.
  return value.type === "call" && !value.brackets ? null : { type: "code", span: { from: value.span.from, to: end } };
}

/** `math.add`, `makeInvoice`, `@author/module.step`; the cursor then stands behind it. */
export function readCallName(c: Cursor): { name: string; span: Span } | null {
  const token = c.tokens[c.at];
  if (token === undefined || c.at >= c.end || token.kind !== "word") return null;
  const dot = c.tokens[c.at + 1];
  const field = c.tokens[c.at + 2];
  const dotted = c.at + 2 < c.end && dot.kind === "sign" && dot.word === "." && dot.from === token.to && field.kind === "word" && field.from === dot.to;
  if (!dotted && KEYWORDS.has(token.word)) return null;
  const to = dotted ? field.to : token.to;
  c.at += dotted ? 3 : 1;
  return { name: c.text.slice(token.from, to), span: { from: token.from, to } };
}

function word(c: Cursor, token: Token): Expr | null {
  const after = c.tokens[c.at + 1];
  const dotted = c.at + 1 < c.end && after.kind === "sign" && after.word === "." && after.from === token.to;
  if (!dotted && (token.word === "true" || token.word === "false" || token.word === "null")) {
    c.at++;
    return token.word === "null" ? { type: "empty", span: spanOf(token) } : { type: "flag", span: spanOf(token), value: token.word === "true" };
  }
  const called = readCallName(c);
  if (!called) return null;
  const { name, span } = called;
  const args: Expr[] = [];
  const open = c.at < c.end ? c.tokens[c.at] : undefined;
  if (open !== undefined && open.kind === "sign" && open.word === "(" && open.from === span.to) {
    if (open.mate < 0 || open.mate >= c.end) return null;
    c.at++;
    c.inside++;
    while (!closes(c, ")")) {
      const arg = readExpr(c);
      if (!arg) break;
      args.push(arg);
      takeSign(c, ","); // the language can do without it
    }
    const whole = peek(c) === c.tokens[open.mate];
    c.inside--;
    if (!whole) return null;
    c.at = open.mate + 1;
    return { type: "call", span: { from: span.from, to: c.tokens[open.mate].to }, name, args, brackets: true };
  }
  // Without brackets it takes every value that follows on the line, up to a sign or a word of the
  // language: `math.add 1 2 > 5` compares the sum. A call among them takes the rest for itself.
  let end = span.to;
  if (c.deep >= DEEPEST) return null;
  c.deep++;
  while (c.at < c.end && beginsArgument(c.tokens[c.at])) {
    const arg = primary(c);
    if (!arg) return null;
    args.push(arg);
    end = arg.span.to;
  }
  c.deep--;
  return { type: "call", span: { from: span.from, to: end }, name, args, brackets: false };
}

function beginsArgument(token: Token): boolean {
  if (token.kind === "number" || token.kind === "text" || token.kind === "name") return true;
  if (token.kind === "word") return !KEYWORDS.has(token.word);
  return token.kind === "sign" && (token.word === "(" || token.word === "[" || token.word === "{" || token.word === "$(");
}

/** `["First name"]`, `[ 0 ]`, `["a b"].total`: the first key has a blank or a sign in it, and every key is written down. */
const WRITTEN_KEYS = /^(?=\[[^\]]*[-+*/% ])(?:\[ *(?:"[^"]*"|'[^']*'|-?\d+(?:\.\d+)?) *\]|\.[A-Za-z_]\w*)+$/;

/**
 * A name that gets a value: `$tax`, `$order.total`, `$list[0]`. A key with a blank or a sign in it is
 * not a place to write to everywhere: only `set` and `default` ("any") can work one out,
 * `$list[$i + 1]`, and `into` ("key") takes one that is written down, `$row["First name"]`.
 */
export function readTarget(c: Cursor, keys: "plain" | "key" | "any" = "plain"): NameRef | null {
  if (c.at >= c.end || c.tokens[c.at].kind !== "name") return null;
  const name = readName(c);
  if (!name) return null;
  const known = keys === "any" || !/[-+*/% ]/.test(name.path) || (keys === "key" && WRITTEN_KEYS.test(name.path));
  return known ? { span: name.span, name: name.name, path: name.path } : null;
}

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r" };

/** The text without its quotes. In a `…` text `\$` and `\(` stay, because there `$` means a name. */
export function unquoted(text: string, token: Token): string {
  const raw = text.slice(token.from + 1, token.closed ? token.to - 1 : token.to);
  if (!raw.includes("\\")) return raw;
  const template = text[token.from] === "`";
  return raw.replace(/\\([\s\S]?)/g, (both, letter: string) => (template && (letter === "$" || letter === "(" || letter === ")") ? both : (ESCAPES[letter] ?? letter)));
}
