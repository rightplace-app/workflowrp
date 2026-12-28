/**
 * DateTimeField — kind: "datetime"
 *
 * Native `<input type="datetime-local">`. The browser speaks
 * `YYYY-MM-DDTHH:mm` (no timezone) but our value contract is full
 * ISO 8601 (with `Z`). We convert at the boundary:
 *   - on render, slice the local-time portion off the ISO value
 *   - on change, build a Date from the local string and emit `.toISOString()`
 *
 * Empty string clears the value.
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

/** Convert ISO 8601 → `YYYY-MM-DDTHH:mm` for `<input type=datetime-local>`. */
function isoToLocalInput(iso: unknown): string {
  if (typeof iso !== "string" || iso === "") return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

/** Convert `YYYY-MM-DDTHH:mm` (local) → ISO 8601 with Z. */
function localInputToIso(local: string): string {
  if (!local) return "";
  const d = new Date(local);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString();
}

const DateTimeField: React.FC<FieldRendererProps> = ({ input, value, onChange, errors }) => {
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
        type="datetime-local"
        style={inputStyle}
        value={isoToLocalInput(value)}
        min={i.min ? isoToLocalInput(i.min) : undefined}
        max={i.max ? isoToLocalInput(i.max) : undefined}
        onChange={(e) => {
          const next = e.target.value;
          if (!next) return onChange("");
          onChange(localInputToIso(next));
        }}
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

export default DateTimeField;
