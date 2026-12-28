/**
 * ExpressionField — kind: "expression"
 *
 * A monospace single-line input prefixed with a small `$` chip,
 * indicating this is a RobinPath expression snippet (not a literal
 * string). We do NOT evaluate here — the host runtime is responsible
 * for resolving the expression at script run time.
 */

import React from "react";
import type { ScriptInput } from "@robinpath/core";
import type { FieldRendererProps } from "../registry";

const rowStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  marginBottom: 12,
};

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: "var(--rf-text-dim, #a8a8b3)",
};

const helpStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--rf-text-dim, #8a8a96)",
  marginTop: -2,
};

const errorStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--rf-error, #ef5b5b)",
  marginTop: 2,
};

const wrapStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "stretch",
  border: "1px solid var(--rf-border, #353541)",
  borderRadius: 4,
  background: "var(--rf-input-bg, #1f1f24)",
  overflow: "hidden",
};

const prefixStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  padding: "0 8px",
  fontFamily:
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  fontSize: 13,
  fontWeight: 700,
  color: "var(--rf-accent-blue, #5b8ef0)",
  background: "var(--rf-prefix-bg, #2a2a32)",
  borderRight: "1px solid var(--rf-border, #353541)",
};

const inputStyle: React.CSSProperties = {
  flex: 1,
  padding: "6px 8px",
  fontFamily:
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  fontSize: 13,
  background: "transparent",
  color: "var(--rf-text, #e6e6ec)",
  border: "none",
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
};

const ExpressionField: React.FC<FieldRendererProps> = ({ input, value, onChange, errors }) => {
  const i = input as ScriptInput & {
    required?: boolean;
    help?: string;
    placeholder?: string;
  };

  return (
    <div style={rowStyle}>
      <span style={labelStyle}>
        {i.label}
        {i.required ? <span style={{ color: "var(--rf-error, #ef5b5b)", marginLeft: 4 }}>*</span> : null}
      </span>
      {i.help ? <div style={helpStyle}>{i.help}</div> : null}
      <div style={wrapStyle}>
        <span style={prefixStyle} aria-hidden="true">
          $
        </span>
        <input
          type="text"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          style={inputStyle}
          value={String(value ?? "")}
          placeholder={i.placeholder ?? "expression"}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {errors && errors.length > 0
        ? errors.map((err, idx) => (
            <div key={idx} style={errorStyle}>
              {err.message}
            </div>
          ))
        : null}
    </div>
  );
};

export default ExpressionField;
