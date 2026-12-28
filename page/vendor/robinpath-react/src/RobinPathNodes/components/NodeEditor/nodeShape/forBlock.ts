/**
 * Accessors for ForBlock / forLoop nodes.
 *
 * Three legacy aliases for the iterator variable accumulated over time:
 *
 *   variable (canonical — what the parser emits)
 *   varName  (older code)
 *   iteratorName (older code)
 *
 * Get reads any of them; set writes the canonical `variable` and
 * deletes the aliases so a stale value can't shadow the canonical one
 * on a future read.
 */
import { parseVar } from "./varName";
import type { NodeLike } from "./types";

export function getIteratorVar(n: NodeLike): string {
  return parseVar(
    (n.variable as string | undefined) ??
      (n.varName as string | undefined) ??
      (n.iteratorName as string | undefined) ??
      ""
  );
}
export function setIteratorVar(n: NodeLike, bareOrPrefixed: string): void {
  const clean = parseVar(bareOrPrefixed);
  n.variable = clean;
  // Drop the legacy aliases. If we left them, a future read of `n.varName`
  // (in some unmigrated consumer) could shadow our canonical write.
  delete n.varName;
  delete n.iteratorName;
}
