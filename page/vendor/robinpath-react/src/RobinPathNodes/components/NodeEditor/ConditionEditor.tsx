/**
 * ConditionEditor — structured operator-dropdown row(s) for if / elseif
 * conditions. Replaces the prior raw-text input.
 *
 * Two modes:
 *
 *   - **Structured** (default for parseable expressions): one row per
 *     comparison, each with [left operand] [op dropdown] [right operand].
 *     Compound expressions surface as multiple rows joined by a single
 *     AND/OR connector at the top — same pattern as Zapier / n8n /
 *     Airtable. Plus "+ Add condition" appends a new row.
 *
 *   - **Text** (escape hatch): the legacy single-line input for
 *     anything we can't represent structurally — function-call
 *     operands, member access, mixed connectors, parens, etc. The
 *     editor auto-detects this case via `analyzeCondition` and shows
 *     a yellow banner pointing the user to the toggle.
 *
 * Storage round-trip:
 *
 *   On every edit (operator dropdown change, operand blur, connector
 *   change, add / remove row, text-mode commit) the component composes
 *   the rows back into a single RobinPath expression string and emits
 *   `{ type: "subexpr", code: "<...>" }` via `onChange`. The parent
 *   writes that into the if-node's `condition` slot, calls onCommit(),
 *   and the host's onAstToCode → onParseAST cycle re-parses on save —
 *   so the next render lands back in structured mode with a canonical
 *   `binary` AST.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ASTNode } from "../../types";
import type { ScriptManifest } from "../../../utils/scriptManifest";
import { CustomSelect } from "../ui/CustomSelect";
import { extractVariablesFromAST } from "../assignmentNode/VariableSelectorInput";
import {
  analyzeCondition,
  rowsToCode,
  detectInitialMode,
  resolveLeftOperandType,
  operatorsForType,
  evaluateRows,
  unquoteForDisplay,
  labelForVar,
  CONNECTOR_OPTIONS,
  type ComparisonOp,
  type BoolConnector,
  type StructuredRow,
  type LeftOperandType,
} from "./conditionAst";
import "./ConditionEditor.css";

export interface ConditionEditorProps {
  /** Live condition AST node from the parent if-node. */
  condition: any;
  /** Pretty-printed text via formatExpr — seeds text-mode draft. */
  conditionText: string;
  /** Surrounding AST for $variable autocomplete on operand inputs. */
  ast?: ASTNode[];
  /**
   * Script manifest from `extractScriptManifest`. Drives the type-aware
   * right-operand dispatcher (number input for `@type number`, choice
   * dropdown for `@type select`, collapsed for `@type bool`, etc.).
   */
  formManifest?: ScriptManifest;
  /**
   * Live form values from the Configure tab. When provided, each row
   * gets a TRUE/FALSE/? badge so the user sees their condition firing
   * against real input — same idea as Zapier's filter preview.
   */
  formValues?: Record<string, unknown>;
  /**
   * Receives the new condition value (always wrapped in a subexpr so
   * the host parser re-derives a structured AST on save).
   */
  onChange: (next: { type: "subexpr"; code: string }) => void;
}

type Mode = "structured" | "text";

/**
 * Operand input with variable picker.
 *
 * Three behaviors that progressively reveal:
 *
 *   1. **Empty focus**: show the variable list immediately so the user
 *      sees they can pick from existing variables — no need to know
 *      the `$` syntax. Click a row to insert it.
 *   2. **Typing `$`**: filter the list as the user types
 *      (`$age` → only "age" matches).
 *   3. **Typing anything else**: list closes; the input behaves as a
 *      free-form text field for literals (`80`, `pro`, `true`).
 *
 * The list shows BARE names (e.g. "age" not "$age") so non-technical
 * users see English, not syntax. The underlying value still has the
 * `$` prefix because that's what the parser expects.
 */
function OperandInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  variables,
  manifest,
  formValues,
}: {
  value: string;
  onCommit: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  variables: string[];
  /**
   * When provided + the current value matches a `@type`-declared
   * variable, the input renders as a Notion-style chip showing the
   * variable's label + live value (e.g. "Age · 30") instead of the
   * raw `$age` text. Clicking the chip switches to editable mode for
   * power-user typing.
   */
  manifest?: ScriptManifest;
  formValues?: Record<string, unknown>;
}) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  // Editable mode is OFF by default when the value is a chip-eligible
  // known variable — that way the user lands on a clean "Age" pill
  // instead of a raw `$age` text input. Click the pill to edit.
  const chipLabel = labelForVar(value, manifest);
  const [editing, setEditing] = useState<boolean>(() => !chipLabel);
  // Track the last value we synced FROM (the prop). Only fire the
  // chip-revert path when the prop actually changes — not when our
  // own click re-renders the component. Without this guard, clicking
  // the chip would `setEditing(true)`, trigger a re-render, and the
  // effect below would immediately `setEditing(false)` again because
  // the prop value still matches a chip-eligible variable.
  const lastSyncedValueRef = useRef(value);
  useEffect(() => {
    if (lastSyncedValueRef.current === value) return;
    lastSyncedValueRef.current = value;
    setDraft(value);
    const nextChip = labelForVar(value, manifest);
    if (nextChip) setEditing(false);
  }, [value, manifest]);

  // Compute the variable list to show. Three cases:
  //   - Draft is empty → show all variables (top 10).
  //   - Draft starts with `$` → filter by what's after the prefix.
  //   - Draft is anything else → list closed (user is typing a literal).
  const matches = useMemo(() => {
    if (!variables.length) return [];
    if (!draft) return variables.slice(0, 10);
    if (draft.startsWith("$")) {
      const needle = draft.slice(1).toLowerCase();
      if (!needle) return variables.slice(0, 10);
      return variables.filter((v) => v.toLowerCase().includes(needle)).slice(0, 10);
    }
    return [];
  }, [draft, variables]);

  const commit = (next: string) => {
    if (next !== value) onCommit(next);
  };

  const inputRef = useRef<HTMLInputElement>(null);

  // Chip mode — beginner-friendly read-only pill showing the variable's
  // label + live value. Clicking enters edit mode (and focuses the
  // input). Mirrors Notion / Linear's "filter pill" affordance.
  if (chipLabel && !editing) {
    const liveValue = formValues && typeof formValues === "object"
      ? formValues[value.slice(1)]
      : undefined;
    const valuePreview =
      liveValue === undefined
        ? null
        : typeof liveValue === "boolean"
          ? liveValue ? "on" : "off"
          : typeof liveValue === "string" && liveValue.length > 14
            ? liveValue.slice(0, 14) + "…"
            : String(liveValue);
    return (
      <button
        type="button"
        className="cond-editor__chip"
        onClick={() => {
          setEditing(true);
          // Focus on next paint after the input mounts.
          setTimeout(() => inputRef.current?.focus(), 0);
        }}
        aria-label={`${ariaLabel ?? "Field"}: ${chipLabel}. Click to change.`}
        title={
          valuePreview !== null
            ? `${chipLabel} (currently: ${valuePreview}) — click to change`
            : "Click to change field"
        }
      >
        <span className="cond-editor__chip-label">{chipLabel}</span>
        {valuePreview !== null && (
          <span className="cond-editor__chip-value">{valuePreview}</span>
        )}
      </button>
    );
  }

  return (
    <div style={{ position: "relative", minWidth: 0 }}>
      <input
        ref={inputRef}
        type="text"
        className="cond-editor__operand"
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => {
          setDraft(e.target.value);
          // Open while empty (so the picker keeps showing) or while
          // starting with `$` (autocomplete path). Close when typing
          // a literal — the dropdown would just be in the way.
          setOpen(e.target.value === "" || e.target.value.startsWith("$"));
        }}
        onFocus={() => {
          // Open on focus whenever there are variables to suggest.
          // This is the headline UX win — the user sees a list of
          // available variables the moment they click into the field
          // instead of having to know to type `$`.
          if (variables.length > 0 && (draft === "" || draft.startsWith("$"))) {
            setOpen(true);
          }
        }}
        onBlur={() => {
          // Defer close so click on the popover lands first.
          setTimeout(() => setOpen(false), 120);
          commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setDraft(value);
            setOpen(false);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {open && matches.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            marginTop: 2,
            background: "var(--robinpath-bg-card, #18181b)",
            border: "1px solid var(--robinpath-border-main, #27272a)",
            borderRadius: "var(--robinpath-radius-md, 0.375rem)",
            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.25)",
            zIndex: 50,
            maxHeight: 200,
            overflowY: "auto",
            padding: 4,
          }}
        >
          <div
            style={{
              padding: "0.25rem 0.5rem 0.125rem",
              fontSize: "0.625rem",
              fontWeight: 600,
              color: "var(--robinpath-text-dim)",
              textTransform: "uppercase",
              letterSpacing: "0.05em",
            }}
          >
            Variables
          </div>
          {matches.map((name) => {
            // Look up the friendly label from the manifest. When present,
            // the picker reads "Age — $age" so the beginner sees the
            // human-readable label first and the raw variable name as a
            // dim hint. Ad-hoc locals (no manifest entry) just show the
            // bare name.
            const label = labelForVar(`$${name}`, manifest);
            return (
              <button
                key={name}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const next = `$${name}`;
                  setDraft(next);
                  setOpen(false);
                  commit(next);
                  inputRef.current?.focus();
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  width: "100%",
                  textAlign: "left",
                  background: "transparent",
                  border: "none",
                  padding: "0.375rem 0.5rem",
                  fontFamily: "inherit",
                  fontSize: "0.8125rem",
                  color: "var(--robinpath-text-main)",
                  cursor: "pointer",
                  gap: 8,
                  borderRadius: "0.25rem",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
              >
                <span style={{ fontWeight: label ? 500 : 400 }}>
                  {label ?? name}
                </span>
                {label && (
                  <span
                    style={{
                      fontFamily: "var(--robinpath-mono-font, monospace)",
                      fontSize: "0.6875rem",
                      color: "var(--robinpath-text-dim)",
                      opacity: 0.65,
                      marginLeft: "auto",
                    }}
                  >
                    ${name}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ConditionEditor({
  condition,
  conditionText,
  ast,
  formManifest,
  formValues,
  onChange,
}: ConditionEditorProps) {
  // Initial classification — drives mode + seeds rows/connector.
  const initialAnalysis = useMemo(() => analyzeCondition(condition), [condition]);
  const [mode, setMode] = useState<Mode>(() => detectInitialMode(condition));

  // Default to a single empty row when seed produced nothing — keeps
  // structured mode usable for new elseif branches.
  const [rows, setRows] = useState<StructuredRow[]>(() => {
    const r = initialAnalysis.kind === "complex" ? [] : initialAnalysis.rows;
    return r.length > 0 ? [...r] : [{ left: "", operator: "==", right: "" }];
  });
  const [connector, setConnector] = useState<BoolConnector>(
    () => (initialAnalysis.kind === "compound" ? initialAnalysis.connector : "&&")
  );
  const [textDraft, setTextDraft] = useState<string>(conditionText);
  const [toggleError, setToggleError] = useState<string | null>(null);

  // Re-sync from the parent when the underlying AST changes from
  // outside (host re-parsed after a save). Skip when the new condition
  // serializes to the same code we just emitted — that's our own
  // round-trip and re-syncing would clobber any in-flight edits.
  const lastEmittedCodeRef = useRef<string>("");
  useEffect(() => {
    const fresh = analyzeCondition(condition);
    const freshCode =
      fresh.kind === "complex"
        ? conditionText
        : rowsToCode(fresh.rows, fresh.kind === "compound" ? fresh.connector : null);
    if (freshCode === lastEmittedCodeRef.current) return; // self-echo
    if (fresh.kind === "complex") {
      setMode("text");
      setTextDraft(conditionText);
      return;
    }
    setMode("structured");
    setRows(fresh.rows.length > 0 ? [...fresh.rows] : [{ left: "", operator: "==", right: "" }]);
    setConnector(fresh.kind === "compound" ? fresh.connector : "&&");
    setTextDraft(conditionText);
    // We deliberately exclude `rows`/`connector` from deps — this
    // effect is the IN bound; the OUT bound is `commit()`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [condition, conditionText]);

  // Variable autocomplete — derived from BOTH the surrounding AST
  // (any `set $foo = ...` the user wrote earlier) AND the script's
  // `@type`-declared inputs from the manifest. Without the manifest
  // half, the picker stays empty for scripts whose only variables
  // are form inputs (the typical case for non-developer users).
  // Manifest names take priority order so they appear first; AST
  // names append after to surface ad-hoc locals too.
  const variables = useMemo(() => {
    const fromAst = Array.from(extractVariablesFromAST(ast ?? []));
    const fromManifest = (formManifest?.inputs ?? []).map(
      (i: any) => i.name as string
    );
    const seen = new Set<string>();
    const merged: string[] = [];
    for (const name of [...fromManifest, ...fromAst]) {
      if (!seen.has(name)) {
        seen.add(name);
        merged.push(name);
      }
    }
    return merged;
  }, [ast, formManifest]);

  const commit = (nextRows: StructuredRow[], nextConnector: BoolConnector) => {
    // Pass the manifest so the auto-quote rule fires for string/select
    // typed LHS. For unknown LHS the helper is a no-op so power users
    // typing free-form expressions still get byte-identical output.
    const code = rowsToCode(
      nextRows,
      nextRows.length > 1 ? nextConnector : null,
      formManifest
    );
    lastEmittedCodeRef.current = code;
    onChange({ type: "subexpr", code });
  };

  const updateRow = (idx: number, patch: Partial<StructuredRow>) => {
    setRows((prev) => {
      const next = prev.map((r, i) => {
        if (i !== idx) return r;
        const merged = { ...r, ...patch };
        // When the LHS changes, the new variable's type may not be
        // compatible with the existing operator/right-operand state.
        // Snap them to sensible defaults so we never emit an invalid
        // expression that the parser then rejects (`$tier > 18`,
        // `$has2fa == 80`, etc.).
        if (patch.left !== undefined) {
          const t = resolveLeftOperandType(merged.left, formManifest);
          const validOps = operatorsForType(t).map((o) => o.value);
          if (!validOps.includes(merged.operator)) {
            merged.operator = validOps[0];
          }
          if (t.kind === "bool") {
            // Polarity rides on the operator; right operand collapses.
            merged.right = "true";
          } else if (t.kind === "select") {
            // Reset the RHS unless it's already a valid choice or a
            // `$var` reference. Stale values like `18` from a prior
            // numeric LHS make no sense against an enum.
            const choices = t.choices.map((c) => c.value);
            const stripped = merged.right.replace(/^"|"$/g, "");
            if (!choices.includes(stripped) && !merged.right.startsWith("$")) {
              merged.right = choices[0] ?? "";
            }
          } else if (t.kind === "number") {
            // Numeric LHS — reset RHS if it's a non-numeric literal.
            const r = merged.right.trim();
            const isNum = /^-?\d+(\.\d+)?$/.test(r);
            const isVar = r.startsWith("$");
            if (r && !isNum && !isVar) merged.right = "";
          }
        }
        return merged;
      });
      commit(next, connector);
      return next;
    });
  };

  const addRow = () => {
    setRows((prev) => {
      const next = [...prev, { left: "", operator: "==" as ComparisonOp, right: "" }];
      commit(next, connector);
      return next;
    });
  };

  const removeRow = (idx: number) => {
    setRows((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, i) => i !== idx);
      commit(next, connector);
      return next;
    });
  };

  const changeConnector = (next: BoolConnector) => {
    setConnector(next);
    commit(rows, next);
  };

  const switchToText = () => {
    // Compose the current rows into the text draft so the toggle is
    // lossless in the structured → text direction. Pass the manifest
    // so any auto-quoting that would happen on save also appears in
    // the text-mode draft (otherwise toggling out and back would
    // appear to add quotes from nowhere).
    const code = rowsToCode(rows, rows.length > 1 ? connector : null, formManifest);
    setTextDraft(code);
    setToggleError(null);
    setMode("text");
  };

  const switchToStructured = () => {
    // Try to re-parse the text draft. If we can structure it, switch.
    // If not, stay on text and surface the reason.
    const synthetic = { type: "subexpr" as const, code: textDraft };
    const result = analyzeCondition(synthetic);
    if (result.kind === "complex") {
      setToggleError("Cannot represent this expression structurally — keep editing as text or simplify it.");
      return;
    }
    setRows(result.rows.length > 0 ? [...result.rows] : [{ left: "", operator: "==", right: "" }]);
    setConnector(result.kind === "compound" ? result.connector : "&&");
    setToggleError(null);
    setMode("structured");
    // Emit the parsed shape so parent stays in sync.
    commit(
      result.rows,
      result.kind === "compound" ? result.connector : "&&"
    );
  };

  const commitTextDraft = () => {
    const code = textDraft.trim();
    if (code === conditionText.trim()) return;
    lastEmittedCodeRef.current = code;
    onChange({ type: "subexpr", code });
  };

  const isComplex = initialAnalysis.kind === "complex";

  // Live TRUE/FALSE evaluation against the form's current values.
  // Hidden when in text mode (analyzer can't structure the expression)
  // or when the host doesn't pass `formValues`. Recomputes on every
  // row/connector/values change — cheap, all pure JS.
  const evaluation = useMemo(() => {
    if (mode !== "structured" || !formValues) return null;
    return evaluateRows(rows, rows.length > 1 ? connector : null, formValues);
  }, [mode, rows, connector, formValues]);

  return (
    <div className="cond-editor">
      {toggleError && <div className="cond-editor__mode-error">{toggleError}</div>}

      {mode === "structured" ? (
        <>
          {(rows.length >= 2 || evaluation?.total !== undefined) && (
            <div className="cond-editor__connector">
              {rows.length >= 2 && (
                <CustomSelect
                  value={connector}
                  onChange={(v) => changeConnector(v as BoolConnector)}
                  options={CONNECTOR_OPTIONS}
                  width={220}
                />
              )}
              {/* Composite badge — shows the overall condition's truth
                  value against the form's current state. Lives top-right
                  so the eye lands here last when scanning the editor. */}
              {evaluation && rows.length >= 2 && (
                <div style={{ marginLeft: "auto" }}>
                  <Badge result={evaluation.total} />
                </div>
              )}
            </div>
          )}
          <div className="cond-editor__rows">
            {rows.map((row, idx) => {
              // Per-row left-operand type drives operator filter +
              // right-operand dispatcher. Recomputed every render —
              // cheap (single object lookup against manifest.inputs).
              const leftType = resolveLeftOperandType(row.left, formManifest);
              const opOptions = operatorsForType(leftType);
              const rowResult = evaluation?.row[idx];
              // Bool LHS collapses the right operand into the operator
              // ("is true" / "is false"). Skip the bottom row's right-
              // operand slot so we don't render an empty input.
              const hasRightOperand = leftType.kind !== "bool";
              return (
                <div className="cond-editor__row" key={idx}>
                  <div className="cond-editor__row-inputs">
                    <OperandInput
                      value={row.left}
                      onCommit={(v) => updateRow(idx, { left: v })}
                      placeholder="Pick a field…"
                      ariaLabel="Left operand"
                      variables={variables}
                      manifest={formManifest}
                      formValues={formValues}
                    />
                    <CustomSelect
                      value={row.operator}
                      onChange={(v) => updateRow(idx, { operator: v as ComparisonOp })}
                      options={opOptions}
                      width="100%"
                    />
                    {/* Bottom row: right operand + remove ✕ on the same
                        line so the ✕ sits flush right, ergonomically
                        adjacent to the input the user just edited. */}
                    <div className="cond-editor__row-bottom">
                      {hasRightOperand ? (
                        <RightOperand
                          leftType={leftType}
                          value={row.right}
                          onCommit={(v) => updateRow(idx, { right: v })}
                          variables={variables}
                          manifest={formManifest}
                          formValues={formValues}
                        />
                      ) : (
                        <span style={{ flex: 1 }} aria-hidden />
                      )}
                      <button
                        type="button"
                        className="cond-editor__row-remove"
                        onClick={() => removeRow(idx)}
                        disabled={rows.length <= 1}
                        title={rows.length <= 1 ? "At least one condition is required" : "Remove this row"}
                        aria-label="Remove row"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  {evaluation && (
                    <div className="cond-editor__row-status">
                      <Badge result={rowResult} compact />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {/* Footer row: prominent "+ AND" call-to-action, with the
              power-user escape hatch hidden behind a small "⋯" affordance
              so beginners don't see "as text" and wonder what that
              means. The advanced menu is mounted on demand — empty
              by default, so it's a single icon until the user opens it. */}
          <div className="cond-editor__footer">
            <button type="button" className="cond-editor__add-link" onClick={addRow}>
              + AND
            </button>
            <AdvancedMenu onSwitchToText={switchToText} />
          </div>
        </>
      ) : (
        <>
          {isComplex && (
            <div className="cond-editor__banner" role="alert">
              <span className="cond-editor__banner-icon">⚠</span>
              <div>
                Complex expression — Structured mode can't represent this
                shape. Edit as text below.
                <div style={{ opacity: 0.7, marginTop: 2 }}>
                  current: <code>{conditionText || "(empty)"}</code>
                </div>
              </div>
            </div>
          )}
          <input
            type="text"
            className="cond-editor__text-input"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            onBlur={commitTextDraft}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder='$score >= 80 && $age < 18'
          />
          {/* Inline link to flip back to structured — only useful when
              the current text actually parses cleanly. We don't gate
              the link on that (cheap to detect on click) but the
              try-parse-then-error path keeps the user oriented. */}
          <div className="cond-editor__footer">
            <button type="button" className="cond-editor__as-text-link" onClick={switchToStructured} title="Try structured mode">
              as structured
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ── v3: typed right-operand dispatcher + result badge ──────────────

/**
 * Per-row right-operand renderer. Picks the right input flavor based
 * on the LHS variable's `@type` declaration in the manifest. Power
 * users with un-manifested LHS still get the original `OperandInput`
 * with `$variable` autocomplete, so the structured editor remains
 * useful for ad-hoc scripts.
 */
function RightOperand({
  leftType,
  value,
  onCommit,
  variables,
  manifest,
  formValues,
}: {
  leftType: LeftOperandType;
  value: string;
  onCommit: (next: string) => void;
  variables: string[];
  manifest?: ScriptManifest;
  formValues?: Record<string, unknown>;
}) {
  switch (leftType.kind) {
    case "bool":
      // Polarity rides on the operator (`is true` / `is false`); the
      // right input would be redundant. Render an empty span so the
      // grid keeps its column count and the badge slot stays aligned.
      return <span style={{ display: "block" }} />;
    case "number":
      return (
        <NumberOperand value={value} onCommit={onCommit} />
      );
    case "select":
      return (
        <CustomSelect
          value={unquoteForDisplay(value)}
          onChange={onCommit}
          options={leftType.choices}
          width="100%"
        />
      );
    case "string":
      return (
        <OperandInput
          value={unquoteForDisplay(value)}
          onCommit={onCommit}
          placeholder="text value"
          ariaLabel="Right operand"
          variables={variables}
          manifest={manifest}
          formValues={formValues}
        />
      );
    case "unknown":
    default:
      // Power-user fallback — same input we shipped in v2.
      return (
        <OperandInput
          value={value}
          onCommit={onCommit}
          placeholder='80 or "hello"'
          ariaLabel="Right operand"
          variables={variables}
          manifest={manifest}
          formValues={formValues}
        />
      );
  }
}

/**
 * Number input variant. Same draft-on-blur pattern as `OperandInput`
 * but with `inputMode="decimal"` for mobile keyboards and no variable
 * picker (numeric LHS rarely compares against another field — when
 * needed, the user can always switch to text mode).
 */
function NumberOperand({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      className="cond-editor__operand"
      value={draft}
      placeholder="0"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/**
 * Three-dot "advanced" menu that hides the "as text" power-user toggle
 * by default. Beginner testing showed the bare "as text" link in the
 * footer made non-technical users hesitate ("what's text mode? am I
 * supposed to use it?"). Tucking it behind ⋯ makes the editor read as
 * "structured-only" until the user explicitly asks for more.
 */
function AdvancedMenu({ onSwitchToText }: { onSwitchToText: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Close on outside click. Mousedown rather than click so a click on
  // the menu item still fires before the close runs.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        className="cond-editor__as-text-link"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Advanced options"
      >
        ⋯
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            right: 0,
            bottom: "100%",
            marginBottom: 4,
            background: "var(--robinpath-bg-card, #18181b)",
            border: "1px solid var(--robinpath-border-main, #27272a)",
            borderRadius: "var(--robinpath-radius-md, 0.375rem)",
            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.25)",
            zIndex: 50,
            minWidth: 160,
            padding: 4,
          }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); onSwitchToText(); }}
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              background: "transparent",
              border: "none",
              padding: "0.375rem 0.625rem",
              fontSize: "0.75rem",
              fontFamily: "inherit",
              color: "var(--robinpath-text-main)",
              cursor: "pointer",
              borderRadius: "0.25rem",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.05)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
          >
            Edit as text
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Inline status indicator — a small colored dot + short label.
 *
 * v3.1 used a full-width red/green pill ("No match" / "Will run") that
 * dominated the row visually and made the editor feel anxious. v3.2
 * replaces it with a Linear-style status hint: tiny colored dot + a
 * short word. Tells the user the answer without yelling it.
 *
 * `compact` (per-row) shows just the dot with a tooltip — keeps the
 * row tight. The composite indicator at the top of the editor uses
 * the full dot + label.
 */
function Badge({
  result,
  compact,
}: {
  result: boolean | null | undefined;
  compact?: boolean;
}) {
  let kind: "true" | "false" | "unknown";
  let label: string;
  let title: string;
  if (result === undefined || result === null) {
    kind = "unknown";
    label = "Needs a value";
    title = "Fill in the row to check";
  } else if (result) {
    kind = "true";
    label = "Match";
    title = "This row matches the current form values";
  } else {
    kind = "false";
    label = "No match";
    title = "This row does not match the current form values";
  }
  return (
    <span className={`cond-status cond-status--${kind}`} title={title}>
      <span className="cond-status__dot" aria-hidden />
      {!compact && <span className="cond-status__label">{label}</span>}
      {compact && <span className="cond-status__label">{label}</span>}
    </span>
  );
}
