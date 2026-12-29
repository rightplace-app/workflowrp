/**
 * The empty places in the condition of a block that is not in the script yet.
 *
 * "If [value] is [value]" has two of them, and each is filled in on its own. Until then the condition is kept
 * as a text the language could read, with this sign where a value is missing. It is a letter no keyboard has,
 * and no condition with it in it is ever written into a script: the block waits until none is left.
 */
import { childrenOf } from "./edit-condition.ts";
import { readValue } from "./expr.ts";
import type { Expr } from "./types.ts";
import { STEP_WORDS } from "./words.ts";

const SIGN = "\uE000";
export const GAP = `"${SIGN}"`;
/** What the condition of a new block is: two values to compare. */
export const EMPTY_TEST = `${GAP} == ${GAP}`;

export const isGap = (expr: Expr): boolean => expr.type === "text" && expr.value === SIGN;
export const hasGap = (text: string): boolean => text.includes(GAP);

/** The condition as a person sees it who types all of it at once. */
export const withoutGaps = (text: string): string => (text === EMPTY_TEST ? "" : text.replaceAll(GAP, ""));

/** Where the first value is missing, as a path into the condition; `null` when none is. */
export function firstGap(text: string): number[] | null {
  const find = (expr: Expr, path: number[]): number[] | null => {
    if (isGap(expr)) return path;
    for (const [index, child] of childrenOf(expr).entries()) {
      const inside = find(child, [...path, index]);
      if (inside) return inside;
    }
    return null;
  };
  const whole = hasGap(text) ? readValue(text) : null;
  return whole && find(whole, []);
}

/** Whether a text is a condition on its own: `$count > 0`, `not $paid`, yes. Somebody who types one into the first empty place means all of it. */
export function isWholeTest(text: string): boolean {
  let expr = readValue(text);
  while (expr?.type === "group") expr = expr.inner;
  if (!expr) return false;
  if (expr.type === "binary") return !["+", "-", "*", "/", "%"].includes(expr.op);
  return expr.type === "flag" || expr.type === "not" || (expr.type === "call" && (STEP_WORDS[expr.name]?.sentence.startsWith("*Check*") ?? false));
}
