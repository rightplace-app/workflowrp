/**
 * Pure utility module for the structured condition editor.
 *
 * Owns three responsibilities, all React-free for trivial unit-testing:
 *   1. `analyzeCondition` — read an AST condition node (whatever the
 *      parser emitted: `binary`, `binaryExpr`, `subexpr`, etc.) and
 *      classify it as `simple` (one binary), `compound` (left-leaning
 *      AND/OR chain of binaries), or `complex` (anything we can't
 *      represent structurally yet).
 *   2. `rowsToCode` — compose the user-edited rows back into a single
 *      RobinPath expression string. The caller wraps it in
 *      `{type:'subexpr', code}` and lets the host parser re-derive a
 *      canonical `binary` AST on save.
 *   3. Constants — operator + connector option lists for the
 *      `CustomSelect` dropdowns in the UI.
 *
 * What this file deliberately does NOT do:
 *   - Build structured `binary` AST objects in JS. The parser is the
 *     single source of truth for that — round-tripping through
 *     `subexpr` keeps us out of operator-precedence bug territory.
 *   - Handle nested groups, member access, function-call operands,
 *     or `is empty` zero-arg ops. Those fall to text mode in v1.
 */
import { formatExpr } from "../../utils/nodeUtils";
import type { ScriptManifest } from "../../../utils/scriptManifest";

// ── Types ───────────────────────────────────────────────────────────

export type ComparisonOp = "==" | "!=" | "<" | "<=" | ">" | ">=";
export type BoolConnector = "&&" | "||";

export interface StructuredRow {
  /** Left operand as raw user text (`$score`, `80`, `"hello"`, `null`, …). */
  left: string;
  operator: ComparisonOp;
  /** Right operand, same shape as left. */
  right: string;
}

export type AnalysisResult =
  | { kind: "simple"; rows: [StructuredRow]; connector: null }
  | { kind: "compound"; rows: StructuredRow[]; connector: BoolConnector }
  | { kind: "complex"; rows: []; connector: null; reason: string };

// ── Public constants ────────────────────────────────────────────────

/**
 * Comparison ops surfaced in the operator dropdown.
 *
 * Labels follow Notion / Airtable conventions ("is" / "is not" /
 * "is more than") rather than the more programmer-flavored
 * "equals / not equals / greater than" — the latter reads as code
 * vocabulary to non-technical users while "is" reads as English.
 *
 * v1 deliberately scopes to these 6 — `+ - * / %` are arithmetic (not
 * boolean), `in` / `contains` / empty-checks are v2.
 */
export const COMPARISON_OPTIONS: Array<{ value: ComparisonOp; label: string }> = [
  { value: "==", label: "is" },
  { value: "!=", label: "is not" },
  { value: ">", label: "is more than" },
  { value: ">=", label: "is at least" },
  { value: "<", label: "is less than" },
  { value: "<=", label: "is at most" },
];

/**
 * Connector dropdown options. Single connector across all rows in v1
 * (Zapier pattern) — the dropdown only renders when there are ≥2 rows.
 * Copy mirrors Zapier's "All of the following" / "Any of the following"
 * because plain "AND"/"OR" reads like programmer jargon.
 */
export const CONNECTOR_OPTIONS: Array<{ value: BoolConnector; label: string }> = [
  { value: "&&", label: "All of the following (AND)" },
  { value: "||", label: "Any of the following (OR)" },
];

// ── Internal helpers ────────────────────────────────────────────────

const COMPARISON_SET = new Set<string>(["==", "!=", "<", "<=", ">", ">=", "eq", "neq"]);
const BOOL_SET = new Set<string>(["&&", "||", "and", "or"]);

/**
 * Treat `binary`, `binaryExpr`, and `expression` as the same shape. The
 * parser is inconsistent across versions — the runtime emits
 * `{type: 'expression', operator, left, right}` for parsed conditions
 * (verified at runtime via React DevTools), while older fixtures and
 * the docs show `binaryExpr`. `formatExpr` in nodeUtils.tsx does the
 * same widening.
 */
function isBinary(n: any): boolean {
  return (
    n &&
    typeof n === "object" &&
    (n.type === "binary" || n.type === "binaryExpr" || n.type === "expression") &&
    typeof n.operator === "string"
  );
}

function isComparison(op: string): boolean {
  return COMPARISON_SET.has(op);
}

function isBoolConnector(op: string): boolean {
  return BOOL_SET.has(op);
}

/**
 * Map all operator aliases to the canonical form we emit on commit.
 * `eq`/`neq` come from older parser builds; `and`/`or` come from the
 * natural-language path; `&&`/`||` is what the parser accepts on the
 * way back in.
 */
function normalizeComparison(op: string): ComparisonOp | null {
  switch (op) {
    case "eq":
      return "==";
    case "neq":
      return "!=";
    case "==":
    case "!=":
    case "<":
    case "<=":
    case ">":
    case ">=":
      return op;
    default:
      return null;
  }
}

function normalizeConnector(op: string): BoolConnector | null {
  if (op === "&&" || op === "and") return "&&";
  if (op === "||" || op === "or") return "||";
  return null;
}

/**
 * Some parser paths produce `{type:'subexpr', expr:<structured>, code}`
 * — when the structured form is present, treat the wrapper as a
 * passthrough. When ONLY `code` is present, hand it to `trySimpleParse`
 * since we have no structured form to walk.
 */
function unwrapSubexpr(n: any): any {
  if (!n || typeof n !== "object") return n;
  if (n.type === "subexpr" || n.type === "subexpression") {
    if (n.expr) return unwrapSubexpr(n.expr);
    return n; // bare {type:'subexpr', code} — handled by trySimpleParse
  }
  return n;
}

/**
 * Convert a primitive operand AST node back to the raw text the user
 * would have typed. Returns `null` for anything we don't structurally
 * support — function calls, member access, nested binaries — so the
 * caller can short-circuit to `complex` mode.
 *
 * Note we keep strings JSON-quoted (`"hello"` → `"\"hello\""`) so the
 * round-trip text is parser-friendly. The user types the quotes
 * themselves on the way in; we just preserve them.
 */
function primitiveOperandText(operand: any): string | null {
  if (operand == null) return null;
  if (typeof operand !== "object") return null;
  switch (operand.type) {
    case "var":
    case "variable":
      return operand.name ? `$${operand.name}` : null;
    case "string":
      return JSON.stringify(operand.value ?? "");
    case "number":
    case "boolean":
      return operand.value === undefined ? null : String(operand.value);
    case "null":
      return "null";
    case "literal": {
      // The parser collapses every primitive literal to a single
      // `{type: "literal", value: <jsValue>}` shape — booleans,
      // numbers, strings, null all share this. Render based on the
      // JS type of `value` so the round-trip text matches what the
      // user originally typed.
      const v = (operand as any).value;
      if (v === null) return "null";
      if (typeof v === "boolean") return v ? "true" : "false";
      if (typeof v === "number") return String(v);
      if (typeof v === "string") return JSON.stringify(v);
      return null;
    }
    default:
      return null;
  }
}

/**
 * Walk the LEFT subtree of a binary node collecting children that share
 * the same connector. The parser is left-associative for `&&`/`||`, so
 * `a && b && c` parses as `binary(&&, binary(&&, a, b), c)`. Walking
 * left-then-push-right yields the leaves in source order: `[a, b, c]`.
 *
 * Stops descending when the operator changes — `a && b || c` keeps the
 * outer `||` as the connector and surfaces `binary(&&, a, b)` as the
 * first leaf, which `leafToRow` will reject (not a comparison).
 * `analyzeCondition` then falls back to `complex` mode.
 */
function flattenBoolean(node: any): { connector: BoolConnector; leaves: any[] } {
  const op = normalizeConnector(node.operator);
  if (!op) return { connector: "&&", leaves: [node] };
  const leaves: any[] = [];
  const walk = (n: any): void => {
    if (isBinary(n) && normalizeConnector(n.operator) === op) {
      walk(n.left);
      leaves.push(n.right);
    } else {
      leaves.push(n);
    }
  };
  walk(node);
  return { connector: op, leaves };
}

function leafToRow(node: any): StructuredRow | null {
  if (!isBinary(node)) return null;
  const operator = normalizeComparison(node.operator);
  if (!operator) return null;
  const left = primitiveOperandText(node.left);
  const right = primitiveOperandText(node.right);
  if (left === null || right === null) return null;
  return { left, operator, right };
}

/**
 * Resilience valve for the load path. When the AST is a bare
 * `{type:'subexpr', code}` (e.g. mid-edit before the host re-parsed),
 * try a tiny regex-based parser so simple shapes like `$x > 5` keep
 * the user in structured mode rather than bouncing to text mode for
 * one render. Anything outside the lattice → `null`, caller falls to
 * `complex`.
 *
 * Lattice:
 *   <operand> := $\w+ | -?\d+(\.\d+)? | "..." | 'true' | 'false' | 'null'
 *   <op>      := == | != | <= | >= | < | >
 *   <conn>    := && | ||
 *   expr      := <operand> <op> <operand> [<conn> <operand> <op> <operand>]*
 */
function trySimpleParse(code: string): AnalysisResult | null {
  if (!code || typeof code !== "string") return null;
  const text = code.trim();
  if (!text) return null;

  // Keep operator order longest-first so `>=` matches before `>`.
  const opPattern = /(==|!=|<=|>=|<|>)/g;

  // Split on `&&` / `||` first. Either are accepted but we need ONE
  // consistent connector across the expression — `&&` mixed with `||`
  // is reported as ambiguous (caller falls to complex).
  const hasAnd = /(?:^|[^&])&&(?:[^&]|$)/.test(text);
  const hasOr = /(?:^|[^|])\|\|(?:[^|]|$)/.test(text);
  if (hasAnd && hasOr) return null;

  const connector: BoolConnector | null = hasAnd ? "&&" : hasOr ? "||" : null;
  const segments = connector
    ? text.split(connector === "&&" ? /\s*&&\s*/ : /\s*\|\|\s*/)
    : [text];

  const rows: StructuredRow[] = [];
  for (const seg of segments) {
    opPattern.lastIndex = 0;
    const m = opPattern.exec(seg);
    if (!m) return null;
    const left = seg.slice(0, m.index).trim();
    const right = seg.slice(m.index + m[0].length).trim();
    if (!left || !right) return null;
    const operator = normalizeComparison(m[0]);
    if (!operator) return null;
    rows.push({ left, operator, right });
  }

  if (rows.length === 1) {
    return { kind: "simple", rows: [rows[0]], connector: null };
  }
  return { kind: "compound", rows, connector: connector || "&&" };
}

// ── Public API ──────────────────────────────────────────────────────

/**
 * Classify the condition AST. The IfBlockSimpleEditor calls this on
 * mount and whenever the host re-parses (after commit). The result
 * drives mode selection (structured vs text) and seeds the row state.
 */
export function analyzeCondition(expr: any): AnalysisResult {
  // Empty/missing — start in structured mode with one blank row so the
  // editor has something to point the user at. New elseif rows hit
  // this branch.
  if (expr == null) {
    return {
      kind: "simple",
      rows: [{ left: "", operator: "==", right: "" }],
      connector: null,
    };
  }

  const node = unwrapSubexpr(expr);

  // Bare {type:'subexpr', code:'…'} — defer to the regex fallback.
  if (
    node &&
    typeof node === "object" &&
    (node.type === "subexpr" || node.type === "subexpression") &&
    typeof node.code === "string"
  ) {
    // Empty / whitespace-only subexpr — a freshly added elseif lands
    // here. Treat the same as a missing expr (one blank structured
    // row), not as "complex": dropping the user into text mode with a
    // "Complex expression" warning for `code: ""` is hostile and the
    // analyzer demonstrably CAN structure an empty row.
    if (node.code.trim() === "") {
      return {
        kind: "simple",
        rows: [{ left: "", operator: "==", right: "" }],
        connector: null,
      };
    }
    const parsed = trySimpleParse(node.code);
    if (parsed) return parsed;
    return { kind: "complex", rows: [], connector: null, reason: "unparsed sub-expression" };
  }

  if (!isBinary(node)) {
    return { kind: "complex", rows: [], connector: null, reason: "not a binary expression" };
  }

  if (isBoolConnector(node.operator)) {
    const flat = flattenBoolean(node);
    const rows: (StructuredRow | null)[] = flat.leaves.map(leafToRow);
    if (rows.some((r) => r === null)) {
      return {
        kind: "complex",
        rows: [],
        connector: null,
        reason: "mixed or non-primitive sub-expression",
      };
    }
    return {
      kind: "compound",
      rows: rows as StructuredRow[],
      connector: flat.connector,
    };
  }

  if (isComparison(node.operator)) {
    const row = leafToRow(node);
    return row
      ? { kind: "simple", rows: [row], connector: null }
      : {
          kind: "complex",
          rows: [],
          connector: null,
          reason: "non-primitive operands",
        };
  }

  return {
    kind: "complex",
    rows: [],
    connector: null,
    reason: `unsupported operator: ${node.operator}`,
  };
}

/**
 * Inverse of `analyzeCondition`. Composes a single RobinPath expression
 * string from the structured rows + connector. The caller wraps it as
 * `{type:'subexpr', code: rowsToCode(...)}` — the host parser re-parses
 * on save and we get a canonical `binary` AST back on the next render.
 *
 * v3: when an optional `manifest` is provided, the right operand is
 * auto-quoted for string- and select-typed left operands so the user
 * can type `pro` (without quotes) and we still emit `$tier == "pro"`.
 * For `unknown` LHS (no `$` or var not in manifest) we never quote —
 * keeps the existing power-user free-form path byte-identical.
 */
export function rowsToCode(
  rows: StructuredRow[],
  connector: BoolConnector | null,
  manifest?: ScriptManifest
): string {
  if (rows.length === 0) return "";
  const parts = rows.map((r) => {
    const left = r.left.trim();
    const right = maybeQuoteRight(r, manifest);
    return `${left} ${r.operator} ${right}`;
  });
  if (rows.length === 1) return parts[0];
  return parts.join(` ${connector ?? "&&"} `);
}

/**
 * Convenience wrapper used by the component to pick the initial mode.
 * Anything that didn't classify cleanly drops to text mode with the
 * complex-expression banner.
 */
export function detectInitialMode(expr: any): "structured" | "text" {
  return analyzeCondition(expr).kind === "complex" ? "text" : "structured";
}

/**
 * Look up the human-readable label for a `$variable` reference. Returns
 * `null` when the operand isn't a variable, the manifest is missing,
 * or the variable isn't declared via `@type`. Used by the friendly
 * collapsed-row formatter and the operand-input chip display.
 */
export function labelForVar(
  text: string,
  manifest?: ScriptManifest
): string | null {
  if (!text || !text.startsWith("$") || !manifest?.inputs) return null;
  const name = text.slice(1).trim();
  const input = manifest.inputs.find((i: any) => i.name === name) as any;
  if (!input) return null;
  const label = input.label;
  return typeof label === "string" && label.length > 0 ? label : name;
}

/**
 * Format a condition into Zapier-style English using the manifest's
 * variable labels and the friendly operator copy from
 * `COMPARISON_OPTIONS`. Falls back to `fallbackText` (the formatExpr
 * raw text) when the analyzer can't structure the expression.
 *
 * Examples (with manifest declaring `Age`, `Tier`, `2FA`):
 *
 *   `$age < 25`                    → "Age is less than 25"
 *   `$tier == "pro"`               → "Tier is pro"
 *   `$has2fa == true`              → "2FA is true"
 *   `$age < 18 && $tier == "pro"`  → "Age is less than 18 and Tier is pro"
 *   `someFn($x) > 5`               → fallbackText (complex)
 *
 * Used in collapsed accordion rows so a non-technical user reading the
 * outline sees plain English instead of `$age < 25`.
 */
export function friendlyConditionText(
  condition: any,
  manifest: ScriptManifest | undefined,
  fallbackText: string
): string {
  const a = analyzeCondition(condition);
  if (a.kind === "complex" || a.rows.length === 0) return fallbackText;
  // An empty row (LHS unset + RHS unset) means the user hasn't started
  // editing this branch yet — return "" so the caller's `||` chain
  // falls through to the "Pick a field…" placeholder. Without this we
  // emit literal "()" or "  is  " in the collapsed accordion header,
  // which reads as broken.
  const allEmpty = a.rows.every(
    (r) => r.left.trim() === "" && r.right.trim() === ""
  );
  if (allEmpty) return "";

  const opLabel = (op: ComparisonOp, leftType: LeftOperandType): string => {
    // For bool LHS the operator carries polarity ("is true" / "is false"),
    // so we prefer those exact labels over the generic "is"/"is not".
    if (leftType.kind === "bool") {
      return op === "==" ? "is true" : op === "!=" ? "is false" : "is";
    }
    const opt = COMPARISON_OPTIONS.find((o) => o.value === op);
    return opt ? opt.label : op;
  };

  const formatOne = (r: StructuredRow): string => {
    const leftType = resolveLeftOperandType(r.left, manifest);
    const leftLabel = labelForVar(r.left, manifest) ?? r.left;
    if (leftType.kind === "bool") {
      // Right operand collapsed — read as "Label is true" / "Label is false".
      return `${leftLabel} ${opLabel(r.operator, leftType)}`;
    }
    const rhs = unquoteForDisplay(r.right);
    return `${leftLabel} ${opLabel(r.operator, leftType)} ${rhs || "…"}`;
  };

  const parts = a.rows.map(formatOne);
  if (parts.length === 1) return parts[0];
  const conn = a.kind === "compound" ? a.connector : "&&";
  const joiner = conn === "||" ? " or " : " and ";
  return parts.join(joiner);
}

// ── v3: typed right operand + live evaluation ──────────────────────

/**
 * Resolved type of a left operand for routing the right-operand input.
 * `unknown` is the "we don't know enough to be smart" fallback — keeps
 * the existing free-form text-input behavior, which power users rely on.
 */
export type LeftOperandType =
  | { kind: "bool" }
  | { kind: "number" }
  | { kind: "select"; choices: Array<{ value: string; label: string }> }
  | { kind: "string" }
  | { kind: "unknown" };

/**
 * Look up a left operand's type in the script manifest. The manifest
 * lists every `@type`-decorated input on the script (`@robinpath/core`
 * `ScriptInput` shape). Returns `{kind: "unknown"}` for anything we
 * can't classify — non-variable operands, missing manifest, undeclared
 * variables, or empty `select` choices (renders as text input rather
 * than an empty dropdown).
 */
export function resolveLeftOperandType(
  leftRaw: string,
  manifest?: ScriptManifest
): LeftOperandType {
  if (!manifest || !manifest.inputs || !leftRaw.startsWith("$")) {
    return { kind: "unknown" };
  }
  const name = leftRaw.slice(1).trim();
  const input = manifest.inputs.find((i: any) => i.name === name);
  if (!input) return { kind: "unknown" };
  // `kind` is the canonical field name in @robinpath/core's ScriptInput
  // — older builds called it `type`, so check both for safety.
  const k = (input as any).kind ?? (input as any).type;
  switch (k) {
    case "bool":
    case "boolean":
      return { kind: "bool" };
    case "number":
    case "integer":
      return { kind: "number" };
    case "select": {
      const raw = ((input as any).choices ?? []) as Array<unknown>;
      const norm = raw
        .map((c) =>
          typeof c === "string"
            ? { value: c, label: c }
            : c && typeof c === "object" && "value" in (c as any)
              ? { value: String((c as any).value), label: String((c as any).label ?? (c as any).value) }
              : null
        )
        .filter((x): x is { value: string; label: string } => x !== null);
      if (norm.length === 0) return { kind: "unknown" };
      return { kind: "select", choices: norm };
    }
    case "string":
    case "multiline":
    case "text":
      return { kind: "string" };
    default:
      return { kind: "unknown" };
  }
}

/**
 * Operator dropdown options narrowed to what makes sense for the LHS
 * type. For `bool` we collapse the editor to two operator entries
 * ("is true" / "is false") and hide the right operand entirely; the
 * polarity rides on the operator alone (`==` vs `!=`).
 */
const FULL_OPS = COMPARISON_OPTIONS;
const EQUALITY_ONLY: typeof COMPARISON_OPTIONS = COMPARISON_OPTIONS.filter(
  (o) => o.value === "==" || o.value === "!="
);
const BOOL_OPS: typeof COMPARISON_OPTIONS = [
  { value: "==", label: "is true" },
  { value: "!=", label: "is false" },
];

export function operatorsForType(t: LeftOperandType): typeof COMPARISON_OPTIONS {
  switch (t.kind) {
    case "bool":
      return BOOL_OPS;
    case "select":
      return EQUALITY_ONLY;
    case "number":
    case "string":
    case "unknown":
    default:
      return FULL_OPS;
  }
}

/**
 * Strip a wrapping `"…"` (only) for cleaner display in operand inputs.
 * The on-the-wire AST always JSON-quotes string literals; the user
 * shouldn't see those quotes inside a typed select dropdown or text
 * input where the type implies "this is a string already".
 */
export function unquoteForDisplay(text: string): string {
  if (!text) return text;
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed === "string") return parsed;
    } catch {
      /* malformed JSON — fall through, return as-is */
    }
  }
  return text;
}

/**
 * Auto-quote the right operand on commit when (and only when) the LHS
 * is string- or select-typed AND the value is a bare token (no quotes,
 * not a `$var`, not a number/bool/null literal). Everything else passes
 * through unchanged so the power-user free-form path is unaffected.
 */
function maybeQuoteRight(row: StructuredRow, manifest?: ScriptManifest): string {
  const r = row.right.trim();
  if (!r) return r;
  const t = resolveLeftOperandType(row.left, manifest);
  if (t.kind !== "string" && t.kind !== "select") return r;
  if (r.startsWith('"') || r.startsWith("'")) return r;            // already quoted
  if (r.startsWith("$")) return r;                                  // var ref
  if (r === "true" || r === "false" || r === "null") return r;     // primitives
  if (/^-?\d+(\.\d+)?$/.test(r)) return r;                          // number literal
  return JSON.stringify(r);
}

/**
 * Live evaluation of a structured condition against the form's current
 * values. Drives the per-row + composite TRUE/FALSE/? badges in the UI.
 *
 * Composite rule: `total` is `null` only when EVERY row is null
 * (e.g. the user hasn't typed enough yet to evaluate any branch). A
 * single half-typed row alongside a known row still produces a useful
 * total — the unknown row simply drops out of the AND/OR fold.
 */
export function evaluateRows(
  rows: StructuredRow[],
  connector: BoolConnector | null,
  values: Record<string, unknown>
): { row: (boolean | null)[]; total: boolean | null } {
  const row = rows.map((r) => evalOne(r, values));
  const known = row.filter((b): b is boolean => b !== null);
  if (known.length === 0) return { row, total: null };
  const total = connector === "||" ? known.some(Boolean) : known.every(Boolean);
  return { row, total };
}

function evalOne(r: StructuredRow, values: Record<string, unknown>): boolean | null {
  if (!r.left.startsWith("$")) return null;
  const name = r.left.slice(1).trim();
  if (!name || !(name in values)) return null;
  const lhs = values[name];
  const rhs = parseLiteral(r.right, values);
  if (rhs === undefined) return null;

  switch (r.operator) {
    case "==":
      return looseEq(lhs, rhs);
    case "!=":
      return !looseEq(lhs, rhs);
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const a = Number(lhs);
      const b = Number(rhs);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        if (r.operator === "<") return a < b;
        if (r.operator === "<=") return a <= b;
        if (r.operator === ">") return a > b;
        return a >= b;
      }
      // Numeric coercion failed — try lexical compare for two strings
      // so ordered ops on text fields still produce a useful badge.
      if (typeof lhs === "string" && typeof rhs === "string") {
        if (r.operator === "<") return lhs < rhs;
        if (r.operator === "<=") return lhs <= rhs;
        if (r.operator === ">") return lhs > rhs;
        return lhs >= rhs;
      }
      return null;
    }
    default:
      return null;
  }
}

function parseLiteral(text: string, values: Record<string, unknown>): unknown {
  const t = text.trim();
  if (t === "") return undefined;
  if (t.startsWith("$")) {
    const n = t.slice(1);
    return n in values ? values[n] : undefined;
  }
  if (t === "true") return true;
  if (t === "false") return false;
  if (t === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1);
  }
  // Bare identifier-like token — accept as a string for evaluation
  // purposes (the auto-quote on emit will JSON-stringify it later).
  return t;
}

function looseEq(a: unknown, b: unknown): boolean {
  if (typeof a === "boolean" || typeof b === "boolean") {
    return Boolean(a) === Boolean(b);
  }
  const an = Number(a);
  const bn = Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn)) return an === bn;
  return String(a) === String(b);
}

/**
 * Synthesize a minimal `ScriptManifest` from `@type` decorators in the
 * source string. Used as a fallback when the host hasn't supplied a
 * `formManifest` prop (or when its own manifest extraction returns
 * null) but the script has typed inputs in plain sight.
 *
 * Parses three shapes:
 *
 *   @type number $age "Age" 30
 *   @type string $country "Country" "US"
 *   @type bool $has2fa "2FA" false
 *   @type select $tier "Tier" "free" {choices: ["free", "pro"]}
 *
 * Best-effort regex parser — designed to run in the editor's render
 * path, so it skips anything that doesn't fit the simple shape rather
 * than throwing. Round-trips with the host's full extractor: the same
 * inputs would be produced (modulo missing label/default fidelity for
 * exotic literal types we don't need yet).
 */
export function synthesizeManifestFromSource(source: string): { inputs: any[] } {
  if (!source || typeof source !== "string") return { inputs: [] };
  const inputs: any[] = [];

  // Match `@type <kind> $<name> "<label>" <default> [<options>]` per line.
  // The default + options blob is captured greedily up to end-of-line so
  // we can post-process for `select` choices.
  const RE = /^@type\s+(\w+)\s+\$(\w+)\s+"([^"]*)"\s*([^\n]*)$/gm;
  let m: RegExpExecArray | null;
  while ((m = RE.exec(source)) !== null) {
    const [, kindRaw, name, label, tail] = m;
    const kind = kindRaw.toLowerCase();
    const input: any = { name, kind, label };

    if (kind === "select") {
      // tail looks like:  "free" {choices: ["free", "pro", "enterprise"]}
      const dq = tail.match(/"([^"]*)"/);
      if (dq) input.defaultValue = dq[1];
      const ch = tail.match(/choices\s*:\s*\[([^\]]*)\]/);
      if (ch) {
        const items = ch[1]
          .split(",")
          .map((s) => s.trim())
          .map((s) => {
            const q = s.match(/^"([^"]*)"$/) || s.match(/^'([^']*)'$/);
            return q ? q[1] : s;
          })
          .filter((s) => s.length > 0);
        if (items.length > 0) input.choices = items;
      }
    } else if (kind === "bool" || kind === "boolean") {
      const t = tail.trim();
      input.defaultValue = t === "true" ? true : t === "false" ? false : undefined;
    } else if (kind === "number" || kind === "integer") {
      const t = tail.trim();
      const n = Number(t);
      if (Number.isFinite(n)) input.defaultValue = n;
    } else {
      const dq = tail.match(/"([^"]*)"/);
      if (dq) input.defaultValue = dq[1];
    }

    inputs.push(input);
  }
  return { inputs };
}

/**
 * Re-export of `formatExpr` from nodeUtils for the text-mode draft.
 * Kept here so consumers don't have to reach into utils/.
 */
export { formatExpr };
