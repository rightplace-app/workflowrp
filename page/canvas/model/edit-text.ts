/**
 * From what a person types to what the script writes: texts in quotes, what typed letters can stand
 * for, names, and why something is no value.
 */
import { childrenOf } from "./edit-condition.ts";
import { readValue } from "./expr.ts";
import { KEYWORDS, tokensOf } from "./tokens.ts";
import type { Expr } from "./types.ts";

const ESCAPES: Record<string, string> = { "\n": "\\n", "\r": "\\r", "\t": "\\t" };

/**
 * A text as the script writes it. The language knows `\n`, `\r`, `\t`, `\\` and the quote itself, and
 * nothing else. In a text between backticks `$name` is filled in, so there `\$` stays as it is written,
 * and line breaks may stand in it as they are.
 */
export function asText(value: string, quote: '"' | "'" | "`" = '"'): string {
  if (quote === "`") return `\`${value.replace(/\\(?![$()])/g, "\\\\").replace(/`/g, "\\`")}\``;
  return quote + value.replace(/[\\\n\r\t"']/g, (letter) => ESCAPES[letter] ?? (letter === "\\" || letter === quote ? `\\${letter}` : letter)) + quote;
}

export type ValueKind = "text" | "number" | "name" | "flag" | "empty" | "list" | "object" | "formula";
export interface Guess { kind: ValueKind; /** As it would stand in the script. */ text: string }

/** What typed letters can stand for, the best first. It is always also a text, so nothing typed is ever useless. */
export function guess(typed: string): Guess[] {
  const raw = typed.trim();
  const expr = readValue(raw);
  if (expr?.type === "text") return [{ kind: "text", text: raw }, { kind: "text", text: asText(typed) }];
  const text: Guess = { kind: "text", text: asText(typed) };
  // A word without quotes would call a function of that name: `[draft]` is what a person calls a text.
  if (!expr || hasWord(expr)) return [text];
  switch (expr.type) {
    case "number": case "name": case "flag": case "list": case "object":
      return [{ kind: expr.type, text: raw }, text];
    case "empty":
      return [text, { kind: "empty", text: raw }];
    case "code":
      return [text, { kind: "formula", text: raw }];
    case "binary": case "group": case "not": case "minus":
      // `10/2` and `1 + 1` may be meant as they are; with a name in it, it is a formula.
      return hasName(expr) ? [{ kind: "formula", text: raw }, text] : [text, { kind: "formula", text: raw }];
    default:
      return [{ kind: "formula", text: raw }, text];
  }
}

const hasWord = (expr: Expr): boolean => (expr.type === "call" && !expr.brackets) || childrenOf(expr).some(hasWord);
const hasName = (expr: Expr): boolean => expr.type === "name" || expr.type === "call" || expr.type === "run" || childrenOf(expr).some(hasName);

/* ------------------------------------------------------------------- names */

export const BAD_NAME = "A name begins with a letter and has only letters, digits and _ in it, no spaces.";

/** `$total` for `total` and `$total`; `null` when it can not be a name. With `path` also `$order.total`. */
export function asName(typed: string, path = false): string | null {
  const name = typed.trim().replace(/^\$?/, "$");
  if (/^\$[A-Za-z_]\w*$/.test(name)) return name;
  if (!path || !/^\$[A-Za-z_]\w*[.[]/.test(name)) return null;
  return readValue(name)?.type === "name" ? name : null;
}

/** Whether it can be the name of a function, or of an event without quotes. */
export const isPlainName = (name: string): boolean => /^[A-Za-z_]\w*$/.test(name) && !KEYWORDS.has(name.toLowerCase());

/* --------------------------------------------------------------- what's wrong */

const SIGNS = new Set(["+", "-", "*", "/", "%", "==", "!=", "<", "<=", ">", ">=", "&&", "||"]);
const HALVES: Record<string, string> = { "(": ")", "$(": ")", "[": "]", "{": "}" };
const QUOTES = "A text needs quotes around it.";

/** Why this is not one value, in one sentence; `null` when it is one. */
export function whyNot(typed: string): string | null {
  const text = typed.trim();
  if (text === "") return "A value is missing here.";
  if (readValue(text)) return null;
  const tokens = tokensOf(text);
  const closing = new Set(tokens.map((token) => token.mate));
  for (const [index, token] of tokens.entries()) {
    const letters = text.slice(token.from, token.to);
    if (token.kind === "text" && !token.closed) return `The text is never closed: its last ${text[token.from]} is missing.`;
    if (token.kind === "comment") return `"#" begins a comment, so what follows it is not a part of the value. ${QUOTES}`;
    if (token.kind === "strange" || token.kind === "fence" || token.kind === "mark") return `"${letters}" can not stand in a value. ${QUOTES}`;
    if (token.kind !== "sign") continue;
    if (HALVES[token.word] && token.mate < 0) return `The bracket "${token.word}" is never closed: "${HALVES[token.word]}" is missing.`;
    if (")]}".includes(token.word) && !closing.has(index)) return `Nothing opens the bracket "${token.word}".`;
  }
  const isSign = (index: number) => {
    const token = tokens[index];
    return (token.kind === "sign" && SIGNS.has(token.word)) || (token.kind === "word" && ["and", "or", "not"].includes(token.word));
  };
  const written = (index: number) => text.slice(tokens[index].from, tokens[index].to);
  if (isSign(tokens.length - 1)) return `Something is missing behind "${written(tokens.length - 1)}".`;
  if (isSign(0) && !["-", "not"].includes(tokens[0].word)) return `Something is missing before "${written(0)}".`;
  const twice = tokens.findIndex((_, index) => index > 0 && isSign(index - 1) && isSign(index) && !["-", "not"].includes(tokens[index].word));
  if (twice > 0) return `Something is missing between "${written(twice - 1)}" and "${written(twice)}".`;
  const word = tokens.find((token) => token.kind === "word" && KEYWORDS.has(token.word) && !["and", "or", "not"].includes(token.word));
  if (word) return `"${text.slice(word.from, word.to)}" is a word of the language. ${QUOTES}`;
  return `This is not one value. ${QUOTES}`;
}
