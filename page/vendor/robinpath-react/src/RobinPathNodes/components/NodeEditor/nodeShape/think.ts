/**
 * Accessors for Think (`think ... endthink`) nodes.
 *
 * Four field pairs diverge between the PHP parser (parser shape) and
 * the TS AST-to-code emitter (emitter shape):
 *
 *   prompt  ←→ rawText
 *   fallback ←→ fallbackModel
 *   observe  ←→ observeVar
 *   memory   ←→ memoryKey
 *
 * The `into` field also has a shape divergence: ThinkBlock writes
 * `{ targetName }` (canonical, parser-emitted shape); some older code
 * read `.name` or `.value`. We canonicalize on every write so the
 * legacy shapes don't accumulate.
 */
import { parseVar } from "./varName";
import type { NodeLike } from "./types";

// ─── prompt body ────────────────────────────────────────────────────

export function getPrompt(n: NodeLike): string {
  return (n.rawText as string | undefined) ?? (n.prompt as string | undefined) ?? "";
}
export function setPrompt(n: NodeLike, v: string): void {
  // Both aliases mirrored so the next round-trip lands in the same
  // place no matter which side reads first. astUtils' emitter reads
  // rawText; the parser hydrates as prompt.
  n.rawText = v;
  n.prompt = v;
}

// ─── into (capture target) ──────────────────────────────────────────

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
  // Canonicalize to { targetName } — the shape the parser emits AND
  // the shape astUtils' emitter reads (line 119 of utils/astUtils.ts).
  n.into = { targetName: clean };
}

// ─── model alias ────────────────────────────────────────────────────

export function getModel(n: NodeLike): string {
  return (n.model as string | undefined) ?? "";
}
export function setModel(n: NodeLike, v: string): void {
  const t = v.trim();
  n.model = t === "" ? null : t;
}

// ─── fallback model ─────────────────────────────────────────────────

export function getFallback(n: NodeLike): string {
  return (n.fallback as string | undefined) ?? (n.fallbackModel as string | undefined) ?? "";
}
export function setFallback(n: NodeLike, v: string): void {
  const t = v.trim();
  if (t === "") {
    n.fallback = null;
    n.fallbackModel = null;
    return;
  }
  n.fallback = t;
  n.fallbackModel = t;
}

// ─── observe variable ───────────────────────────────────────────────

export function getObserve(n: NodeLike): string {
  return parseVar(
    (n.observe as string | undefined) ?? (n.observeVar as string | undefined) ?? ""
  );
}
export function setObserve(n: NodeLike, bareOrPrefixed: string): void {
  const clean = parseVar(bareOrPrefixed);
  if (clean === "") {
    n.observe = null;
    n.observeVar = null;
    return;
  }
  n.observe = clean;
  n.observeVar = clean;
}

// ─── memory key ─────────────────────────────────────────────────────

export function getMemory(n: NodeLike): string {
  return (n.memory as string | undefined) ?? (n.memoryKey as string | undefined) ?? "";
}
export function setMemory(n: NodeLike, v: string): void {
  const t = v.trim();
  if (t === "") {
    n.memory = null;
    n.memoryKey = null;
    return;
  }
  n.memory = t;
  n.memoryKey = t;
}

// ─── output type + stream ───────────────────────────────────────────

export function getOutputType(n: NodeLike): string {
  return (n.outputType as string | undefined) ?? "";
}
export function setOutputType(n: NodeLike, v: string): void {
  if (v === "") {
    n.outputType = null;
    n.outputSchema = null;
    return;
  }
  n.outputType = v;
}

export function getStream(n: NodeLike): boolean {
  return !!n.stream;
}
export function setStream(n: NodeLike, v: boolean): void {
  n.stream = v;
}
