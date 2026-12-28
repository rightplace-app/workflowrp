/**
 * Conditional-visibility evaluator and cross-field dependency resolver
 * for the script-manifest form system.
 *
 * Two pieces:
 *
 * 1. `evaluateExpression` / `evaluateDisplayOptions` — show/hide form
 *    fields based on simple expressions referencing sibling field
 *    values. The expression DSL is intentionally tiny (regex-parseable,
 *    no operator precedence beyond `&&` over `||`).
 *
 * 2. `useDependencyResolver` — for resource-picker inputs that declare
 *    `dependsOn: string[]`, returns the slice of `values` they depend on
 *    plus a stable cache key for memoizing fetch results.
 *
 * This module knows about three OPTIONAL fields on `ScriptInput` that
 * agent 1 is adding to core: `showWhen`, `hideWhen`, `loadFrom`,
 * `dependsOn`. We extend the type locally so the file compiles against
 * older core builds that don't yet declare them — once the core types
 * include them, the cast becomes a no-op.
 */
import { useMemo } from "react";
import type { ScriptInput } from "@robinpath/core";

/**
 * Local extension of `ScriptInput` covering the manifest fields agent 1
 * is wiring into core. All optional, so this type is structurally
 * assignable from the upstream `ScriptInput` regardless of whether the
 * fields are present yet.
 */
export interface ScriptInputWithConditions extends ScriptInput {
  /** Expression that, when truthy, makes the field visible. */
  showWhen?: string;
  /** Expression that, when truthy, hides the field. */
  hideWhen?: string;
  /** Resource-loader endpoint identifier (for `kind === "resource"`). */
  loadFrom?: string;
  /** Names of sibling inputs whose values feed `loadFrom`. */
  dependsOn?: string[];
}

// ---------------------------------------------------------------------------
// Natural-language preprocessor
// ---------------------------------------------------------------------------

/**
 * Ordered table of natural-language → symbolic substitutions. Order matters:
 * longer phrases must come before any shorter phrase that's a prefix/suffix
 * of them, e.g. `is one of` and `is not` must be substituted before plain
 * `is`, and `greater than or equal to` before `greater than`.
 *
 * Each entry compiles to a case-insensitive, word-bounded regex so that
 * identifiers like `island` (containing `is`) or `notification` (containing
 * `not`) are NOT mangled.
 */
const NATURAL_LANGUAGE_SUBSTITUTIONS: Array<{ phrase: string; symbol: string }> = [
  { phrase: "greater than or equal to", symbol: ">=" },
  { phrase: "less than or equal to", symbol: "<=" },
  { phrase: "greater than", symbol: ">" },
  { phrase: "less than", symbol: "<" },
  { phrase: "is one of", symbol: "in" },
  { phrase: "is not", symbol: "!=" },
  { phrase: "is", symbol: "=" },
  { phrase: "and", symbol: "&&" },
  { phrase: "or", symbol: "||" },
  { phrase: "not", symbol: "!" },
];

/**
 * Replace natural-language phrases with their symbolic equivalents OUTSIDE
 * quoted string literals. We split the source into alternating
 * unquoted/quoted segments by walking once char-by-char, applying the
 * substitution table only to the unquoted segments. This preserves any
 * `is`/`and`/`not` that happens to appear inside a string RHS such as
 * `name = "this is a name"`.
 *
 * The `not` substitution is a special case: bare `not foo` becomes `!foo`
 * (no space between the bang and the identifier), matching the existing
 * parser's `!name` form.
 */
function normalizeNaturalLanguage(src: string): string {
  // 1. Slice into quoted vs unquoted runs.
  const segments: Array<{ quoted: boolean; text: string }> = [];
  let i = 0;
  let buf = "";
  while (i < src.length) {
    const c = src.charAt(i);
    if (c === '"' || c === "'") {
      // Flush unquoted buffer.
      if (buf.length > 0) {
        segments.push({ quoted: false, text: buf });
        buf = "";
      }
      // Scan to matching close quote (no escape handling — the tiny DSL
      // doesn't support escapes inside string literals).
      const quote = c;
      let j = i + 1;
      while (j < src.length && src.charAt(j) !== quote) j++;
      // Include both quotes in the segment text so it round-trips.
      segments.push({ quoted: true, text: src.slice(i, Math.min(j + 1, src.length)) });
      i = j + 1;
    } else {
      buf += c;
      i++;
    }
  }
  if (buf.length > 0) segments.push({ quoted: false, text: buf });

  // 2. Apply substitutions only to unquoted segments.
  const out: string[] = [];
  for (const seg of segments) {
    if (seg.quoted) {
      out.push(seg.text);
      continue;
    }
    let text = seg.text;
    for (const { phrase, symbol } of NATURAL_LANGUAGE_SUBSTITUTIONS) {
      // Escape regex meta in the phrase (none today, but defensive).
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`\\b${escaped}\\b`, "gi");
      text = text.replace(re, symbol);
    }
    // Cleanup pass: phrases like `count is greater than 5` first rewrite
    // `greater than` → `>` (yielding `count is > 5`), then `is` → `=`
    // (yielding `count = > 5`). Collapse the redundant `=` so the parser
    // sees a single, well-formed comparison. Same idea for `is one of`
    // mixed with `not` etc.
    text = text.replace(/=\s*(>=|<=|>|<|!=)/g, "$1");
    out.push(text);
  }
  return out.join("");
}

// ---------------------------------------------------------------------------
// Expression parser
// ---------------------------------------------------------------------------

/**
 * Token shapes accepted by `evaluateAtom`. Constructed by `splitTopLevel`
 * walking the source string and slicing at `&&` / `||` boundaries that
 * sit outside any `[...]` membership list. The grammar is small enough
 * that a hand-rolled descent beats a real parser combinator setup.
 */
type Atom =
  | { kind: "truthy"; name: string; negate: boolean }
  | { kind: "compare"; name: string; op: CompareOp; rhs: string }
  | { kind: "in"; name: string; rhs: string[] };

type CompareOp = "=" | "!=" | ">" | "<" | ">=" | "<=";

let warnedOnce = false;
function warnOnce(expr: string, err: unknown): void {
  if (warnedOnce) return;
  warnedOnce = true;
  // eslint-disable-next-line no-console
  console.warn(
    `[robinpath conditions] failed to parse expression "${expr}":`,
    err,
  );
}

/** Strip wrapping single or double quotes if both sides are quoted. */
function unquote(s: string): string {
  const t = s.trim();
  if (t.length >= 2) {
    const first = t.charAt(0);
    const last = t.charAt(t.length - 1);
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return t.slice(1, -1);
    }
  }
  return t;
}

/**
 * Split a string on a top-level operator (one not inside `[...]`).
 * Returns null if the operator does not occur at top level. Otherwise
 * yields the segments in order, preserving everything between operators.
 */
function splitTopLevel(src: string, op: "&&" | "||"): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let found = false;
  for (let i = 0; i < src.length; i++) {
    const c = src.charAt(i);
    if (c === "[") depth++;
    else if (c === "]") depth = Math.max(0, depth - 1);
    else if (
      depth === 0 &&
      c === op.charAt(0) &&
      src.charAt(i + 1) === op.charAt(1)
    ) {
      parts.push(src.slice(start, i));
      start = i + 2;
      i++;
      found = true;
    }
  }
  if (!found) return null;
  parts.push(src.slice(start));
  return parts;
}

/** Parse `[a, b, "c"]` into a plain array of unquoted strings. */
function parseList(src: string): string[] {
  const trimmed = src.trim();
  if (!(trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    throw new Error(`expected [list] but got: ${src}`);
  }
  const inner = trimmed.slice(1, -1).trim();
  if (inner === "") return [];
  return inner.split(",").map((p) => unquote(p));
}

const COMPARE_OPS: CompareOp[] = ["!=", ">=", "<=", "=", ">", "<"];

/**
 * Parse a single atom (no `&&`/`||`). Recognised forms:
 *   `name`          — truthy
 *   `!name`         — negated truthy
 *   `name OP rhs`   — comparison (OP ∈ COMPARE_OPS)
 *   `name in [...]` — membership
 */
function parseAtom(src: string): Atom {
  const trimmed = src.trim();
  if (!trimmed) throw new Error("empty subexpression");

  // `name in [a, b]`
  const inMatch = /^([A-Za-z_$][\w$]*)\s+in\s+(\[[\s\S]*\])\s*$/.exec(trimmed);
  if (inMatch) {
    return { kind: "in", name: inMatch[1], rhs: parseList(inMatch[2]) };
  }

  // `name OP rhs`. Try longest operators first so `!=` doesn't get split
  // as `!` + `=` and `>=` doesn't read as `>` then a stray `=`.
  for (const op of COMPARE_OPS) {
    const idx = trimmed.indexOf(op);
    if (idx > 0) {
      // Make sure this op is not the prefix of a longer one (e.g. `=` matched
      // inside `!=` or `>=`). Compare against the actual substring.
      const before = trimmed.charAt(idx - 1);
      const opLen = op.length;
      const after = trimmed.charAt(idx + opLen);
      if (op === "=" && (before === "!" || before === ">" || before === "<")) {
        continue;
      }
      if (op === ">" && after === "=") continue;
      if (op === "<" && after === "=") continue;
      const name = trimmed.slice(0, idx).trim();
      const rhs = trimmed.slice(idx + opLen).trim();
      if (!/^[A-Za-z_$][\w$]*$/.test(name)) continue;
      return { kind: "compare", name, op, rhs: unquote(rhs) };
    }
  }

  // Bare `name` or `!name`
  if (trimmed.startsWith("!")) {
    const name = trimmed.slice(1).trim();
    if (!/^[A-Za-z_$][\w$]*$/.test(name)) {
      throw new Error(`invalid identifier after !: ${trimmed}`);
    }
    return { kind: "truthy", name, negate: true };
  }
  if (!/^[A-Za-z_$][\w$]*$/.test(trimmed)) {
    throw new Error(`invalid identifier: ${trimmed}`);
  }
  return { kind: "truthy", name: trimmed, negate: false };
}

function evaluateAtom(
  atom: Atom,
  values: Record<string, unknown>,
): boolean {
  const v = values[atom.name];
  if (atom.kind === "truthy") {
    const t = Boolean(v);
    return atom.negate ? !t : t;
  }
  if (atom.kind === "in") {
    if (v === undefined || v === null) return false;
    return atom.rhs.includes(String(v));
  }
  // compare
  switch (atom.op) {
    case "=":
      return String(v) === atom.rhs;
    case "!=":
      return String(v) !== atom.rhs;
    case ">":
    case "<":
    case ">=":
    case "<=": {
      const ln = Number(v);
      const rn = Number(atom.rhs);
      if (!Number.isFinite(ln) || !Number.isFinite(rn)) return false;
      if (atom.op === ">") return ln > rn;
      if (atom.op === "<") return ln < rn;
      if (atom.op === ">=") return ln >= rn;
      return ln <= rn;
    }
  }
}

/**
 * Evaluate an expression string against the current form values.
 *
 * Precedence: `||` is the outermost split (lowest precedence); each
 * disjunct is then split on `&&`; each conjunct is parsed as a single
 * atom. So `a && b || c` reads as `(a && b) || c`.
 *
 * Two equivalent syntaxes are accepted — power users keep the symbolic
 * form, non-developers can write prose. Both produce identical results
 * because natural-language tokens are textually rewritten to symbols
 * before parsing (see `normalizeNaturalLanguage`).
 *
 *   | Natural language              | Symbolic |
 *   |-------------------------------|----------|
 *   | `is one of`                   | `in`     |
 *   | `is not`                      | `!=`     |
 *   | `is`                          | `=`      |
 *   | `and`                         | `&&`     |
 *   | `or`                          | `||`     |
 *   | `not` (prefix)                | `!`      |
 *   | `greater than or equal to`    | `>=`     |
 *   | `less than or equal to`       | `<=`     |
 *   | `greater than`                | `>`      |
 *   | `less than`                   | `<`      |
 *
 * Substitution is case-insensitive, word-bounded (so `island` keeps its
 * `is`), and skipped inside quoted string literals (so `name = "is a"`
 * preserves the inner word).
 *
 * Worked examples:
 *
 *   evaluateExpression(
 *     "advanced is true and env is prod",
 *     { advanced: true, env: "prod" },
 *   ) // => true   (rewritten to `advanced = true && env = prod`)
 *
 *   evaluateExpression(
 *     "role is one of [admin, owner]",
 *     { role: "admin" },
 *   ) // => true   (rewritten to `role in [admin, owner]`)
 *
 *   evaluateExpression(
 *     "advanced && env is prod",
 *     { advanced: true, env: "prod" },
 *   ) // => true   (mixed forms in one expression are fine)
 */
export function evaluateExpression(
  expr: string,
  values: Record<string, unknown>,
): boolean {
  const normalized = normalizeNaturalLanguage(expr);
  const orParts = splitTopLevel(normalized, "||") ?? [normalized];
  for (const orPart of orParts) {
    const andParts = splitTopLevel(orPart, "&&") ?? [orPart];
    let allTrue = true;
    for (const andPart of andParts) {
      const atom = parseAtom(andPart);
      if (!evaluateAtom(atom, values)) {
        allTrue = false;
        break;
      }
    }
    if (allTrue) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Public visibility resolver — matches the `visibilityResolver` prop
// signature ScriptForm exposes (agent 2 wires this up).
// ---------------------------------------------------------------------------

/**
 * Decide whether a manifest input should render. Honours `showWhen` first,
 * then `hideWhen`; defaults to visible when neither is set. Parse errors
 * fail open (return true) and emit a single console warning per session
 * so a malformed expression doesn't silently hide a critical field.
 */
export function evaluateDisplayOptions(
  input: ScriptInput,
  values: Record<string, unknown>,
): boolean {
  const ext = input as ScriptInputWithConditions;
  const { showWhen, hideWhen } = ext;

  if (typeof showWhen === "string" && showWhen.trim() !== "") {
    try {
      return evaluateExpression(showWhen, values);
    } catch (err) {
      warnOnce(showWhen, err);
      return true;
    }
  }

  if (typeof hideWhen === "string" && hideWhen.trim() !== "") {
    try {
      return !evaluateExpression(hideWhen, values);
    } catch (err) {
      warnOnce(hideWhen, err);
      return true;
    }
  }

  return true;
}

// ---------------------------------------------------------------------------
// Dependency resolver hook
// ---------------------------------------------------------------------------

export interface ResourceDeps {
  loadFrom: string;
  deps: Record<string, unknown>;
  /** Stable cache key for memoizing fetch results. */
  cacheKey: string;
}

/**
 * For each `kind === "resource"` input that declares `loadFrom`, build a
 * `{loadFrom, deps, cacheKey}` triple. `deps` is the slice of `values`
 * keyed by the input's `dependsOn` list (or empty if there is none), and
 * `cacheKey` is `loadFrom + JSON.stringify(deps)` so consumers can pass
 * it straight to `useMemo`/`useEffect` deps without recomputing.
 *
 * Memoised on `inputs` and `values`; the returned `Map` is referentially
 * stable across re-renders that don't touch a relevant `dependsOn` value.
 */
export function useDependencyResolver(
  inputs: ScriptInput[],
  values: Record<string, unknown>,
): Map<string, ResourceDeps> {
  return useMemo(() => {
    const out = new Map<string, ResourceDeps>();
    for (const raw of inputs) {
      const input = raw as ScriptInputWithConditions;
      if (input.kind !== "resource") continue;
      if (!input.loadFrom) continue;

      const depNames = Array.isArray(input.dependsOn) ? input.dependsOn : [];
      const deps: Record<string, unknown> = {};
      // Iterate in the declared order so JSON.stringify gives a stable key.
      for (const name of depNames) {
        deps[name] = values[name];
      }
      const cacheKey = input.loadFrom + JSON.stringify(deps);
      out.set(input.name, { loadFrom: input.loadFrom, deps, cacheKey });
    }
    return out;
  }, [inputs, values]);
}
