/**
 * Reads a script into parts, lists and steps, each with the exact place it has in the text.
 *
 * Three passes, each over the whole script once:
 * 1. `rowsOf`: the pieces of `tokens.ts` become rows. A row is a line, or several when a bracket, a
 *    text or a backslash carries the statement on.
 * 2. `match`: which `endif` closes which `if`. Only here is decided what is open and what is missing.
 * 3. `readList` and below: rows become steps, notes, headings.
 *
 * It never fails. What it does not understand becomes a step of the kind "code" that holds the whole
 * text, so nothing is lost and nothing is shown that was only guessed.
 */
import { cursor, peek, readCallName, readExpr, readTarget, takeSign, unquoted, valueIn } from "./expr.ts";
import type { Cursor } from "./expr.ts";
import { ASK, readAsk } from "./asks.ts";
import type { Ask } from "./asks.ts";
import { KEYWORDS, tokensOf } from "./tokens.ts";
import type { Token } from "./tokens.ts";
import type { Definition, Expr, Item, List, Mark, NameRef, Note, Part, Problem, Script, Section, Slot, Span, Step, StepKind, Way } from "./types.ts";

export { readValue } from "./expr.ts";

/* -------------------------------------------------------------------- rows */

interface Row {
  kind: "empty" | "comment" | "mark" | "step";
  /** From the start of its first line to behind its last line break. */
  from: number;
  to: number;
  /** The white space it begins with. */
  indent: string;
  /** Its pieces: from `first` up to, but not with, `last`. The comment at the end is not one of them. */
  first: number;
  last: number;
  tail: Token | null;
  /** The nearest rows that are not empty: at or above this one, and below it. -1 when there is none. */
  above: number;
  below: number;
}

/** `iftrue log 1`, `iffalse log 1`: an "if" about the last value. The step may stand on the next line. */
const SHORT = new Set(["iftrue", "iffalse"]);

/** Behind the last piece of the row that begins here. */
function rowEnd(tokens: Token[], at: number): number {
  for (;;) {
    let end = at;
    while (end < tokens.length && tokens[end].kind !== "line") end = Math.max(tokens[end].mate, end) + 1;
    if (end !== at + 1 || !SHORT.has(tokens[at].word)) return end;
    const next = skipLines(tokens, end, tokens.length);
    const lead = leadOf(tokens, next, tokens.length);
    if (next === tokens.length || !["word", "name"].includes(tokens[next].kind) || OPENERS.has(lead) || lead === "else" || lead === "elseif") return end;
    at = next;
  }
}

function skipLines(tokens: Token[], at: number, last: number): number {
  while (at < last && tokens[at].kind === "line") at++;
  return at;
}

function rowsOf(text: string, tokens: Token[]): Row[] {
  const rows: Row[] = [];
  let at = 0;
  let from = 0;
  while (from < text.length) {
    const first = at;
    at = rowEnd(tokens, first);
    const to = at < tokens.length ? tokens[at].to : text.length;
    let blank = from;
    while (blank < to && (text[blank] === " " || text[blank] === "\t")) blank++;
    const head = first < at ? tokens[first] : undefined;
    const kind = head === undefined ? "empty" : head.kind === "comment" ? "comment" : head.kind === "mark" ? "mark" : "step";
    const tail = kind !== "comment" && at > first && tokens[at - 1].kind === "comment" ? tokens[at - 1] : null;
    const above = kind === "empty" ? (rows.length > 0 ? rows[rows.length - 1].above : -1) : rows.length;
    rows.push({ kind, from, to, indent: text.slice(from, blank), first, last: tail ? at - 1 : at, tail, above, below: -1 });
    from = to;
    at++;
  }
  for (let row = rows.length - 2; row >= 0; row--) rows[row].below = rows[row + 1].kind === "empty" ? rows[row + 1].below : row + 1;
  return rows;
}

/* ------------------------------------------------------------------ blocks */

/**
 * Words that open a block, with the word that closes it. `endrepeat` is no word of the language: the
 * loop is `repeat 3 with … endwith`. Many write it, though, so it is read, and a problem says what to write.
 */
const CLOSERS = new Map(
  ["if", "for", "while", "repeat", "do", "together", "def", "on", "with", "catch", "approve", "think", "remember", "unremember"].map((word) => [word, `end${word}`]),
);
const OPENERS = new Map([...CLOSERS].map(([word, end]) => [end, word]));
/** These may stand alone on one line, without an end word. `repeat` is then an ordinary function. */
const LONE = new Set(["approve", "repeat", "think", "remember", "unremember"]);
/** Their inside is one piece already, so there is nothing to match. */
const PLAIN = new Set(["think", "remember", "unremember"]);

interface Head {
  row: number;
  /** The piece with `else`, `elseif`, `catch`. */
  at: number;
  /** The first piece of a step on the same line, `else log 1`; -1 without one. */
  step: number;
}

interface Block {
  word: string;
  row: number;
  /** The first piece of its statement. */
  at: number;
  ways: Head[];
  /** The row with the end word; without an end, the first row that does not belong to it. */
  end: number;
  closed: boolean;
  /** Something stands where no step of ours has a place, `enddo log 1`: the block is shown as text. */
  odd: boolean;
}

interface Reading {
  text: string;
  tokens: Token[];
  rows: Row[];
  /** By the first piece of the statement. */
  blocks: Map<number, Block>;
  parts: Part[];
  problems: Problem[];
  starts: number[];
  ids: number;
  /** How many blocks stand around this place. */
  deep: number;
  /** Lists without a line of their own, and the white space of the block around them. */
  bare: { list: List; around: string }[];
  units: Map<string, number>;
  /** With the list each stands in. */
  asks: { ask: Ask; list: string }[];
}

/** Deeper than this a block is shown as text. It keeps a broken script from filling the memory. */
const DEEPEST = 100;

/** The word a statement begins with; "" for `do.this`, which is a function of a module. */
function leadOf(tokens: Token[], at: number, last: number): string {
  if (at >= last || tokens[at].kind !== "word") return "";
  const next = at + 1 < last ? tokens[at + 1] : undefined;
  return next !== undefined && next.kind === "sign" && next.word === "." && next.from === tokens[at].to ? "" : tokens[at].word;
}

/** The next place of one of these words outside of brackets, or -1. `then="x"` and `.then` are no such words. */
function findWord(tokens: Token[], at: number, last: number, ...words: string[]): number {
  for (; at < last; at++) {
    const token = tokens[at];
    if (token.mate > at) at = token.mate;
    else if (token.kind === "word" && words.includes(token.word) && !isSign(tokens[at + 1], "=", at + 1 < last) && !(at > 0 && isSign(tokens[at - 1], ".") && tokens[at - 1].to === token.from)) return at;
  }
  return -1;
}

const isSign = (token: Token | undefined, sign: string, there = true): boolean => there && token !== undefined && token.kind === "sign" && token.word === sign;

/** Which block a statement opens for the rows below it, if any. */
function opens(tokens: Token[], at: number, last: number): { word: string; odd: boolean } | null {
  let lead = leadOf(tokens, at, last);
  let odd = false;
  // `if $a then …`, `iftrue …`: the rest of the line decides. A block in there is legal but has no place of its own.
  while (lead === "if" || SHORT.has(lead)) {
    const then = lead === "if" ? findWord(tokens, at, last, "then") : skipLines(tokens, at + 1, last) - 1;
    if (then < 0 || then === last - 1) break;
    at = then + 1;
    odd = true;
    lead = leadOf(tokens, at, last);
    if (lead !== "if" && !SHORT.has(lead)) {
      const other = findWord(tokens, at, last, "else");
      if (!CLOSERS.has(lead) && other >= 0 && other < last - 1) {
        at = other + 1;
        lead = leadOf(tokens, at, last);
      }
    }
  }
  const calls = lead === "repeat" && findWord(tokens, at, last, "with") >= 0; // `repeat 3 with $i … endwith` ends like every "with"
  const word = lead === "define" ? "def" : CLOSERS.has(lead) && !calls ? lead : findWord(tokens, at, last, "with") >= 0 ? "with" : "";
  if (word === "" || PLAIN.has(word) || findWord(tokens, at, last, CLOSERS.get(word)!) >= 0) return null;
  return { word, odd };
}

/** Finds the end of every block, and what has no end or no beginning. */
function match(r: Reading): void {
  const { tokens, rows } = r;
  const stack: Block[] = [];
  /** How many of each are open, and how many end words are still to come. */
  const count: Record<string, number> = {};
  const left: Record<string, number> = {};
  for (const row of rows) {
    const opener = row.kind === "step" ? OPENERS.get(leadOf(tokens, row.first, row.last)) : undefined;
    if (opener !== undefined) left[opener] = (left[opener] ?? 0) + 1;
  }
  const wrong: Block[] = [];

  const push = (row: number, at: number, word: string, odd: boolean) => {
    if (LONE.has(word) && !left[word] && !isDeeper(rows, row)) return; // on one line, without an end word
    const block = { word, row, at, ways: [], end: rows.length, closed: false, odd };
    stack.push(block);
    r.blocks.set(at, block);
    count[word] = (count[word] ?? 0) + 1;
  };
  /** Takes the last block off because something around it ends at `row`. */
  const cutOff = (row: number) => {
    const block = stack.pop()!;
    count[block.word]--;
    if (LONE.has(block.word) && !isDeeper(rows, block.row)) r.blocks.delete(block.at);
    else {
      // Comments right above that row may speak of what follows, so they are left to the block around it.
      while (row - 1 > block.row && (rows[row - 1].kind === "comment" || rows[row - 1].kind === "empty")) row--;
      block.end = row;
      wrong.push(block);
    }
  };
  const openStep = (block: Block, row: number, at: number) => {
    const inner = at < rows[row].last ? opens(tokens, at, rows[row].last) : null;
    if (inner?.odd) block.odd = true;
    if (inner) push(row, at, inner.word, inner.odd);
  };

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (row.kind !== "step") continue;
    const lead = leadOf(tokens, row.first, row.last);
    let opener = OPENERS.get(lead);
    if (opener !== undefined) {
      left[opener]--;
      if (opener === "repeat" && !count.repeat && isLoop(tokens, stack[stack.length - 1])) opener = "with";
      if (!count[opener]) {
        // `do … catch $e … endcatch enddo`: a "catch" can be seen there, so "none is open" would puzzle.
        const around = stack[stack.length - 1];
        const own = opener === "catch" && around?.word === "do" ? around.ways[0] : undefined;
        const why = own ? `the "catch" of line ${lineOf(r.starts, tokens[own.at].from)} belongs to the "do" and ends with its enddo` : `no "${opener}" is open there`;
        stray(r, index, `closes nothing: ${why}`);
        continue;
      }
      if (LONE.has(opener)) preferSameIndent(stack, rows, index, opener, cutOff);
      while (stack[stack.length - 1].word !== opener) cutOff(index);
      const block = stack.pop()!;
      count[opener]--;
      block.end = index;
      block.closed = true;
      if (row.last > row.first + 1) block.odd = true;
    } else if (lead === "else" || lead === "elseif") {
      if (!count.if) {
        stray(r, index, `belongs to nothing: no "if" is open there`);
        continue;
      }
      while (stack[stack.length - 1].word !== "if") cutOff(index);
      const block = stack[stack.length - 1];
      if (block.ways.length > 0 && tokens[block.ways[block.ways.length - 1].at].word === "else") {
        stray(r, index, `comes after the last way: this "if" has its "else" already`);
        block.odd = true;
        continue;
      }
      let step = lead === "else" ? row.first + (leadOf(tokens, row.first + 1, row.last) === "then" ? 2 : 1) : findWord(tokens, row.first, row.last, "then") + 1;
      if (step === 0 || step >= row.last) step = -1;
      block.ways.push({ row: index, at: row.first, step });
      if (step > 0) openStep(block, index, step);
    } else {
      if (lead === "catch" && count.do) {
        let top = stack.length - 1;
        while (top >= 0 && top > stack.length - 1000 && LONE.has(stack[top].word) && !isDeeper(rows, stack[top].row)) top--;
        const block = stack[top];
        // In a `do`, `catch` begins its second way. Everywhere else it is a block with an `endcatch`.
        if (block !== undefined && block.word === "do" && block.ways.length === 0 && findWord(tokens, block.at, rows[block.row].last, "catch") < 0) {
          while (stack.length - 1 > top) cutOff(index);
          block.ways.push({ row: index, at: row.first, step: -1 });
          continue;
        }
      }
      const found = opens(tokens, row.first, row.last);
      if (found) push(index, row.first, found.word, found.odd);
      else if (PLAIN.has(lead) && tokens[row.first].mate < 0 && isDeeper(rows, index) && findWord(tokens, row.first, row.last, CLOSERS.get(lead)!) < 0) {
        report(r, tokens[row.first].from, tokens[row.last - 1].to, (line) => `The "${lead}" of line ${line} is never closed: ${CLOSERS.get(lead)} is missing.`, CLOSERS.get(lead));
      }
    }
  }
  while (stack.length > 0) cutOff(rows.length);
  wrong.sort((a, b) => a.row - b.row);
  // From the inside out, and no block is named twice: when two are open, one missing end can not be the reason for both.
  const named = new Set<Block>();
  const guilty = wrong.map((block) => block);
  for (let index = Math.min(wrong.length, SEARCHED) - 1; index >= 0; index--) {
    guilty[index] = guiltyOf(r, wrong[index], named);
    named.add(guilty[index]);
  }
  wrong.forEach((block, index) => unclosed(r, block, guilty[index]));
}

/** For so many blocks without an end one looks which of them is meant. The others are named as they are. */
const SEARCHED = 5;

/** `repeat 3 with …`, the loop. */
const isLoop = (tokens: Token[], block: Block | undefined): boolean => block?.word === "with" && tokens[block.at].word === "repeat";

/** Whether the next row that is not empty begins further in: the body of a block, although its end is missing. */
function isDeeper(rows: Row[], index: number): boolean {
  const { below, indent } = rows[index];
  return below >= 0 && rows[below].indent.length > indent.length;
}

/** `approve` on one line may stand inside an `approve` block. The end word then belongs to the one it stands under. */
function preferSameIndent(stack: Block[], rows: Row[], row: number, word: string, cutOff: (row: number) => void): void {
  const fits = (block: Block) => rows[block.row].indent === rows[row].indent;
  for (let at = stack.length - 1; at >= 0 && at > stack.length - 20 && LONE.has(stack[at].word); at--) {
    if (stack[at].word !== word || !fits(stack[at])) continue;
    while (stack.length - 1 > at) cutOff(row);
    return;
  }
}

function stray(r: Reading, row: number, why: string): void {
  const token = r.tokens[r.rows[row].first];
  report(r, token.from, token.to, (line) => `The "${token.word}" of line ${line} ${why}.`);
}

function unclosed(r: Reading, block: Block, guilty: Block): void {
  const row = r.rows[guilty.row];
  const token = r.tokens[guilty.at];
  const end = CLOSERS.get(block.word)!;
  const name = guilty.word === "with" && !isLoop(r.tokens, guilty) ? "with" : token.word;
  const split = guilty === block ? block.ways.find((way) => way.step > 0 && r.tokens[way.at].word === "else" && r.tokens[way.step].word === "if") : undefined;
  const why = split
    ? `the "else if" of line ${lineOf(r.starts, r.tokens[split.at].from)} begins a second "if" that needs an endif of its own. In one word, "elseif", it does not`
    : block.word === "repeat"
      ? `it needs "with" at the end of its line, and endwith is missing`
      : `${end} is missing`;
  report(r, token.from, r.tokens[row.last - 1].to, (line) => `The "${name}" of line ${line} is never closed: ${why}.`, split || block.word === "repeat" ? undefined : end);
}

/**
 * An `endif` always closes the last `if`. So when the end of an inner block is missing, the outer one is
 * left over. Where the end words stand tells which one was meant.
 */
function guiltyOf(r: Reading, block: Block, named: ReadonlySet<Block>): Block {
  let guilty = block;
  for (const inner of r.blocks.values()) {
    if (inner.word !== block.word || !inner.closed || named.has(inner) || inner.row <= guilty.row || inner.end > block.end) continue;
    const own = r.rows[inner.row].indent;
    if (own !== r.rows[guilty.row].indent && r.rows[inner.end].indent === r.rows[guilty.row].indent) guilty = inner;
  }
  return guilty;
}

/* ---------------------------------------------------------------- problems */

/** Where every line of the text begins. */
function startsOf(text: string): number[] {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

function lineOf(starts: number[], position: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= position) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

/** `end`: the word that would close it, when nothing else is wrong. */
function report(r: Reading, from: number, to: number, say: (line: number) => string, end?: string): void {
  const line = lineOf(r.starts, from);
  r.problems.push({ line, span: { from, to }, text: say(line), locks: true, ...(end === undefined ? {} : { end }) });
}

/** Texts, brackets and `---` blocks without an end. One for each row is enough. */
function findOpenPieces(r: Reading): void {
  for (const row of r.rows) {
    for (let at = row.first; at < row.last; at++) {
      const token = r.tokens[at];
      if (token.kind === "fence" && !token.closed) report(r, token.from, token.from + 3, (line) => `The "---" of line ${line} is never closed: a line with "${token.word}" is missing.`);
      else if (token.kind === "text" && !token.closed) report(r, token.from, token.to, (line) => `The text that begins in line ${line} is never closed: its last ${r.text[token.from]} is missing.`);
      else if (token.kind === "sign" && token.mate < 0 && "([{$(".includes(token.word)) {
        const half = token.word === "[" ? "]" : token.word === "{" ? "}" : ")";
        report(r, token.from, token.to, (line) => `The bracket "${token.word}" of line ${line} is never closed: "${half}" is missing.`);
      } else continue;
      break;
    }
  }
  // Whatever is added below would become a part of this line.
  const end = r.text.trimEnd().length - 1;
  const last = r.tokens[r.tokens.length - 1];
  if (r.text[end] === "\\" && (last === undefined || last.to <= end || last.kind === "strange")) report(r, end, end + 1, (line) => `The "\\" at the end of line ${line} says that the line goes on, but no line follows.`);
}

/* -------------------------------------------------------------- statements */

/** What a statement says. Where its lines are, its note and its ways are added by the caller. */
interface Said {
  kind: StepKind;
  word: Span;
  name: string;
  form: string;
  slots: Slot[];
  result: NameRef | null;
  makes: NameRef[];
}

const spanOf = (token: Token): Span => ({ from: token.from, to: token.to });
const slot = (key: string, expr: Expr): Slot => ({ key, span: expr.span, expr });

function said(kind: StepKind, token: Token, more: Partial<Said> = {}): Said {
  return { kind, word: spanOf(token), name: token.word, form: "", slots: [], result: null, makes: [], ...more };
}

/**
 * A value that fills a whole place, such as the condition between `if` and `then`. What cannot be read
 * is kept as "code": the place and the steps around it are certain, so the block does not have to
 * vanish into a text because of one sign.
 */
function place(r: Reading, key: string, at: number, end: number): Slot {
  const { text, tokens } = r;
  if (at >= end) {
    const empty = { from: tokens[at - 1].to, to: tokens[at - 1].to };
    return { key, span: empty, expr: { type: "code", span: empty } };
  }
  const expr = valueIn(text, tokens, at, end);
  return slot(key, expr ?? { type: "code", span: { from: tokens[at].from, to: tokens[end - 1].to } });
}

/** One statement without steps inside it. `null` when not every piece of it is understood. */
function statement(r: Reading, at: number, end: number): Said | null {
  const c = cursor(r.text, r.tokens, at, end);
  const result = begin(r, c, leadOf(r.tokens, at, end));
  return result && c.at === end ? result : null;
}

function begin(r: Reading, c: Cursor, lead: string): Said | null {
  const token = c.tokens[c.at];
  switch (lead) {
    case "set": case "default": case "const": case "var":
      c.at++;
      return setting(c, token, lead);
    case "return": {
      c.at++;
      const value = c.at < c.end ? readExpr(c) : null;
      return said("return", token, { slots: value ? [slot("value", value)] : [] });
    }
    case "break": case "continue":
      c.at++;
      return said(lead, token);
    case "emit": case "trigger":
      return sending(c, token);
    case "ask": case "approve":
      return question(c, token);
    case "think": case "remember": case "unremember":
      return plainBlock(r, c, token);
    case "import":
      return importing(c, token);
    case "true": case "false": case "null":
      return bareValue(c, token);
  }
  if (token.kind === "name") return named(c, token);
  if (token.kind === "word") return lead === "" || lead === "key" || !KEYWORDS.has(lead) ? calling(c) : null;
  // At the start of a line the language drops a sign: `- 5` is 5 there, and `not $a` is $a.
  return token.kind === "fence" || isSign(token, "-") ? null : bareValue(c, token);
}

function bareValue(c: Cursor, token: Token): Said | null {
  const value = readExpr(c);
  return value && said("value", token, { word: value.span, name: "", slots: [slot("value", value)] });
}

/**
 * `$x = 5`, `$order.total = 5`; or a name alone on its line. `$x as 5` sets nothing when the script
 * runs, although the editor of the language takes it, so it is not shown as a step that does.
 */
function named(c: Cursor, token: Token): Said | null {
  const start = c.at;
  const target = readTarget(c);
  const sign = c.at < c.end ? c.tokens[c.at] : undefined;
  if (target && isSign(sign, "=")) {
    c.at++;
    return given(c, target, said("set", sign!, { name: "=", form: "assign", result: target }), false);
  }
  c.at = start;
  return bareValue(c, token);
}

/** `set $x as 5`, `set $x to 5 0`, `default $x = 5`, `var $x`. */
function setting(c: Cursor, token: Token, form: string): Said | null {
  const target = readTarget(c, form === "set" || form === "default" ? "any" : "plain");
  if (!target) return null;
  const sign = c.at < c.end ? c.tokens[c.at] : undefined;
  if (isSign(sign, "=") || (sign?.kind === "word" && (sign.word === "as" || sign.word === "to"))) c.at++;
  else if (sign === undefined && form === "var") return said("set", token, { form, result: target });
  else if (isSign(sign, "[") && (form === "set" || form === "default")) {
    // `set $a [0] 5`: for the program that runs it, 5 goes into the first place of $a, although there is a gap.
    const step = given(c, target, said("set", token, { form, result: target }), true);
    return step?.slots.length === 1 ? step : null;
  }
  return given(c, target, said("set", token, { form, result: target }), form === "set" || form === "default");
}

/**
 * The value that `target` gets. `$x = math.add($a, 1)` and `set $x as math.add $a 1` are calls whose
 * result has a name, the same as `math.add $a 1 into $x`. `const` and `default` say something of their
 * own, so they stay what they are, whatever the value is.
 */
function given(c: Cursor, target: NameRef, step: Said, fallback: boolean): Said | null {
  const start = c.at;
  const calls = step.form === "set" || step.form === "assign";
  const value = readExpr(c);
  if (value && c.at === c.end) {
    if (value.type !== "call" || !calls) return { ...step, slots: [slot("value", value)] };
    const to = value.span.from + value.name.length;
    return {
      kind: "call", word: { from: value.span.from, to }, name: value.name, form: value.brackets ? "brackets" : "command",
      slots: value.args.map((arg, index) => slot(`arg:${index}`, arg)), result: target, makes: [],
    };
  }
  if (value && fallback) {
    const second = readExpr(c);
    if (second && c.at === c.end) return { ...step, slots: [slot("value", value), slot("fallback", second)] };
  }
  // Values with names, `$x = http.get(url="…")`, have a place only in a statement.
  c.at = start;
  if (!calls || c.at >= c.end || c.tokens[c.at].kind !== "word") return null;
  const call = calling(c);
  return call && !call.result ? { ...call, result: target } : null;
}

/** `log "a" $b`, `math.add($a, 1) into $x`, `http.get url="…"`. */
function calling(c: Cursor): Said | null {
  const lead = c.tokens[c.at];
  const called = leadOf(c.tokens, c.at, c.end) === "key" ? { name: "key", span: spanOf(c.tokens[c.at++]) } : readCallName(c);
  if (!called) return null;
  const step = said("call", lead, { word: called.span, name: called.name, form: "command" });
  const names = new Map<string, number>();
  const open = c.at < c.end ? c.tokens[c.at] : undefined;
  // `log (1 + 2) * 3`: the language ends the call at the bracket, even after a gap, and what follows is
  // no part of it. So the rest is left over here, and the line becomes text instead of a wrong reading.
  if (isSign(open, "(") && open!.mate > 0 && open!.mate < c.end) {
    step.form = "brackets";
    c.at++;
    c.inside++;
    while (peek(c) !== c.tokens[open!.mate]) {
      if (!argument(c, step.slots, names)) return null;
      takeSign(c, ",");
    }
    c.inside--;
    c.at = open!.mate + 1;
  } else {
    while (c.at < c.end && !isWord(c, "into") && !isWord(c, "with")) {
      if (!argument(c, step.slots, names)) return null;
      if (takeSign(c, ",") && c.at === c.end) return null; // some write a comma between the values here, too
    }
  }
  if (isWord(c, "into")) {
    c.at++;
    step.result = readTarget(c, "key");
    if (!step.result) return null;
  }
  return step;
}

const isWord = (c: Cursor, word: string): boolean => c.at < c.end && c.tokens[c.at].kind === "word" && c.tokens[c.at].word === word && !isSign(c.tokens[c.at + 1], "=", c.at + 1 < c.end);

/** One value of a call, with or without a name: `5`, `url="…"`, `$n=…`. */
function argument(c: Cursor, slots: Slot[], names: Map<string, number>): boolean {
  const token = peek(c);
  if (token === undefined) return false;
  if ((token.kind === "word" || token.kind === "name") && isSign(c.tokens[c.at + 1], "=", c.at + 1 < c.end)) {
    const name = c.text.slice(token.kind === "name" ? token.from + 1 : token.from, token.to);
    if (name === "") return false;
    c.at += 2;
    const value = readExpr(c);
    if (!value) return false;
    const times = names.get(name) ?? 0;
    names.set(name, times + 1);
    slots.push(slot(times ? `named:${name}#${times + 1}` : `named:${name}`, value));
    return true;
  }
  const value = readExpr(c);
  if (!value) return false;
  slots.push(slot(`arg:${slots.length - countNamed(names)}`, value));
  return true;
}

function countNamed(names: Map<string, number>): number {
  let count = 0;
  for (const times of names.values()) count += times;
  return count;
}

/** `emit "order.paid" $order`. The name may stand without quotes. */
function sending(c: Cursor, token: Token): Said | null {
  c.at++;
  const event = eventName(c);
  if (!event) return null;
  const slots = [slot("event", event.expr)];
  while (c.at < c.end) {
    const value = readExpr(c);
    if (!value) return null;
    slots.push(slot(`arg:${slots.length - 1}`, value));
  }
  return said("emit", token, { form: token.word, slots });
}

function eventName(c: Cursor): { name: string; expr: Expr } | null {
  const token = c.at < c.end ? c.tokens[c.at] : undefined;
  if (token?.kind === "text" && token.closed) {
    c.at++;
    const name = unquoted(c.text, token);
    return { name, expr: { type: "text", span: spanOf(token), value: name, quote: c.text[token.from] as '"' | "'" | "`" } };
  }
  // Without quotes it is one word: of `on user.login` the language takes only `user`.
  if (token?.kind !== "word" || KEYWORDS.has(token.word) || leadOf(c.tokens, c.at, c.end) === "") return null;
  c.at++;
  return { name: c.text.slice(token.from, token.to), expr: { type: "code", span: spanOf(token) } };
}

/** What may stand behind the prompt of `ask`, each once and with a word before it. */
const OF_ASK: Record<string, string> = { from: "agent", as: "as", like: "like" };

/** `ask "Read this: $mail" from "Kai" as json like {"sum": 1} into $info`, `approve "Save it?" "$text" choose "docs" into $docs`. */
function question(c: Cursor, token: Token): Said | null {
  c.at++;
  const first = readExpr(c);
  if (!first) return null;
  const slots = [slot("question", first)];
  let result: NameRef | null = null;
  const isApprove = token.word === "approve";
  while (c.at < c.end) {
    // What is chosen with the yes, and its name: none stands without the other.
    if (isApprove && isWord(c, "choose") && !result) {
      c.at++;
      const what = c.at < c.end && c.tokens[c.at].kind === "text" ? readExpr(c) : null;
      if (!what || !isWord(c, "into")) return null;
      c.at++;
      result = readTarget(c);
      if (!result || c.at < c.end) return null;
      slots.push(slot("choose", what));
      continue;
    }
    if (!isApprove && isWord(c, "into") && !result) {
      c.at++;
      result = readTarget(c);
      if (!result) return null;
      continue;
    }
    const next = c.tokens[c.at];
    const key = token.word === "approve" ? "detail" : next.kind === "word" && Object.hasOwn(OF_ASK, next.word) ? OF_ASK[next.word] : null;
    if (key === null) return null;
    if (key !== "detail") c.at++;
    let value: Expr | null;
    if (key === "as") {
      const word = c.at < c.end ? c.tokens[c.at] : undefined;
      if (word?.kind !== "word") return null;
      c.at++;
      value = { type: "code", span: spanOf(word) };
    } else value = readExpr(c);
    if (!value) return null;
    if (slots.some((one) => one.key === key)) return null;
    slots.push(slot(key, value));
  }
  return said(token.word as "ask" | "approve", token, { slots, result });
}

/** `import "prices" as prices` */
function importing(c: Cursor, token: Token): Said | null {
  c.at++;
  const path = c.at < c.end && c.tokens[c.at].kind === "text" ? readExpr(c) : null;
  if (!path) return null;
  const slots = [slot("path", path)];
  if (isWord(c, "as")) {
    const alias = c.tokens[c.at + 1];
    if (c.at + 1 >= c.end || alias.kind !== "word") return null;
    slots.push(slot("alias", { type: "code", span: spanOf(alias) }));
    c.at += 2;
  }
  return said("import", token, { slots });
}

/**
 * `think … endthink`, `remember … endremember`: a first line with settings, then plain text. Without
 * an end word all of it stands on one line, and the first text is what is said to the model.
 */
function plainBlock(r: Reading, c: Cursor, token: Token): Said | null {
  const { tokens } = r;
  const end = c.end;
  const block = token.mate > c.at;
  let head = c.at + 1;
  while (head < end && tokens[head].kind !== "line" && head !== token.mate) head = tokens[head].mate > head ? tokens[head].mate + 1 : head + 1;
  if (block && tokens[token.mate].to !== tokens[end - 1].to) return null;
  if (head > c.at + 1 && tokens[head - 1].kind === "comment") head--;
  c.at++;
  c.end = head;
  const result = token.word === "think" ? thinking(c, token, block) : remembering(c, token, block);
  if (!result || c.at !== head) return null;
  c.end = end;
  c.at = end;
  if (!block) return result;
  const above = tokens[token.mate - 1]; // the lines, or the line break of the first line when there are none
  const span = above.kind === "lines" ? inner(r.text, above) : { from: above.to, to: above.to };
  result.slots.push({ key: "text", span, expr: { type: "code", span } });
  return result;
}

/** The lines without the empty ones around them, from the start of the first to the last letter. */
function inner(text: string, lines: Span): Span {
  const raw = text.slice(lines.from, lines.to);
  const kept = raw.trimEnd();
  if (kept === "") return { from: lines.from, to: lines.from };
  const first = raw.length - raw.trimStart().length;
  return { from: lines.from + raw.lastIndexOf("\n", first) + 1, to: lines.from + kept.length };
}

/** Settings of `think` that have a value, `memory "orders"`. `stream` stands alone. */
const SETTINGS = ["as", "memory", "fallback", "observe", "guard", "tools"];

function thinking(c: Cursor, token: Token, block: boolean): Said | null {
  const slots: Slot[] = [];
  let result: NameRef | null = null;
  const add = (key: string, expr: Expr): boolean => !slots.some((one) => one.key === key) && slots.push(slot(key, expr)) > 0;
  while (c.at < c.end) {
    const next = c.tokens[c.at];
    let done: boolean;
    if (isWord(c, "into")) {
      c.at++;
      done = result === null && (result = readTarget(c)) !== null;
    } else if (next.kind === "text" && next.closed) {
      c.at++;
      done = add(block || slots.some((one) => one.key === "text") ? "model" : "text", valueIn(c.text, c.tokens, c.at - 1, c.at)!);
    } else if (next.kind !== "word") done = false;
    else if (SETTINGS.includes(next.word)) {
      c.at++;
      done = isSettingValue(c, next.word, add);
    } else {
      c.at++;
      done = add(next.word === "stream" ? "stream" : "model", { type: "code", span: spanOf(next) });
    }
    if (!done) return null;
  }
  return said("think", token, { slots, result });
}

/** `as json {…}`, `guard range 1 5`, `tools: [a, b]`: everything up to the next setting. */
function isSettingValue(c: Cursor, key: string, add: (key: string, expr: Expr) => boolean): boolean {
  takeSign(c, ":");
  const start = c.at;
  while (c.at < c.end && (c.at === start || !["into", "stream", ...SETTINGS].includes(c.tokens[c.at].word))) c.at = Math.max(c.tokens[c.at].mate, c.at) + 1;
  if (c.at === start) return false;
  const value = valueIn(c.text, c.tokens, start, c.at);
  return add(key, value && value.type !== "call" ? value : { type: "code", span: { from: c.tokens[start].from, to: c.tokens[c.at - 1].to } });
}

function remembering(c: Cursor, token: Token, block: boolean): Said | null {
  const slots: Slot[] = [];
  while (c.at < c.end) {
    const value = readExpr(c);
    if (!value || slots.length === (block ? 1 : 2)) return null;
    slots.push(slot(slots.length === 0 ? "key" : "text", value));
  }
  return said(token.word === "remember" ? "remember" : "forget", token, { slots });
}

/* ------------------------------------------------------- notes and headings */

/** What was read above a statement and waits for it. */
interface Above {
  /** The first row that belongs to it, or -1. */
  from: number;
  note: [number, number] | null;
  marks: Mark[];
  /** The last comment below the `@` lines. */
  between: [number, number] | null;
}

/** `@type` lines: they say what the workflow asks for, and belong to no step. A title directly above them is theirs. */
const isAsking = ({ marks }: Above): boolean => marks.at(-1)?.name === ASK;

const nothing = (): Above => ({ from: -1, note: null, marks: [], between: null });

function noteOf(r: Reading, [from, to]: [number, number]): Note {
  const lines: string[] = [];
  for (let row = from; row <= to; row++) {
    const token = r.tokens[r.rows[row].first];
    lines.push(r.text.slice(token.from, token.to).replace(/^# ?/, ""));
  }
  return { span: { from: r.tokens[r.rows[from].first].from, to: r.tokens[r.rows[to].first].to }, text: lines.join("\n") };
}

function markOf(r: Reading, row: Row): Mark {
  const token = r.tokens[row.first];
  const first = row.first + 1 < row.last ? r.tokens[row.first + 1] : null;
  const to = r.tokens[row.last - 1].to;
  return {
    span: { from: token.from, to }, name: r.text.slice(token.from + 1, token.to), args: first ? r.text.slice(first.from, to) : "",
    text: first?.kind === "text" && first.closed ? unquoted(r.text, first) : null,
  };
}

/* ------------------------------------------------------------------- lists */

const freshId = (r: Reading): string => `s${++r.ids}`;

/** The steps of these rows. `around` is the white space of the block they stand in. */
function readList(r: Reading, id: string, from: number, to: number, inside: Span, around: string): List {
  const { rows } = r;
  const items: Item[] = [];
  const list: List = { id, items, inside, indent: "" };
  let first = from;
  while (first < to && rows[first].kind === "empty") first++;
  if (first === to) r.bare.push({ list, around });
  else {
    // A comment may stand further out than the steps, such as a step that was switched off with "#".
    let lead = first;
    while (lead < to && (rows[lead].kind === "empty" || rows[lead].kind === "comment")) lead++;
    list.indent = rows[lead < to ? lead : first].indent;
    if (id !== "main" && list.indent.length > around.length && list.indent.startsWith(around)) {
      const unit = list.indent.slice(around.length);
      r.units.set(unit, (r.units.get(unit) ?? 0) + 1);
    }
  }

  let above = nothing();
  const section = ([a, b]: [number, number]) => {
    items.push({ type: "section", id: freshId(r), lines: { from: rows[a].from, to: rows[b].to }, text: noteOf(r, [a, b]).text } satisfies Section);
  };
  /** Nothing that could take them follows: a comment is a heading, `@` lines stay as they are. */
  const flush = (row: number) => {
    const { from: start, note, marks, between } = above;
    if (marks.length > 0) {
      let end = between ? between[0] : row;
      while (rows[end - 1].kind === "empty") end--;
      const text = { from: marks[0].span.from, to: marks[marks.length - 1].span.to };
      const isAbove = note !== null && rows[note[0]].from < text.from;
      items.push(asCode(r, text, { from: rows[start].from, to: rows[end - 1].to }, { ...nothing(), note: isAbove ? note : null }, null, isAsking(above) ? "asks" : ""));
      if (between) section(between);
    } else if (note) section(note);
    above = nothing();
  };

  for (let index = from; index < to; ) {
    const row = rows[index];
    if (row.kind === "empty") {
      // An empty line ends a comment. `@` lines reach over it, as they do in the language.
      if (above.marks.length === 0) flush(index);
      index++;
    } else if (row.kind === "comment") {
      if (isAsking(above)) flush(index);
      if (above.from < 0) above.from = index;
      const block = above.marks.length > 0 ? above.between : above.note;
      const next: [number, number] = [block && block[1] === index - 1 ? block[0] : index, index];
      if (above.marks.length > 0) above.between = next;
      else above.note = next;
      index++;
    } else if (row.kind === "mark") {
      const mark = markOf(r, row);
      if (mark.name !== ASK && isAsking(above)) flush(index);
      if (above.from < 0) above.from = index;
      above.marks.push(mark);
      const ask = mark.name === ASK ? readAsk(mark.args, mark.span) : null;
      if (ask) r.asks.push({ ask, list: id });
      above.note ??= above.between;
      above.between = null;
      index++;
    } else {
      if (isAsking(above)) flush(index);
      const next = afterStep(r, index, row.first);
      items.push(readItem(r, row.first, index, next, above, false));
      above = nothing();
      index = next;
    }
  }
  flush(to);
  return list;
}

/** The first row that does not belong to the step any more. */
function afterStep(r: Reading, row: number, at: number): number {
  const block = r.blocks.get(at);
  return block === undefined ? row + 1 : block.closed ? block.end + 1 : Math.max(block.end, row + 1);
}

/** A step that is only text. */
function asCode(r: Reading, text: Span, lines: Span, above: Above, tail: Span | null = null, form = ""): Step {
  const first = /^\S+/.exec(r.text.slice(text.from, Math.min(text.to, text.from + 80)))?.[0] ?? "";
  const word = /^@?\w+/.exec(first)?.[0] ?? first;
  return {
    type: "step", id: freshId(r), kind: "code", lines, text, head: text, note: above.note ? noteOf(r, above.note) : null, marks: above.marks, tail,
    word: { from: text.from, to: text.from + word.length }, name: word.toLowerCase(), form, slots: [], result: null, makes: [], ways: [], end: null,
  };
}

/**
 * The step whose first piece is `at`, in the rows from `row` up to `next`. `inline`: it stands behind
 * `then` or `else` and has no line of its own, so its lines are only its text.
 */
function readItem(r: Reading, at: number, row: number, next: number, above: Above, inline: boolean, stop = r.rows[row].last): Step | Definition {
  const { rows, tokens } = r;
  const block = r.blocks.get(at);
  const last = tokens[(block ? lastPiece(r, block) : stop) - 1];
  const text = { from: tokens[at].from, to: last.to };
  const lines = inline ? { from: text.from, to: block && !block.closed ? rows[next - 1].to : text.to } : { from: rows[above.from < 0 ? row : above.from].from, to: rows[next - 1].to };
  const tail = inline || !rows[row].tail ? null : spanOf(rows[row].tail!);
  const base = { at, row, text, lines, above: !above.note && above.between ? { ...above, note: above.between } : above, tail, inline };
  const code = () => asCode(r, text, lines, base.above, tail);
  if (block === undefined) {
    const inIf = inlineIf(r, base, stop);
    if (inIf) return inIf;
    const step = statement(r, at, stop);
    if (!step) return code();
    // The comment beside `think` stands in the middle of the step.
    const plain = tokens[at].kind === "word" && tokens[at].mate > at;
    const own = plain ? tokens.slice(at, stop).find((token) => token.kind === "comment") : undefined;
    const head = plain ? { from: text.from, to: headEnd(r, at, stop) } : text;
    const end = plain ? spanOf(tokens[tokens[at].mate]) : null;
    return { type: "step", id: freshId(r), ...step, lines, text, head, note: base.above.note ? noteOf(r, base.above.note) : null, marks: above.marks, tail: own ? spanOf(own) : tail, ways: [], end };
  }
  if (block.odd || r.deep >= DEEPEST) return code();
  r.deep++;
  const step = block.word === "on" || block.word === "def" ? readPart(r, block, base) : readBlock(r, block, base);
  r.deep--;
  return step ?? code();
}

/** Behind the last piece of the first line of `think`. */
function headEnd(r: Reading, at: number, stop: number): number {
  let end = at;
  while (end + 1 < stop && !["line", "comment", "lines"].includes(r.tokens[end + 1].kind)) end = r.tokens[end + 1].mate > end + 1 ? r.tokens[end + 1].mate : end + 1;
  return r.tokens[end].to;
}

/** Behind the last piece of a block. */
function lastPiece(r: Reading, block: Block): number {
  if (block.closed) return r.rows[block.end].last;
  const row = r.rows[Math.max(block.row, r.rows[Math.max(block.end - 1, block.row)].above)];
  return Math.max(row.last, row.first + 1);
}

interface Base {
  at: number;
  row: number;
  text: Span;
  lines: Span;
  above: Above;
  tail: Span | null;
  inline: boolean;
}

/** What an opening line says about its block. */
interface Opening extends Said {
  way: { kind: Way["kind"]; cond: Slot | null; makes: NameRef[]; result: NameRef | null };
}

function readBlock(r: Reading, block: Block, base: Base): Step | null {
  const { rows, tokens } = r;
  const opening = open(r, block);
  if (!opening || !fits(r, block)) return null;
  const id = freshId(r);
  const { way, ...step } = opening;
  const head = { from: base.text.from, to: tokens[rows[block.row].last - 1].to };
  const ways = block.word === "together" ? lanes(r, id, block) : readWays(r, id, block, way, head, base.text.from);
  const above = base.above;
  return {
    type: "step", id, ...step, lines: base.lines, text: base.text, head, note: above.note ? noteOf(r, above.note) : null, marks: above.marks, tail: base.tail, ways,
    end: block.closed ? spanOf(tokens[rows[block.end].first]) : null,
  };
}

/** A step beside `else` is the only step of that way. With more steps below there is no place for it: then the block is text. */
function fits(r: Reading, block: Block): boolean {
  return block.ways.every((way, index) => {
    // `catch` without a name is allowed, `catch $e log 1` has no place here
    const more = r.rows[way.row].last - way.at - 1;
    if (r.tokens[way.at].word === "catch" && more > 0 && (more > 1 || r.tokens[way.at + 1].kind !== "name")) return false;
    if (way.step < 0) return true;
    const next = block.ways[index + 1];
    const to = next ? (noteAbove(r, way.row, next.row)?.[0] ?? next.row) : block.end; // the comment above the next way is that one's note
    for (let row = afterStep(r, way.row, way.step); row < to; row++) if (r.rows[row].kind !== "empty") return false;
    return true;
  });
}

function readWays(r: Reading, id: string, block: Block, first: Opening["way"], head: Span, start: number): Way[] {
  const { rows, tokens } = r;
  const around = rows[block.row].indent;
  const heads: { row: number; at: number; step: number; note: [number, number] | null }[] = [{ row: block.row, at: block.at, step: -1, note: null }];
  for (const way of block.ways) heads.push({ ...way, note: noteAbove(r, heads[heads.length - 1].row, way.row) });
  return heads.map(({ row, at, step, note }, index) => {
    const next = heads[index + 1];
    const last = next ? (next.note ? next.note[0] : next.row) : block.end;
    const to = last < rows.length ? rows[last].from : r.text.length;
    const wayId = `${id}/${index}`;
    const lines = { from: index === 0 ? Math.max(rows[row].from, start) : rows[note ? note[0] : row].from, to: Math.max(to, rows[row].to) };
    const inside = { from: rows[row].to, to: Math.max(to, rows[row].to) };
    const said = index === 0 ? first : wayOf(r, at, row, step);
    const list =
      step < 0
        ? readList(r, wayId, row + 1, Math.max(last, row + 1), inside, around)
        : inlineList(r, wayId, readItem(r, step, row, afterStep(r, row, step), nothing(), true), around);
    const headEnd = step < 0 ? tokens[rows[row].last - 1].to : tokens[step - 1].to;
    return { id: wayId, ...said, lines, head: index === 0 ? head : { from: tokens[at].from, to: headEnd }, note: note ? noteOf(r, note) : null, marks: [], inline: step >= 0, list };
  });
}

/** What `elseif …`, `else` or `catch $e` says. */
function wayOf(r: Reading, at: number, row: number, step: number): Opening["way"] {
  const word = r.tokens[at].word as "else" | "elseif" | "catch";
  const last = r.rows[row].last;
  if (word === "elseif") {
    const then = findWord(r.tokens, at, step < 0 ? last : step, "then");
    return { kind: word, cond: place(r, "cond", at + 1, then < 0 ? last : then), makes: [], result: null };
  }
  const name = word === "catch" ? readTarget(cursor(r.text, r.tokens, at + 1, last)) : null;
  return { kind: word, cond: null, makes: name ? [name] : [], result: null };
}

/**
 * A comment right above `else`, as far out as `else` while the steps above stand further in: it speaks
 * of the way below. Otherwise it is the last heading of the way above.
 */
function noteAbove(r: Reading, head: number, row: number): [number, number] | null {
  const { rows } = r;
  let first = row;
  while (first - 1 > head && rows[first - 1].kind === "comment" && rows[first - 1].indent === rows[row].indent) first--;
  if (first === row || rows[first - 1].kind === "comment") return null;
  let step = head + 1;
  while (step < first && (rows[step].kind === "empty" || rows[step].kind === "comment")) step++;
  return step < first && rows[step].indent.length <= rows[row].indent.length ? null : [first, row - 1];
}

function inlineList(r: Reading, id: string, step: Item, around: string): List {
  const list: List = { id, items: [step], inside: step.lines, indent: "" };
  r.bare.push({ list, around });
  return list;
}

/**
 * The lanes of `together`: each `do` is one, and each other step is a lane of its own. A lane without
 * `do` has an empty `head`: a second step can only join it after a `do … enddo` is put around both.
 */
function lanes(r: Reading, id: string, block: Block): Way[] {
  const { rows } = r;
  const from = rows[block.row].to;
  const to = Math.max(from, block.end < rows.length ? rows[block.end].from : r.text.length);
  const body = readList(r, id, block.row + 1, Math.max(block.end, block.row + 1), { from, to }, rows[block.row].indent);
  const ways: Way[] = [];
  for (const item of body.items) {
    if (item.type === "section") continue; // it stays in the lines of the block, but no lane can show it
    const wayId = `${id}/${ways.length}`;
    if (item.type === "step" && item.name === "do" && item.kind === "group" && item.slots.length === 0) {
      const [own] = item.ways;
      own.list.id = wayId;
      ways.push({ ...own, id: wayId, kind: "lane", lines: item.lines, head: item.head, result: item.result, note: item.note, marks: item.marks });
      continue;
    }
    const list: List = { id: wayId, items: [item], inside: item.lines, indent: body.indent };
    const start = { from: item.lines.from, to: item.lines.from };
    ways.push({ id: wayId, kind: "lane", lines: item.lines, head: start, cond: null, makes: [], result: null, note: null, marks: [], inline: false, list });
  }
  return ways;
}

/** Reads the line that opens a block. `null` when its form is not known: then the whole block is text. */
function open(r: Reading, block: Block): Opening | null {
  const { tokens } = r;
  const last = r.rows[block.row].last;
  const token = tokens[block.at];
  const at = block.at + 1;
  const body: Opening["way"] = { kind: "body", cond: null, makes: [], result: null };
  switch (block.word) {
    case "if": {
      const then = findWord(tokens, at, last, "then");
      if (then === last - 1 && r.rows[block.row].tail) {
        const line = lineOf(r.starts, tokens[then].from);
        const text = `The comment after "then" in line ${line} ends the "if" there, so the steps below always run. Put it on a line of its own.`;
        r.problems.push({ line, span: spanOf(r.rows[block.row].tail!), text, locks: false });
      }
      return { ...said("if", token, { form: "block" }), way: { ...body, kind: "then", cond: place(r, "cond", at, then < 0 ? last : then) } };
    }
    case "while":
      return { ...said("while", token, { slots: [place(r, "cond", at, last)] }), way: body };
    case "repeat": {
      const into = findWord(tokens, at, last, "into");
      const c = cursor(r.text, tokens, into + 1, last);
      const result = into > at ? readTarget(c, "key") : null;
      const whole = result !== null && c.at === last;
      const times = place(r, "times", at, whole ? into : last);
      noEndrepeat(r, block, times);
      return { ...said("repeat", token, { form: "endrepeat", slots: [times], result: whole ? result : null }), way: body };
    }
    case "together":
      return at === last ? { ...said("together", token), way: body } : null;
    case "for":
      return openFor(r, token, at, last, body);
    case "do":
      return openDo(r, block, token, at, last, body);
    case "catch": {
      const c = cursor(r.text, tokens, at, last);
      const name = readTarget(c);
      return name && c.at === last ? { ...said("try", token, { form: "catch" }), way: { ...body, kind: "catch", makes: [name] } } : null;
    }
    case "approve": {
      const step = statement(r, block.at, last);
      return step && { ...step, way: body };
    }
    case "with": {
      const from = findWord(tokens, block.at, last, "with");
      const step = statement(r, block.at, from);
      if (!step || step.kind !== "call") return null;
      const names = namesAndInto(r, from + 1, last);
      if (!names || names.fault) return null;
      noEndrepeat(r, block, null);
      const way = { ...body, makes: names.names, result: names.result };
      // `repeat(3) with`, or a name for the result in both places: a call that hands its values to steps, like every other.
      const [times, more] = step.slots;
      const next = tokens[block.at + 1];
      // With a blank before it, `repeat ($a + 1) with` is a value in brackets.
      const apart = next.from > token.to;
      if (token.word !== "repeat" || !apart || times?.key !== "arg:0" || more || (step.result && way.result)) return { ...step, way };
      const slot = step.form === "brackets" ? place(r, "times", block.at + 1, next.mate + 1) : { ...times, key: "times" };
      return { ...said("repeat", token, { form: "with", slots: [slot], result: step.result ?? way.result }), way: { ...way, result: null } };
    }
  }
  return null;
}

/** `repeat 3 … endrepeat`: what it should be is certain, so nothing is locked, but it can not run like that. `times` is null when only the last line is wrong. */
function noEndrepeat(r: Reading, block: Block, times: Slot | null): void {
  const { tokens, rows, text } = r;
  if (!block.closed || tokens[rows[block.end].first].word !== "endrepeat") return;
  const end = tokens[rows[block.end].first];
  const [line, last] = [tokens[block.at].from, end.from].map((at) => lineOf(r.starts, at));
  if (!times) {
    r.problems.push({ line: last, span: { from: end.from, to: end.to }, text: `The language has no "endrepeat": write "endwith" in line ${last} instead.`, locks: false });
    return;
  }
  const head = text.slice(tokens[block.at].from, tokens[rows[block.row].last - 1].to);
  // A step without brackets would take in the word "with".
  const own = times.expr.type === "call" && !times.expr.brackets && times.expr.args.length > 0 ? head.replace(text.slice(times.span.from, times.span.to), (value) => `(${value})`) : head;
  const first = /\n/.test(own) || own.length > 60 ? `"with" at the end of line ${line} and ` : `"${own} with" in line ${line} and `;
  r.problems.push({ line, span: { from: tokens[block.at].from, to: tokens[block.at].from + head.length }, text: `The language has no "endrepeat": write ${first}"endwith" in line ${last} instead.`, locks: false });
}

/** `for $order in $orders key $i`, `for $i from 1 to 10 by 2` */
function openFor(r: Reading, token: Token, at: number, last: number, way: Opening["way"]): Opening | null {
  const { tokens } = r;
  const c = cursor(r.text, tokens, at, last);
  const name = readTarget(c);
  if (!name || c.at >= last) return null;
  const makes = [name];
  const word = c.at++;
  let end = last;
  const key = findWord(tokens, word + 1, last, "key");
  if (key >= 0) {
    const rest = cursor(r.text, tokens, key + 1, last);
    const second = readTarget(rest);
    if (!second || rest.at !== last) return null;
    makes.push(second);
    end = key;
  }
  if (tokens[word].kind !== "word") return null;
  if (tokens[word].word === "in") return { ...said("for", token, { makes, slots: [place(r, "list", word + 1, end)] }), way };
  const to = tokens[word].word === "from" ? findWord(tokens, word + 1, end, "to") : -1;
  if (to < 0) return null;
  const by = findWord(tokens, to + 1, end, "by", "step");
  const slots = [place(r, "from", word + 1, to), place(r, "to", to + 1, by < 0 ? end : by)];
  if (by >= 0) slots.push(place(r, "by", by + 1, end));
  return { ...said("count", token, { makes, slots }), way };
}

/**
 * `do $a $b into $x`, `do catch $e`. With a `catch` in it or in its first line it is a "try". Its form
 * tells the ways of writing apart: "do" with `catch $e` between the steps, "head" with it in the
 * first line (then the step itself makes `$e`), "catch" for `catch $e … endcatch`.
 */
function openDo(r: Reading, block: Block, token: Token, at: number, last: number, way: Opening["way"]): Opening | null {
  const slots: Slot[] = [];
  if (at < last && r.tokens[at].kind === "text" && r.tokens[at].closed) slots.push(place(r, "title", at, ++at));
  const names = namesAndInto(r, at, last);
  if (!names) return null;
  const tries = names.fault !== null || block.ways.length > 0;
  const step = said(tries ? "try" : "group", token, { form: names.fault ? "head" : "do", slots, result: names.result, makes: names.fault ? [names.fault] : [] });
  return { ...step, way: { ...way, kind: tries ? "try" : "body", makes: names.names } };
}

/**
 * `$a $b into $x`, each part only if it is there, or `catch $e` alone. In `do $a catch $e` the
 * language takes all that follows for the steps of `catch`, so that is not read as one of them.
 */
function namesAndInto(r: Reading, at: number, last: number): { names: NameRef[]; result: NameRef | null; fault: NameRef | null } | null {
  const c = cursor(r.text, r.tokens, at, lastPlain(r, at, last));
  const names: NameRef[] = [];
  let result: NameRef | null = null;
  let fault: NameRef | null = null;
  if (isWord(c, "catch")) {
    c.at++;
    fault = readTarget(c);
    if (!fault) return null;
  } else {
    while (c.at < c.end && !isWord(c, "into")) {
      const name = readTarget(c);
      if (!name) return null;
      names.push(name);
    }
    if (c.at < c.end) {
      c.at++;
      result = readTarget(c, "key");
      if (!result) return null;
    }
  }
  return c.at === c.end ? { names, result, fault } : null;
}

/** An `as` at the end of `do $a as` or `def f $a as` says nothing; it only leads over to the steps. */
const lastPlain = (r: Reading, at: number, last: number): number => (last > at && r.tokens[last - 1].kind === "word" && r.tokens[last - 1].word === "as" ? last - 1 : last);

/** `if $a then log 1 else log 2`, `iftrue log 1`: one line, a step for each way. */
function inlineIf(r: Reading, base: Base, stop: number): Step | null {
  const { tokens } = r;
  const { at, text } = base;
  const form = leadOf(tokens, at, stop);
  const short = SHORT.has(form);
  if ((form !== "if" && !short) || r.deep >= DEEPEST || findWord(tokens, at, stop, "endif") >= 0) return null;
  const then = short ? at : findWord(tokens, at, stop, "then");
  if (then < 0 || then + 1 >= stop) return null;
  const other = short ? -1 : elseOf(tokens, then + 1, stop);
  if (other === then + 1 || other === stop - 1) return null;
  const id = freshId(r);
  r.deep++;
  /** `from` and `word`: the first and the last piece of what stands before the step. */
  const way = (index: number, kind: "then" | "else", from: number, word: number, end: number, cond: Slot | null): Way => {
    const step = readItem(r, skipLines(tokens, word + 1, end), base.row, base.row + 1, nothing(), true, end);
    const head = { from: tokens[from].from, to: tokens[word].to };
    const lines = { from: head.from, to: tokens[end - 1].to };
    return { id: `${id}/${index}`, kind, lines, head, cond, makes: [], result: null, note: null, marks: [], inline: true, list: inlineList(r, `${id}/${index}`, step, r.rows[base.row].indent) };
  };
  const ways = [way(0, "then", at, then, other < 0 ? stop : other, short ? null : place(r, "cond", at + 1, then))];
  if (other >= 0) ways.push(way(1, "else", other, other, stop, null));
  r.deep--;
  const { above, lines, tail } = base;
  return { type: "step", id, ...said("if", tokens[at], { form: short ? form : "inline" }), lines, text, head: text, note: above.note ? noteOf(r, above.note) : null, marks: above.marks, tail, ways, end: null };
}

/** The `else` of this one-line `if`; one that stands inside belongs to the inner `if`. */
function elseOf(tokens: Token[], at: number, stop: number): number {
  let inner = 0;
  for (let from = at; ; ) {
    const next = findWord(tokens, from, stop, "if", "else");
    if (next < 0) return -1;
    if (tokens[next].word === "if") inner++;
    else if (inner-- === 0) return next;
    from = next + 1;
  }
}

/** `def makeInvoice $order $number`, `on "order.paid"`: a part of its own, and the sign in the list that it stands here. */
function readPart(r: Reading, block: Block, base: Base): Definition | null {
  const { rows, tokens } = r;
  const last = rows[block.row].last;
  const c = cursor(r.text, tokens, block.at + 1, block.word === "def" ? lastPlain(r, block.at + 1, last) : last);
  const token = c.at < c.end ? tokens[c.at] : undefined;
  if (token === undefined || !fits(r, block)) return null;
  let name: string;
  const params: NameRef[] = [];
  if (block.word === "on") {
    const event = eventName(c);
    if (!event) return null;
    name = event.name;
  } else {
    if (token.kind !== "word" || token.word.startsWith("@")) return null;
    name = r.text.slice(token.from, token.to);
    c.at++;
    while (c.at < c.end) {
      const param = readTarget(c);
      if (!param) return null;
      params.push(param);
    }
  }
  if (c.at !== c.end) return null;
  const id = freshId(r);
  const { above, lines } = base;
  const from = rows[block.row].to;
  const inside = { from, to: Math.max(from, block.end < rows.length ? rows[block.end].from : r.text.length) };
  const part: Part = {
    id, kind: block.word === "on" ? "on" : "def", name, nameSpan: spanOf(token), params, lines, head: { from: base.text.from, to: tokens[last - 1].to },
    note: above.note ? noteOf(r, above.note) : null, marks: above.marks, list: readList(r, id, block.row + 1, Math.max(block.end, block.row + 1), inside, rows[block.row].indent),
  };
  r.parts.push(part);
  return { type: "definition", id: freshId(r), part: id, lines };
}

/* ------------------------------------------------------------- the script */

export function readScript(text: string): Script {
  const tokens = tokensOf(text);
  const r: Reading = { text, tokens, rows: rowsOf(text, tokens), blocks: new Map(), parts: [], problems: [], starts: startsOf(text), ids: 0, deep: 0, bare: [], units: new Map(), asks: [] };
  findOpenPieces(r);
  match(r);
  const whole = { from: 0, to: text.length };
  const list = readList(r, "main", 0, r.rows.length, whole, "");
  const main: Part = { id: "main", kind: "main", name: "main", nameSpan: null, params: [], lines: whole, head: null, note: null, marks: [], list };

  let unit = "  ";
  let most = 0;
  for (const [indent, times] of r.units) if (times > most) [unit, most] = [indent, times];
  for (const { list: bare, around } of r.bare) bare.indent = bare === list ? "" : around + unit;
  r.parts.sort((a, b) => a.lines.from - b.lines.from);
  r.problems.sort((a, b) => a.span.from - b.span.from);
  const line = text.indexOf("\n");
  // Also those in a block of main: a card that was put into a group still asks. In a function they say nothing.
  const inMain = new Set([list.id]);
  walk(main, (step) => step.ways.forEach((way) => inMain.add(way.list.id)));
  const asks: Ask[] = [];
  for (const { ask, list: at } of r.asks) if (inMain.has(at) && !asks.some((one) => one.name === ask.name)) asks.push(ask);
  const script: Script = { text, parts: [main, ...r.parts], problems: r.problems, eol: line > 0 && text[line - 1] === "\r" ? "\r\n" : "\n", unit, asks };
  lineStarts.set(script, r.starts);
  return script;
}

/* --------------------------------------------------------- for other files */

const lineStarts = new WeakMap<Script, number[]>();

export const textOf = (script: Script, span: Span): string => script.text.slice(span.from, span.to);

/** The line of a position, 1 for the first. */
export function lineAt(script: Script, position: number): number {
  let starts = lineStarts.get(script);
  if (!starts) lineStarts.set(script, (starts = startsOf(script.text)));
  return lineOf(starts, position);
}

/** Only `@type` lines: what the workflow asks for. It stands in the list of steps, but nothing runs there. */
export const isAsks = (step: Step): boolean => step.kind === "code" && step.form === "asks";
export const asksIn = (script: Script, { text }: Step): Ask[] => script.asks.filter(({ span }) => text.from <= span.from && span.to <= text.to);

/** The steps of this list itself, without headings and definitions and without the steps inside them. */
export const stepsOf = (list: List): Step[] => list.items.filter((item): item is Step => item.type === "step");

/**
 * Every step in reading order, a block before the steps inside it. `index` is the place in `list.items`,
 * `up` the block around the step. Functions and events are parts of their own and are not entered.
 */
export function walk(root: Part | List, visit: (step: Step, list: List, index: number, up: Step | null) => void): void {
  const go = (list: List, up: Step | null) => {
    list.items.forEach((item, index) => {
      if (item.type !== "step") return;
      visit(item, list, index, up);
      for (const way of item.ways) go(way.list, item);
    });
  };
  go("list" in root ? root.list : root, null);
}

export function countSteps(root: Part | List): number {
  let count = 0;
  walk(root, () => count++);
  return count;
}

/** The block itself and all blocks in it. */
export function blocksIn(step: Step): string[] {
  const ids: string[] = step.ways.length > 0 ? [step.id] : [];
  for (const way of step.ways) walk(way.list, (one) => void (one.ways.length > 0 && ids.push(one.id)));
  return ids;
}

export interface ListPlace {
  list: List;
  /** The block it belongs to, and which way of it; `null` for the list of a part. */
  up: Step | null;
  way: Way | null;
  part: Part;
}

export interface StepPlace {
  step: Step;
  list: List;
  /** Its place in `list.items`. */
  index: number;
  up: Step | null;
  part: Part;
}

const known = new WeakMap<Script, { lists: Map<string, ListPlace>; steps: Map<string, StepPlace> }>();

function placesOf(script: Script): { lists: Map<string, ListPlace>; steps: Map<string, StepPlace> } {
  let places = known.get(script);
  if (places) return places;
  places = { lists: new Map(), steps: new Map() };
  for (const part of script.parts) {
    places.lists.set(part.list.id, { list: part.list, up: null, way: null, part });
    walk(part, (step, list, index, up) => {
      places!.steps.set(step.id, { step, list, index, up, part });
      for (const way of step.ways) places!.lists.set(way.list.id, { list: way.list, up: step, way, part });
    });
  }
  known.set(script, places);
  return places;
}

/** Every list of the script by its id. */
export const listsOf = (script: Script): Map<string, ListPlace> => placesOf(script).lists;

export const findStep = (script: Script, id: string): Step | null => placesOf(script).steps.get(id)?.step ?? null;

/** The step with the list it stands in and its place there. */
export const placeOfStep = (script: Script, id: string): StepPlace | null => placesOf(script).steps.get(id) ?? null;
