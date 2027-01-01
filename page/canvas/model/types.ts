/**
 * What the canvas knows about a script.
 *
 * The script text is the only truth. The reader (`read.ts`) turns it into parts, lists and steps, and
 * every one of them knows the exact range of text it came from. An edit (`edit.ts`) is a replacement of
 * such a range; nothing is ever printed again from a tree. So whatever the canvas does not understand
 * is still there afterwards, letter for letter.
 */

import type { Ask } from "./asks.ts";

/** A range of the script, in string positions; `to` is not part of it. */
export interface Span { from: number; to: number }

/* ------------------------------------------------------------------ values */

/** One value as it is written. Brackets a person wrote are kept as `group`. */
export type Expr =
  | { type: "name"; span: Span; /** With "$", without the path: `$order`. Only "$" is the last value. */ name: string; /** `.status`, `[0].total`, or "". */ path: string }
  | { type: "text"; span: Span; /** Without quotes, escapes resolved. */ value: string; quote: '"' | "'" | "`" }
  | { type: "number"; span: Span; value: number }
  | { type: "flag"; span: Span; value: boolean }
  | { type: "empty"; span: Span }
  | { type: "list"; span: Span; items: Expr[] }
  | { type: "object"; span: Span; entries: { key: string; keySpan: Span; value: Expr }[] }
  | { type: "binary"; span: Span; /** `&&` and `||` read as "and" and "or"; `opSpan` keeps the writing. */ op: BinaryOp; opSpan: Span; left: Expr; right: Expr }
  | { type: "not" | "minus"; span: Span; value: Expr }
  | { type: "group"; span: Span; inner: Expr }
  | { type: "call"; span: Span; /** `math.add`, `makeInvoice`. */ name: string; args: Expr[]; brackets: boolean }
  /** `$( … )`: a small script that gives a value. */
  | { type: "run"; span: Span }
  /** Written, but not understood. Shown as it is, edited as text only. */
  | { type: "code"; span: Span };

export type BinaryOp = "and" | "or" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "+" | "-" | "*" | "/" | "%";

/** A place in a statement that holds one value. */
export interface Slot {
  /**
   * What it is, and the same after every re-read as long as the statement keeps its form:
   *
   * | Kind | Keys |
   * |---|---|
   * | call | `arg:0`, `arg:1`, … and `named:<name>` for `url=…` |
   * | set | `value`, `fallback` |
   * | for | `list` · count: `from`, `to`, `by` |
   * | while | `cond` · repeat: `times` · if: the `cond` of each way |
   * | return, value | `value` |
   * | emit | `event`, then `arg:0`, … |
   * | ask | `question`, `agent`, `as`, `like` · approve: `question`, `detail`, `choose` |
   * | think | `text` (the lines), `model`, `memory`, … · remember, forget: `key`, `text` |
   * | import | `path`, `alias` |
   */
  key: string;
  span: Span;
  expr: Expr;
}

/** A name that a statement makes: `into $tax`, `$tax = …`, `for $order`, `catch $e`. */
export interface NameRef { span: Span; name: string; path: string }

/* ------------------------------------------------------------------- steps */

export type StepKind =
  | "call" | "set"
  | "if" | "for" | "count" | "while" | "repeat" | "group" | "try" | "together"
  | "return" | "break" | "continue"
  | "emit" | "ask" | "approve" | "think" | "remember" | "forget" | "import"
  /** A bare value on a line of its own. */
  | "value"
  /** Anything the reader does not understand. It is shown as text and moved as a whole. */
  | "code";

/** A comment that touches a step or a part: directly above it, with no empty line between. */
export interface Note { span: Span; /** Without "# ", lines joined with "\n". */ text: string }

/** One `@name …` line above a step. `@title`, `@desc`, `@disabled` have a meaning here; the others are kept. */
export interface Mark { span: Span; name: string; /** What stands after the name, as written. */ args: string; /** The first argument when it is a text. */ text: string | null }

export interface Step {
  type: "step";
  /** Lasts as long as the step does: over edits, moves and changes made elsewhere. See `identity.ts`. */
  id: string;
  kind: StepKind;
  /** The lines of the step, whole: its note, its `@` lines, the statement to its last line, the line break after it. */
  lines: Span;
  /** The statement alone, from its first letter to its last; a block to the end of `endif`. */
  text: Span;
  /** The first line of the statement, without the comment at its end. For a step that is no block it is all of it. */
  head: Span;
  note: Note | null;
  marks: Mark[];
  /** A comment at the end of the head line, `# …`. */
  tail: Span | null;
  /** The word that says what it is: `log`, `math.add`, `if`, `set`. For `$x = 5` the `=`. */
  word: Span;
  /** `math.add`, `makeInvoice` for a call; else the word in lower case. */
  name: string;
  /**
   * How it is written, where the language has more than one way:
   * set: `set`, `assign` (`$x = 5`), `default`, `const`, `var` · call: `command`, `brackets` ·
   * emit: `emit`, `trigger` · if: `block`, `inline` (`if … then …`), `iftrue`, `iffalse` ·
   * repeat: `with` (`repeat 3 with … endwith`), `endrepeat` (many write it, but the language does not
   * know it; `mendRepeat` in `edit-blocks.ts` writes it the right way) · try: `do`, `head`, `catch` ·
   * code: `asks` (only `@type` lines, which belong to the workflow and to no step).
   */
  form: string;
  slots: Slot[];
  /** The name its result gets: `into $x`, or the left side of `$x = math.add(…)`. For `set` the name it sets. */
  result: NameRef | null;
  /** Names a block makes for its inside: `for $order`, `key $i`. */
  makes: NameRef[];
  ways: Way[];
  /** `endif`, `endfor`, …; null for a step that is no block. */
  end: Span | null;
}

/** One way through a block. A loop or a group has one, `if` has one for each condition. */
export interface Way {
  id: string;
  kind: "then" | "elseif" | "else" | "body" | "try" | "catch" | "lane";
  /** The way with its head and its steps. */
  lines: Span;
  /** The line that opens it. For the first way that is the head of the block. */
  head: Span;
  cond: Slot | null;
  /** `catch $e`, `do $a`, `with $item`. */
  makes: NameRef[];
  /** A lane of `together` can give a value back: `do into $tax`. */
  result: NameRef | null;
  note: Note | null;
  marks: Mark[];
  /** `then log "x"` on the line of the head: the list has one step and no line of its own. */
  inline: boolean;
  list: List;
}

/** Steps that follow each other. */
export interface List {
  id: string;
  items: Item[];
  /** From the start of the first line inside to the start of the line that closes it. Empty when nothing is inside. */
  inside: Span;
  /** The white space its lines begin with; for an empty list, what they should begin with. */
  indent: string;
}

export type Item = Step | Section | Definition;

/** A comment with an empty line after it (or with nothing after it): a heading in the list. */
export interface Section { type: "section"; id: string; lines: Span; text: string }

/** Where a function or an event stands in main. It is not a step: it only says that the part exists. */
export interface Definition { type: "definition"; id: string; part: string; lines: Span }

/* ------------------------------------------------------------------- parts */

export interface Part {
  /** `main`, or as long-lived as a step's. */
  id: string;
  kind: "main" | "def" | "on";
  /** `makeInvoice`, `orders.invoiced`; "main" for main. */
  name: string;
  nameSpan: Span | null;
  /** What a function gets. */
  params: NameRef[];
  lines: Span;
  head: Span | null;
  note: Note | null;
  marks: Mark[];
  list: List;
}

export interface Problem {
  /** 1 for the first line. */
  line: number;
  span: Span;
  /** One plain sentence: "The \"for\" of line 12 is never closed: endfor is missing." */
  text: string;
  /** With `true` the structure of the script is not certain: nothing may be edited on the canvas. */
  locks: boolean;
  /** `endfor`, when that one word is all that is missing. */
  end?: string;
}

export interface Script {
  text: string;
  /** Main first, then functions and events as they stand in the script. */
  parts: Part[];
  problems: Problem[];
  eol: "\n" | "\r\n";
  /** One step of indentation, as this script uses it. */
  unit: string;
  /** What main asks for before it runs, by its `@type` lines; of a name that is there twice the first. */
  asks: readonly Ask[];
}

/* ------------------------------------------------------------------- edits */

/** Where something can stand: in this list, before the item at this position; `items.length` is the end. */
export interface Place {
  list: string;
  at: number;
  /** Of several unfinished steps that wait at this position: directly above this one, and not below all of them. Only the editor knows these; for an edit of the script it means nothing. */
  before?: string;
}

/** One replacement of text. The positions are those of the text before the edit. */
export interface Splice { span: Span; text: string }

export type Edit =
  | {
      ok: true;
      /** The new script. */
      text: string;
      /** In the order of the text, not overlapping. */
      splices: Splice[];
      /** For the undo entry and the footer: "Value of Log changed". */
      label: string;
      /**
       * Steps that stand somewhere else now: where the lines of the step began, where they begin now.
       * With it `follow` (identity.ts) keeps the identity of what was cut and put back in one edit.
       */
      moved: { from: number; to: number }[];
      /** Where the new steps begin, for the selection. */
      made: number[];
      /**
       * After a name was changed or taken away: the old one, and the ids of the steps that still read it.
       * Not there when nobody does. `renameName` gives the new name to them, too.
       */
      left?: { name: string; steps: string[] };
      /** One more sentence for the footer, when something else came of it than one may think. */
      hint?: string;
    }
  /** Nothing is written, and the person reads why. */
  | { ok: false; why: string };
