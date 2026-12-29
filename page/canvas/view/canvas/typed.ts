/**
 * What a card says while one types in the panel: for each word of the value what will stand there when
 * one leaves the field. There is one draft, so the card must not go on saying the old value.
 */
import { childrenOf } from "../../model/edit.ts";
import { readValue } from "../../model/read.ts";
import type { Atom } from "../../model/sentence.ts";
import type { Expr } from "../../model/types.ts";
import type { ValueAt } from "../../state/types.ts";
import type { Preview } from "../../state/typing.ts";
import { shown } from "../../state/values.ts";

const pathOf = ({ path = [] }: Pick<Atom, "path">): readonly number[] => path;
const isIn = (path: readonly number[], outer: readonly number[]): boolean => outer.every((index, place) => path[place] === index);

/** What stands at this place of a value; `null` when it has no such place. */
function partOf(whole: string, path: readonly number[]): string | null {
  if (path.length === 0) return whole;
  let expr: Expr | null | undefined = readValue(whole);
  for (const index of path) expr = expr ? childrenOf(expr)[index] : null;
  return expr ? whole.slice(expr.span.from, expr.span.to) : null;
}

/**
 * The words that say something else now, with their new text; `null` hides a word whose place the one
 * before it has taken. `words` are those of one step in reading order, `was` is the whole value as the
 * script has it.
 */
export function typedIn<W extends Atom>(words: readonly W[], at: ValueAt, { text, whole }: Preview, was: string): Map<W, string | null> {
  const said = new Map<W, string | null>();
  const own = words.filter((word) => word.key === at.key);
  if (own.length === 0) return said;
  const typed = at.path ?? [];
  // The value itself, and a word that stands for more than it: "[1, 2, 3]" while its second item is typed.
  const around = own.filter((word) => isIn(typed, pathOf(word)));
  if (around.length > 0) {
    around.forEach((word, index) => {
      // A title goes over several lines, and each of them is a word.
      const next = pathOf(word).length === typed.length ? text : partOf(whole, pathOf(word));
      if (next !== null) said.set(word, index === 0 ? next : null);
    });
    return said;
  }
  // The whole value is typed, and the sentence says it in parts: "from 1 to 10", "$a is more than 1".
  const parts = own.filter((word) => isIn(pathOf(word), typed));
  if (parts.length === 0) return said;
  if (parts.every((word) => isAlike(was, whole, pathOf(word)))) {
    for (const word of parts) {
      const next = partOf(whole, pathOf(word));
      if (next !== partOf(was, pathOf(word))) said.set(word, next);
    }
    return said;
  }
  // Another sentence altogether. It is said in one piece where the first part stands, with all that belongs to it.
  const from = words.indexOf(parts[0]);
  let to = words.indexOf(parts[parts.length - 1]) + 1;
  while (to < words.length && words[to].key === undefined && words[to].t !== "b") to++;
  words.slice(from, to).forEach((word, index) => said.set(word, index === 0 ? whole : null));
  return said;
}

/** Whether the words around the value at this place are the right ones for both: the same sign, the same number of values. */
function isAlike(a: string, b: string, path: readonly number[]): boolean {
  let [one, other]: (Expr | null | undefined)[] = [readValue(a), readValue(b)];
  for (const index of path) {
    if (!one || !other || frameOf(one) !== frameOf(other)) return false;
    [one, other] = [childrenOf(one)[index], childrenOf(other)[index]];
  }
  return Boolean(one && other);
}
const frameOf = (expr: Expr): string => [expr.type, expr.type === "binary" ? expr.op : expr.type === "call" ? expr.name : "", childrenOf(expr).length].join(" ");

/** The box with long text in it: a calculation, what the model is told. `null` when it is not what one types. */
export function typedBody(body: string, at: ValueAt, { whole }: Preview, was: string): string | null {
  const says = (text: string) => shown({ text, plain: at.key === "text" && readValue(text)?.type !== "text" });
  return (at.key === "text" || at.key === "value") && (body === was || body === says(was)) ? says(whole) : null;
}
