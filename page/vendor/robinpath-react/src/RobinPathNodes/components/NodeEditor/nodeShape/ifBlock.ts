/**
 * Accessors for IfBlock nodes.
 *
 * IfBlock has two divergent surfaces:
 *
 *   - `condition` vs older `conditionExpr` (string or `{ type, code }` shape)
 *   - `elseBranch` vs older `elseBody`; `elseifBranches` vs `elseIfBranches`
 *
 * The current SimpleNodeEditors IfBlock code already canonicalizes
 * (deletes the legacy aliases on write) at line 423-455. This module
 * hoists that policy out of the editor so future readers of the AST
 * (smoke tests, other editors, alternate hosts) can route through the
 * same funnel.
 */
import type { NodeLike } from "./types";

/** A condition is either a free-text string (legacy) or a subexpr object. */
export type ConditionSpec =
  | string
  | { type: "subexpr"; code: string }
  | { type: string; [k: string]: unknown };

export function getCondition(n: NodeLike): string {
  const c = n.condition ?? n.conditionExpr;
  if (!c) return "";
  if (typeof c === "string") return c;
  if (typeof c === "object" && c !== null && "code" in c && typeof (c as { code: unknown }).code === "string") {
    return (c as { code: string }).code;
  }
  return "";
}
export function setCondition(n: NodeLike, code: string): void {
  const trimmed = code.trim();
  if (trimmed === "") {
    n.condition = null;
  } else {
    n.condition = { type: "subexpr", code: trimmed };
  }
  // Drop the legacy alias so it can't shadow on read.
  delete n.conditionExpr;
}
