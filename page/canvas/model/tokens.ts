/**
 * Cuts a script into its smallest pieces: words, names, numbers, texts, signs, comments, line breaks.
 *
 * It follows the language's own rules (robinpath-rs/spec/01-lexer.md) with two differences. Every piece
 * knows its exact place, and nothing here ever fails: what the language does not know becomes a piece
 * of the kind "strange", and a text without its end stops at the end of its line, so that the rest of
 * the script can still be read.
 */

export type TokenKind =
  /** A line break. Backslash and line break together are no piece at all: the statement goes on. */
  | "line"
  | "comment"
  /** A `---` line, or a whole `---` or `---cell` block. */
  | "fence"
  /** `@title` */
  | "mark"
  /** `log`, `endif`, also `@author/module`. */
  | "word"
  /** `$order.total`. What stands in `[ ]` after it comes as pieces of its own. */
  | "name"
  | "number"
  | "text"
  /** `+`, `==`, `(`, `$(` */
  | "sign"
  /** The lines between `think` and `endthink`, as they are. They are words for a model, not steps. */
  | "lines"
  | "strange";

export interface Token {
  kind: TokenKind;
  from: number;
  to: number;
  /** A word in lower case, or the sign itself; else "". */
  word: string;
  /** Where in the list the other half is: `)` for `(`, `endthink` for `think`. -1 when there is none. */
  mate: number;
  /** False for a text or a `---` block whose end is missing. */
  closed: boolean;
}

/** Words of the language, and `endrepeat`, which many take for one. They cannot be the name of a function. */
export const KEYWORDS = new Set(
  ("if then else elseif endif def define enddef set default as import do enddo while endwhile for endfor in return break continue and or not on endon " +
    "emit trigger together endtogether with endwith var const iftrue iffalse into from to by step key think endthink remember endremember unremember " +
    "endunremember ask endask approve endapprove catch endcatch endrepeat").split(" "),
);

/** Blocks whose inside is plain text. */
const PLAIN = new Set(["think", "remember", "unremember"]);

const LETTER = 1;
const DIGIT = 2;
const BLANK = 4;
const KINDS = new Uint8Array(128);
for (let code = 0; code < 128; code++) {
  const letter = String.fromCharCode(code);
  if (/[A-Za-z_]/.test(letter)) KINDS[code] = LETTER;
  else if (/[0-9]/.test(letter)) KINDS[code] = DIGIT;
  else if (letter === " " || letter === "\t" || letter === "\r") KINDS[code] = BLANK;
}
const kindOf = (code: number): number => (code < 128 ? KINDS[code] : 0);
const isWordPart = (code: number): boolean => (kindOf(code) & (LETTER | DIGIT)) !== 0;

const NEWLINE = 10;
const QUOTE = 34;
const HASH = 35;
const DOLLAR = 36;
const APOSTROPHE = 39;
const MINUS = 45;
const DOT = 46;
const SLASH = 47;
const AT = 64;
const BACKSLASH = 92;
const BACKTICK = 96;

const PAIRS = new Set(["==", "!=", "<=", ">=", "&&", "||"]);
const SINGLES = "+-*/%=<>()[]{},.:";

/** Every piece of the script, brackets joined with their other half. */
export function tokensOf(text: string): Token[] {
  let tokens = cut(text, 0, text.length, [], false);
  // The language reads a text without its end up to the end of the script. Then every quote below
  // would open where it should close. So the text that lacks its end is looked for and ends with its line.
  let start = 0;
  for (let round = 0; hasOpenText(tokens) && round < 2; round++) {
    const best = mend(text, tokens, start);
    tokens = best.tokens;
    start = best.at + 1;
    if (best.whole) {
      pair(tokens);
      return tokens;
    }
  }
  if (hasOpenText(tokens)) tokens = cut(text, 0, text.length, [], true); // several lack their end: each ends with its line
  pair(tokens);
  return tokens;
}

/** The pieces of one value, for the reader of values: nothing is mended, `null` when a text has no end. */
export function plainTokens(text: string, from: number, to: number): Token[] | null {
  const tokens = cut(text, from, to, [], false);
  if (hasOpenText(tokens)) return null;
  pair(tokens);
  return tokens;
}

function hasOpenText(tokens: Token[]): boolean {
  const last = tokens[tokens.length - 1];
  return last !== undefined && last.kind === "text" && !last.closed;
}

/**
 * Finds the text that lacks its end. Each text that runs over a line end is tried: it ends with its
 * line, and the rest is read again. The best try is the one after which the fewest texts run over a
 * line end. A few tries are enough, and each of them reads the script once.
 */
function mend(text: string, tokens: Token[], start: number): { tokens: Token[]; at: number; whole: boolean } {
  const tries: number[] = [];
  for (let index = start; index < tokens.length && tries.length < 5; index++) if (runsOver(text, tokens[index])) tries.push(index);
  if (tries[tries.length - 1] !== tokens.length - 1) tries.push(tokens.length - 1);
  let best = { tokens, at: tokens.length - 1, whole: false };
  let least = Infinity;
  for (const at of tries) {
    const end = lineEnd(text, tokens[at].from, text.length);
    // What is joined with a piece behind this text has to find its other half again.
    const next = tokens.slice(0, at).map((token) => (token.mate >= at ? { ...token, mate: -1 } : token));
    next.push({ ...tokens[at], to: trimmed(text, tokens[at].from + 1, end), closed: false });
    cut(text, end, text.length, next, false);
    const whole = at === next.length - 1 || !hasOpenText(next);
    let faults = whole ? 0 : next.length;
    for (const token of next) if (token.kind === "strange" || runsOver(text, token)) faults++;
    if (faults <= least) {
      least = faults;
      best = { tokens: next, at, whole };
    }
    if (faults === 0) break;
  }
  return best;
}

function runsOver(text: string, token: Token): boolean {
  if (token.kind !== "text") return false;
  const line = text.indexOf("\n", token.from);
  return line >= 0 && line < token.to;
}

function lineEnd(text: string, from: number, to: number): number {
  const found = text.indexOf("\n", from);
  return found < 0 || found > to ? to : found;
}

/** The end without the blanks before it. */
function trimmed(text: string, from: number, to: number): number {
  while (to > from && kindOf(text.charCodeAt(to - 1)) === BLANK) to--;
  return to;
}

/** Cuts from `at` on and adds to `tokens`. With `strict` a text always ends with its line. */
function cut(text: string, at: number, to: number, tokens: Token[], strict: boolean): Token[] {
  /** Where the first piece of this line is, or will be. */
  let first = tokens.length;
  while (first > 0 && tokens[first - 1].kind !== "line") first--;
  /** Blocks of plain text that are known to have no end below. */
  const endless = new Set<string>();
  const add = (kind: TokenKind, from: number, end: number, word = "", closed = true) => {
    tokens.push({ kind, from, to: end, word, mate: -1, closed });
    at = end;
  };

  if (at === 0 && text.charCodeAt(0) === 0xfeff) at = 1; // a mark some editors put in front of a file
  while (at < to) {
    const code = text.charCodeAt(at);
    if (kindOf(code) === BLANK) {
      at++;
      continue;
    }
    if (code === NEWLINE) {
      add("line", at, at + 1);
      const head = tokens[first];
      if (head !== undefined && head.kind === "word" && PLAIN.has(head.word) && !endless.has(head.word)) {
        const end = `end${head.word}`;
        if (opensLines(tokens, first, end)) {
          const line = findLine(text, at, to, end);
          if (line < 0) endless.add(head.word);
          else {
            if (line > at) add("lines", at, line);
            while (kindOf(text.charCodeAt(at)) === BLANK) at++;
            tokens[first] = { ...head, mate: tokens.length }; // a new piece: `mend` may still hold the old one in another list
            add("word", at, at + end.length, end);
            continue; // the end word is still on the line of its block
          }
        }
      }
      first = tokens.length;
      continue;
    }
    if (code === HASH) {
      const end = lineEnd(text, at, to);
      add("comment", at, trimmed(text, at, end));
      at = end;
      continue;
    }
    if (code === MINUS && text.charCodeAt(at + 1) === MINUS && text.charCodeAt(at + 2) === MINUS && at + 2 < to) {
      if (first === tokens.length) at = addFence(text, at, to, tokens);
      else add("strange", at, trimmed(text, at, lineEnd(text, at, to))); // in the middle of a line the language drops it
      continue;
    }
    if (kindOf(code) === DIGIT || (code === MINUS && kindOf(text.charCodeAt(at + 1)) === DIGIT && at + 1 < to)) {
      let end = at + 1;
      while (end < to && kindOf(text.charCodeAt(end)) === DIGIT) end++;
      if (text.charCodeAt(end) === DOT && end + 1 < to && kindOf(text.charCodeAt(end + 1)) === DIGIT) {
        end++;
        while (end < to && kindOf(text.charCodeAt(end)) === DIGIT) end++;
      }
      // `1e5` and `1_000`: one number for some, two values for others. It stays one piece, "x" says so.
      const plain = end;
      while (end < to && isWordPart(text.charCodeAt(end))) end++;
      add("number", at, end, end > plain ? "x" : "");
      continue;
    }
    if (code === QUOTE || code === APOSTROPHE || code === BACKTICK) {
      const limit = strict ? lineEnd(text, at, to) : to;
      let end = at + 1;
      while (end < limit && text.charCodeAt(end) !== code) end += text.charCodeAt(end) === BACKSLASH ? 2 : 1;
      if (end < limit) add("text", at, end + 1);
      else {
        add("text", at, strict ? trimmed(text, at + 1, limit) : limit, "", false);
        at = limit;
      }
      continue;
    }
    if (code === DOLLAR) {
      if (text[at + 1] === "(" && at + 1 < to) {
        add("sign", at, at + 2, "$(");
        continue;
      }
      let end = at + 1;
      while (end < to && (isWordPart(text.charCodeAt(end)) || text.charCodeAt(end) === DOT)) end++;
      add("name", at, end);
      continue;
    }
    if (code === AT) {
      let end = at + 1;
      while (end < to && isWordPart(text.charCodeAt(end))) end++;
      // An author can also be a domain or have a "-": `@example.com/x`.
      let author = end;
      while (end > at + 1 && author < to && (isWordPart(text.charCodeAt(author)) || text.charCodeAt(author) === MINUS || text.charCodeAt(author) === DOT)) author++;
      if (author > at + 1 && author + 1 < to && text.charCodeAt(author) === SLASH && kindOf(text.charCodeAt(author + 1)) === LETTER) {
        end = author + 2;
        while (end < to && (isWordPart(text.charCodeAt(end)) || text.charCodeAt(end) === MINUS)) end++;
        add("word", at, end, text.slice(at, end).toLowerCase());
      } else add("mark", at, end);
      continue;
    }
    if (kindOf(code) === LETTER) {
      let end = at + 1;
      while (end < to && isWordPart(text.charCodeAt(end))) end++;
      add("word", at, end, text.slice(at, end).toLowerCase());
      continue;
    }
    if (code === BACKSLASH) {
      let next = at + 1;
      while (next < to && kindOf(text.charCodeAt(next)) === BLANK) next++;
      if (next < to && text.charCodeAt(next) === NEWLINE) {
        at = next + 1;
        continue;
      }
    }
    const two = at + 1 < to ? text.slice(at, at + 2) : "";
    if (PAIRS.has(two)) add("sign", at, at + 2, two);
    else if (SINGLES.includes(text[at])) add("sign", at, at + 1, text[at]);
    else {
      let end = at + 1;
      while (end < to && text.charCodeAt(end) > 127) end++; // one piece for a run of letters of another alphabet
      add("strange", at, end);
    }
  }
  return tokens;
}

/** Whether the line that begins with `think` opens a block: `think.now` and `think = 1` do not. */
function opensLines(tokens: Token[], first: number, end: string): boolean {
  const next = tokens[first + 1];
  if (next.kind === "sign" && ".:=,)]}".includes(next.word)) return false;
  return tokens[tokens.length - 2].word !== end;
}

/** The start of the first line that holds only this word. The language takes no comment beside it. */
function findLine(text: string, at: number, to: number, word: string): number {
  while (at < to) {
    const end = lineEnd(text, at, to);
    let from = at;
    while (from < end && kindOf(text.charCodeAt(from)) === BLANK) from++;
    if ((text.charCodeAt(from) | 32) === 101 && trimmed(text, from, end) - from === word.length && text.slice(from, from + word.length).toLowerCase() === word) return at;
    at = end + 1;
  }
  return -1;
}

/** A `---` line. Two kinds of it open a block of lines that nobody runs. */
function addFence(text: string, from: number, to: number, tokens: Token[]): number {
  let end = lineEnd(text, from, to);
  const head = text.slice(from, trimmed(text, from, end));
  const cell = /^---cell\s+[A-Za-z_]\w*/.exec(head);
  const closing = head === "---" ? "---" : cell && head.endsWith("---") && head.length >= cell[0].length + 3 ? "---end---" : "";
  let closed = closing === "";
  while (!closed && end < to) {
    const start = end + 1;
    end = lineEnd(text, start, to);
    closed = text.slice(start, end).trim() === closing;
  }
  tokens.push({ kind: "fence", from, to: from + text.slice(from, end).trimEnd().length, word: closed ? "---" : closing, mate: -1, closed });
  return end;
}

const HALVES: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
/** Words that begin a line of steps. In a bracket they show that the bracket was never closed. */
const BEGINS = new Set("if elseif for while set return def define on log".split(" "));
const ENDS = new Set("else endif endfor endwhile endrepeat enddo endtogether enddef endon endwith endcatch endask endapprove".split(" "));

/** Joins every bracket with its other half. */
function pair(tokens: Token[]): void {
  const open: number[] = [];
  const count: Record<string, number> = { "(": 0, "[": 0, "{": 0 };
  const kind = (index: number) => (tokens[index].word === "$(" ? "(" : tokens[index].word);
  const drop = () => count[kind(open.pop()!)]--;
  /** The last `think` with an end. A bracket on its line cannot close behind that end. */
  let plain = -1;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.kind === "word" && token.mate >= 0) plain = index;
    if (plain >= 0 && index === tokens[plain].mate) while (open.length > 0 && open[open.length - 1] > plain) drop();
    if (token.kind === "line") {
      if (open.length > 0 && tokens[open[open.length - 1]].word !== "$(" && beginsStep(tokens, index + 1)) {
        while (open.length > 0 && tokens[open[open.length - 1]].word !== "$(") drop();
      }
      continue;
    }
    if (token.kind !== "sign") continue;
    if (token.word === "(" || token.word === "[" || token.word === "{" || token.word === "$(") {
      open.push(index);
      count[kind(index)]++;
      continue;
    }
    const half = HALVES[token.word];
    if (half === undefined || count[half] === 0) continue;
    while (kind(open[open.length - 1]) !== half) drop();
    tokens[open[open.length - 1]].mate = index;
    drop();
  }
}

function beginsStep(tokens: Token[], at: number): boolean {
  const token = tokens[at];
  if (token === undefined || token.kind !== "word") return false;
  const next = tokens[at + 1];
  const alone = next === undefined || next.kind === "line" || next.kind === "comment";
  if (ENDS.has(token.word)) return alone;
  // `{if: 1}` and `[set, log]` are values; `if $a` and `set $b` are steps
  return BEGINS.has(token.word) && !alone && (next.kind === "name" || next.kind === "word" || next.kind === "text");
}
