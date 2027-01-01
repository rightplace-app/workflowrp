/**
 * The values a workflow asks for before it runs, as its script declares them:
 *
 *   @type string $email "Email" "" {required: true, placeholder: "name@example.com", help: "Who gets it"}
 *
 * the kind, the name, then the label, the value it has when nobody fills one in, and more in `{ }`. This is the form
 * of RobinPath's own run form. For the language such a line does nothing: what is filled in is there as `$email`.
 */
import { readValue, unquoted } from "./expr.ts";
import { tokensOf } from "./tokens.ts";
import type { Expr, Span } from "./types.ts";

export interface Ask {
  span: Span;
  /** Without "$". */
  name: string;
  /** As written, in lower case: `string`, `number`, `bool`, `select`, … */
  kind: string;
  label: string;
  isRequired: boolean;
  /** What it is when nobody fills it in; `undefined` when the line says nothing of it. */
  initial: unknown;
  choices: readonly string[];
  help: string;
  placeholder: string;
  min: number | null;
  max: number | null;
}

/** The name of such a line. */
export const ASK = "type";

/** What a written value says. `undefined`: it is none that can be known without running it. */
function plainOf(expr: Expr | null): unknown {
  switch (expr?.type) {
    case "text": case "number": case "flag": return expr.value;
    case "empty": return null;
    case "group": return plainOf(expr.inner);
    case "minus": {
      const value = plainOf(expr.value);
      return typeof value === "number" ? -value : undefined;
    }
    case "list": {
      const items = expr.items.map(plainOf);
      return items.includes(undefined) ? undefined : items;
    }
    case "object": return Object.fromEntries(expr.entries.map(({ key, value }) => [key, plainOf(value)]).filter(([, value]) => value !== undefined));
    default: return undefined;
  }
}

/** `args`: what stands behind `@type`. `null` when it declares nothing, such as `@type "string"` of older scripts. */
export function readAsk(args: string, span: Span): Ask | null {
  const tokens = tokensOf(args).filter((token) => token.kind !== "line" && token.kind !== "comment");
  const textOf = (at: number) => args.slice(tokens[at].from, tokens[at].to);
  if (tokens[0]?.kind !== "word" || tokens[1]?.kind !== "name" || !/^\$[A-Za-z_]\w*$/.test(textOf(1))) return null;
  const name = textOf(1).slice(1);
  let label = name;
  let at = 2;
  if (tokens[at]?.kind === "text") label = unquoted(args, tokens[at++]).trim() || name;
  let initial: unknown;
  let more: Record<string, unknown> = {};
  while (at < tokens.length) {
    const { word, from } = tokens[at];
    let last = at;
    if (word === "{" || word === "[") for (let deep = 0; last < tokens.length; last++) {
      if (tokens[last].word === "{" || tokens[last].word === "[") deep++;
      else if ((tokens[last].word === "}" || tokens[last].word === "]") && --deep === 0) break;
    } else if (word === "-") last++;
    if (last >= tokens.length) break;
    const value = tokens[at].kind === "word" && !["true", "false", "null"].includes(word) ? textOf(at) : plainOf(readValue(args.slice(from, tokens[last].to)));
    // The last `{ }` says more of the field. One before it is the value of a field for JSON.
    if (word === "{" && last === tokens.length - 1) more = (value ?? {}) as Record<string, unknown>;
    else if (initial === undefined) initial = value === null ? undefined : value;
    at = last + 1;
  }
  const said = (key: string) => (typeof more[key] === "string" ? (more[key] as string) : "");
  const limit = (key: string) => (typeof more[key] === "number" ? (more[key] as number) : null);
  return {
    span, name, kind: tokens[0].word, label, initial, isRequired: more.required === true, help: said("help") || said("description"), placeholder: said("placeholder"),
    choices: Array.isArray(more.choices) ? more.choices.filter((one) => one !== null && typeof one !== "object").map(String) : [], min: limit("min"), max: limit("max"),
  };
}
