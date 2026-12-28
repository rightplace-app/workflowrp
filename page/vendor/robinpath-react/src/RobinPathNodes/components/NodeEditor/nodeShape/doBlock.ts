/**
 * Accessors for DoBlock nodes.
 *
 * DoBlock has the same `into` shape divergence as ThinkBlock, but the
 * legacy code wrote `{ name }` rather than `{ targetName }`. We accept
 * both on read and canonicalize to `{ targetName }` on write so the
 * two block types stay structurally aligned and the editor can use one
 * VariableInput primitive for both.
 */
import { parseVar } from "./varName";
import type { NodeLike } from "./types";

interface IntoShape {
  targetName?: string;
  name?: string;
  value?: string;
}

export function getInto(n: NodeLike): string {
  const v = n.into;
  if (!v) return "";
  if (typeof v === "string") return parseVar(v);
  const obj = v as IntoShape;
  return parseVar(obj.targetName ?? obj.name ?? obj.value ?? "");
}
export function setInto(n: NodeLike, bareOrPrefixed: string): void {
  const clean = parseVar(bareOrPrefixed);
  if (!clean) {
    n.into = null;
    return;
  }
  // Canonicalize to { targetName } even though DoBlock historically
  // used { name }. The emitter reads either; consolidating on the
  // ThinkBlock-canonical shape eliminates the divergence.
  n.into = { targetName: clean };
}

// ─── catch variable ─────────────────────────────────────────────────

export function getCatchVar(n: NodeLike): string {
  return parseVar((n.catchVar as string | undefined) ?? "");
}
export function setCatchVar(n: NodeLike, bareOrPrefixed: string): void {
  const clean = parseVar(bareOrPrefixed);
  n.catchVar = clean === "" ? null : clean;
}
