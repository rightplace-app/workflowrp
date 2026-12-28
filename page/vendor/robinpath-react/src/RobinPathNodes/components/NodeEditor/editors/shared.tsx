/**
 * Shared helpers used by 3+ per-type editors under `editors/`.
 *
 * Kept here rather than in `primitives/` because these aren't generic
 * UI primitives — they're editor-specific: `TextField` is the
 * draft+blur+commit pattern every editor uses; `ReadOnlyRow` is a
 * one-liner over `Field + ReadOnly`; `summarizeStatement` is the AST
 * shorthand renderer that body-preview rows use.
 *
 * `TextField` will be deleted in Phase 4 — every call site migrates
 * to using `Field + TextInput`/`MultilineInput` directly so the
 * draft-state machinery is no longer hidden behind a wrapper.
 */
import React, { useState } from "react";
import type { ASTNode } from "../../../types";
import type { ScriptManifest } from "../../../../utils/scriptManifest";
import { formatExpr } from "../../../utils/nodeUtils";
import { Field, MultilineInput, ReadOnly, TextInput } from "../primitives";

/**
 * Editor-prop contract every per-type editor takes. Defined here so
 * each editor file can `import type { SimpleEditorProps } from "./shared"`.
 */
export interface SimpleEditorProps {
  node: ASTNode;
  onCommit: () => void | Promise<void>;
  ast?: ASTNode[];
  formManifest?: ScriptManifest;
  formValues?: Record<string, unknown>;
}

/**
 * Compact labeled text field with draft+blur commit.
 *
 * Phase 4 deletes this wrapper — every call site moves to `Field +
 * TextInput`/`MultilineInput` directly. Kept now to preserve behavior
 * during the editor split with the minimum touch surface.
 */
export function TextField({
  label,
  value,
  placeholder,
  onChange,
  optional,
  textarea,
  rows = 2,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (next: string) => void;
  optional?: boolean;
  textarea?: boolean;
  rows?: number;
}) {
  const [draft, setDraft] = useState(value);
  React.useEffect(() => {
    setDraft(value);
  }, [value]);
  const commit = () => {
    if (draft !== value) onChange(draft);
  };
  return (
    <Field label={label} help={optional ? "Optional." : undefined}>
      {textarea ? (
        <MultilineInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          placeholder={placeholder}
          minHeight={rows * 22}
          maxHeight={240}
        />
      ) : (
        <TextInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) commit(); }}
          placeholder={placeholder}
        />
      )}
    </Field>
  );
}

/** Read-only summary row for fields the editor surfaces but doesn't edit. */
export function ReadOnlyRow({ label, value }: { label: string; value: string }) {
  return (
    <Field label={label}>
      <ReadOnly value={value} />
    </Field>
  );
}

/** Muted single-line hint used at the bottom of most editors. */
export function HintLine({ children }: { children: React.ReactNode }) {
  return <div className="rpne-hint-line">{children}</div>;
}

/**
 * One-line preview of a branch body — pulls the first statement's
 * source-ish representation so the editor reads like an outline of the
 * if-chain, not a count of opaque "N statements" pills.
 */
export function summarizeStatement(stmt: any): string {
  if (!stmt || typeof stmt !== "object") return "";
  switch (stmt.type) {
    case "command":
    case "commandCall": {
      const args = (stmt.args ?? []).map(formatExpr).filter(Boolean).slice(0, 2).join(" ");
      return `${stmt.name || "(call)"}${args ? " " + args : ""}`;
    }
    case "assignment":
      return `set $${stmt.targetName ?? "?"} = …`;
    case "ifBlock":
      return `if ${formatExpr(stmt.condition ?? stmt.conditionExpr).slice(0, 30) || "…"}`;
    case "forLoop":
      return `for $${stmt.variable ?? "?"} …`;
    case "whileBlock":
      return `while ${formatExpr(stmt.condition).slice(0, 30) || "…"}`;
    case "do":
      return `do (${(stmt.body ?? []).length} statements)`;
    case "return":
      return "return …";
    case "break":
      return "break";
    case "continue":
      return "continue";
    default:
      return stmt.type || "(node)";
  }
}

/**
 * Compact icon-button used for inline structural actions (add elseif,
 * remove branch, toggle else).
 */
export function MiniButton({
  label,
  onClick,
  variant = "default",
  title,
}: {
  label: string;
  onClick: () => void;
  variant?: "default" | "danger" | "primary";
  title?: string;
}) {
  const palette = {
    default: { bg: "var(--robinpath-bg-input)", color: "var(--robinpath-text-main)", border: "var(--robinpath-bg-active)" },
    danger:  { bg: "transparent",                color: "var(--robinpath-text-error)", border: "var(--robinpath-bg-active)" },
    primary: { bg: "var(--robinpath-accent-blue, #2563eb)", color: "#fff",             border: "var(--robinpath-accent-blue, #2563eb)" },
  }[variant];
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      style={{
        background: palette.bg,
        color: palette.color,
        border: `1px solid ${palette.border}`,
        borderRadius: "var(--robinpath-radius-sm)",
        padding: "3px 8px",
        fontSize: "var(--robinpath-font-size-xs)",
        cursor: "pointer",
        lineHeight: 1.4,
      }}
    >
      {label}
    </button>
  );
}
