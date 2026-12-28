/**
 * DateField — kind: "date"
 *
 * Native `<input type="date">`. Value is always an ISO `YYYY-MM-DD`
 * string (or empty string when cleared). No timezone math needed —
 * `<input type=date>` already speaks this format.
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

const inputStyle: React.CSSProperties = {
  padding: "6px 8px",
  fontFamily: "inherit",
  fontSize: 13,
  background: "var(--rf-input-bg, #1f1f24)",
  color: "var(--rf-text, #e6e6ec)",
  border: "1px solid var(--rf-border, #353541)",
  borderRadius: 4,
  width: "100%",
  boxSizing: "border-box",
  colorScheme: "dark",
};

const DateField: React.FC<FieldRendererProps> = ({ input, value, onChange, errors }) => {
  const i = input as ScriptInput & {
    required?: boolean;
    help?: string;
    min?: string;
    max?: string;
  };

  return (
    <div style={rowStyle}>
      <span style={labelStyle}>
        {i.label}
        {i.required ? <span style={{ color: "var(--rf-error, #ef5b5b)", marginLeft: 4 }}>*</span> : null}
      </span>
      {i.help ? <div style={helpStyle}>{i.help}</div> : null}
      <input
        type="date"
        style={inputStyle}
        value={typeof value === "string" ? value : ""}
        min={i.min}
        max={i.max}
        onChange={(e) => onChange(e.target.value)}
      />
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

export default DateField;
