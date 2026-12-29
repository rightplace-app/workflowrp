/**
 * The kind of a value: what it is now, and the same value as another kind. A kind changes only when a
 * person asks for it, never while one types.
 */
import { asText, guess, mistakeIn, whyNot } from "../../model/edit.ts";
import type { ValueKind } from "../../model/edit.ts";
import { readValue } from "../../model/read.ts";
import type { Expr, Span } from "../../model/types.ts";
import { shown } from "../../state/values.ts";

export const KIND_NAMES: Record<ValueKind, string> = { text: "Text", number: "Number", flag: "Yes or no", name: "Name", list: "List", object: "Object", formula: "Formula", empty: "Nothing" };

/** In the order of the menu. */
export const KINDS: readonly ValueKind[] = ["text", "number", "flag", "name", "list", "object", "formula"];

const isNumber = (expr: Expr): boolean => expr.type === "number" || (expr.type === "minus" && expr.value.type === "number");

/** What a value is, as it stands in the script; `null` for an empty place. */
export function kindOf(text: string): ValueKind | null {
  if (text.trim() === "") return null;
  const expr = readValue(text);
  if (!expr) return "formula";
  if (isNumber(expr)) return "number";
  return expr.type === "text" || expr.type === "flag" || expr.type === "name" || expr.type === "list" || expr.type === "object" || expr.type === "empty" ? expr.type : "formula";
}

/**
 * What was meant with something that could not be saved, for the sign beside it: the old value has another
 * kind, perhaps. `why`: what one was told about it.
 */
export function kindOfTyped(typed: string, why: string): ValueKind | null {
  const raw = typed.trim();
  if (raw === "") return null;
  if (/^-?[\d.,\s]*$/.test(raw)) return "number";
  if (/^\$\S*$/.test(raw) && !/[()+*/<>=!%&|-]/.test(raw)) return "name";
  if (mistakeIn(raw)?.why !== why) return guess(raw)[0].kind;
  return raw[0] === "[" ? "list" : raw[0] === "{" ? "object" : /["'`]/.test(raw[0]) ? "text" : "formula";
}

/** The letters of it that one is told about: the bracket that is not closed. `null` when it is about all of it. */
export function markIn(typed: string, why: string): Span | null {
  const mistake = mistakeIn(typed);
  return mistake?.why === why ? mistake.at : null;
}

/** What a kind begins with when the value there can not become one. */
const START: Partial<Record<ValueKind, string>> = { text: '""', number: "0", flag: "true", list: "[]", object: "{}" };

export interface Turned {
  /** What is written at once; `null` when there is something to choose first. */
  text: string | null;
  /** What then stands in the field to go on from; `null` for what is written there. */
  type: string | null;
}

/**
 * The value as another kind. What is there goes along wherever it can: a number becomes a text with the
 * same digits, anything becomes the first item of a list. `typed` is what stands in the field.
 */
export function turned(text: string, typed: string, kind: ValueKind): Turned {
  const now = text.trim();
  const expr = now === "" ? null : readValue(now);
  const raw = typed.trim();
  if (kind === kindOf(now)) {
    // The kind it has already: nothing is changed but what was typed.
    if (expr?.type === "text") return { text: asText(typed, expr.quote), type: null };
    const isFlag = kind === "flag" && /^(?:yes|no)$/i.test(raw);
    return { text: isFlag ? String(/^yes$/i.test(raw)) : kindOf(raw) === kind && whyNot(raw) === null ? raw : now, type: null };
  }
  switch (kind) {
    case "text": return { text: now === "" && raw === "" ? START.text! : asText(typed), type: null };
    case "number": return { text: /^-?\d+(?:\.\d+)?$/.test(raw) ? raw : START.number!, type: null };
    case "flag": return { text: /^(?:no|false|0)$/i.test(raw) ? "false" : START.flag!, type: null };
    case "list": return { text: expr === null || expr.type === "empty" ? START.list! : `[${now}]`, type: null };
    case "object": return { text: expr === null || expr.type === "empty" ? START.object! : `{value: ${now}}`, type: null };
    // Which name, only the person knows.
    case "name": return { text: null, type: "$" };
    // A text stays a text, whatever is typed into it. So a calculation begins with a number.
    default: return expr?.type === "text" ? { text: START.number!, type: null } : { text: null, type: now };
  }
}

/** What stands in the field: a text without its quotes. */
export const shownText = (text: string): string => shown({ text, plain: false });

/** The brackets that are still open at the end: `$a * (1 + 2` wants ")". "" when that is not what is missing. */
export function closing(typed: string): string {
  if (readValue(typed)) return "";
  const HALVES: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const open: string[] = [];
  let quote = "";
  for (let at = 0; at < typed.length; at++) {
    const letter = typed[at];
    if (quote) {
      if (letter === "\\") at++;
      else if (letter === quote) quote = "";
    } else if (letter === '"' || letter === "'" || letter === "`") quote = letter;
    else if (HALVES[letter]) open.push(HALVES[letter]);
    else if (letter === open.at(-1)) open.pop();
  }
  const end = quote + open.reverse().join("");
  return end !== "" && readValue(typed + end) ? end : "";
}
