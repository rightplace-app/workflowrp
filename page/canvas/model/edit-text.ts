/**
 * From what a person types to what the script writes: texts in quotes, what typed letters can stand
 * for, names, and why something is no value.
 */
import { childrenOf } from "./edit-condition.ts";
import { readValue } from "./expr.ts";
import { stopsOf } from "./runner.ts";
import { KEYWORDS, plainTokens, tokensOf } from "./tokens.ts";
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

/**
 * A typed value as it is written into the script: without blanks around it, and on one line where the
 * language wants that. A list, an object and a text keep their lines, round brackets can not have any.
 */
export function asWritten(typed: string): string {
  const text = typed.trim();
  const tokens = text.includes("\n") ? plainTokens(text, 0, text.length) : null;
  if (!tokens || tokens.some((token) => token.kind === "comment")) return text;
  /** For each open bracket whether lines may stand in it. */
  const open: boolean[] = [];
  let out = "";
  let at = 0;
  tokens.forEach((token, index) => {
    const before = tokens[index - 1];
    if (token.kind === "sign" && "([{$(".includes(token.word)) open.push(token.word === "{" || (token.word === "[" && !(before && before.to === token.from && (["name", "text"].includes(before.kind) || ")]".includes(before.word)))));
    else if (token.kind === "sign" && ")]}".includes(token.word)) open.pop();
    if (token.kind !== "line" || open.length === 0 || before.kind === "line") return;
    const next = tokens.slice(index).find((one) => one.kind !== "line")!;
    const [opens, ends] = [before.kind === "sign" && "([{$(,:".includes(before.word), next.kind === "sign" && ")]},".includes(next.word)];
    if (open.at(-1) && (opens || ends)) return;
    out += text.slice(at, before.to) + ((opens && !",:".includes(before.word)) || ends ? "" : " ");
    at = next.from;
  });
  return out + text.slice(at);
}

export type ValueKind = "text" | "number" | "name" | "flag" | "empty" | "list" | "object" | "formula";
export interface Guess { kind: ValueKind; /** As it would stand in the script. */ text: string }

/** What typed letters can stand for, the best first. It is always also a text, so nothing typed is ever useless. */
export function guess(typed: string): Guess[] {
  const raw = asWritten(typed);
  const expr = readValue(raw);
  if (expr?.type === "text") return [{ kind: "text", text: raw }, { kind: "text", text: asText(typed) }];
  const text: Guess = { kind: "text", text: asText(typed) };
  // A word without quotes would call a function of that name: `[draft]` is what a person calls a text.
  if (!expr || hasWord(expr) || whyNot(raw) !== null) return [text];
  switch (expr.type) {
    case "number": {
      const digits = raw.replace(/^-|\./g, "");
      // A telephone number, the number of an account: as a number it would lose letters.
      if (digits.length > 15 && !raw.includes(".")) return [text];
      return digits.length > 16 || /^-?0\d/.test(raw) ? [text, { kind: "number", text: raw }] : [{ kind: "number", text: raw }, text];
    }
    case "name":
      return /^\$\d/.test(raw) ? [text, { kind: "name", text: raw }] : [{ kind: "name", text: raw }, text]; // `$100` is an amount
    case "flag": case "list": case "object":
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
  const text = asWritten(typed);
  if (text === "") return "A value is missing here.";
  if (readValue(text)) {
    const twice = tokensOf(text).find((token) => token.kind === "number" && token.word !== "");
    if (twice) return `"${text.slice(twice.from, twice.to)}" is a number and a word behind it for the language. Write the number in digits, or put quotes around it.`;
    return stopsOf(`$x = ${text}`)[0]?.why ?? null;
  }
  const tokens = tokensOf(text);
  const closing = new Set(tokens.map((token) => token.mate));
  for (const [index, token] of tokens.entries()) {
    const letters = text.slice(token.from, token.to);
    if (token.kind === "text" && !token.closed) return `The text is never closed: its last ${text[token.from]} is missing.`;
    if (token.kind === "comment") return `"#" begins a comment, so what follows it is not a part of the value. ${QUOTES}`;
    if (token.kind === "strange" || token.kind === "fence" || token.kind === "mark") return `"${letters}" can not stand in a value. ${QUOTES}`;
    if (token.kind !== "sign") continue;
    if (HALVES[token.word] && token.mate < 0) {
      const next = tokens[index + 1];
      return `The bracket ${next ? `before "${text.slice(next.from, next.to)}"` : "at the end"} is not closed.`;
    }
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
