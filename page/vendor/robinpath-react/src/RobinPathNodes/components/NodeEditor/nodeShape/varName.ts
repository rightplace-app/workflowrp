/**
 * Helpers for the DSL's `$variable` convention.
 *
 * AST stores bare names (`hello`); DSL syntax prefixes with `$` (`$hello`).
 * Every editor that surfaces a variable field should display the value
 * with `$` so it matches the script the user sees, and strip on commit
 * so the canonical stored form stays bare. Lifting these into one
 * module means a new variable-bearing editor (or a new node type)
 * doesn't have to reinvent the rule.
 */

/** Add the `$` prefix for display. Idempotent: `displayVar("$x") === "$x"`. */
export function displayVar(bareOrPrefixed: string): string {
  if (!bareOrPrefixed) return "";
  return bareOrPrefixed.startsWith("$") ? bareOrPrefixed : "$" + bareOrPrefixed;
}

/** Strip leading `$` (any number of them) + whitespace for storage. */
export function parseVar(input: string): string {
  return input.trim().replace(/^\$+/, "");
}
