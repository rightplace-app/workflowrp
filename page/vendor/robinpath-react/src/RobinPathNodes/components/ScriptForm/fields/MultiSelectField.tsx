/**
 * MultiSelectField — kind: "multiselect"
 *
 * Vertical list of checkboxes drawn from `input.choices`. Value is an
 * array of selected strings. Toggling a box emits the new array via
 * `onChange`.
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

const choiceListStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
  padding: "6px 8px",
  border: "1px solid var(--rf-border, #353541)",
  borderRadius: 4,
  background: "var(--rf-input-bg, #1f1f24)",
};

const choiceRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  fontSize: 13,
  color: "var(--rf-text, #e6e6ec)",
  cursor: "pointer",
};

const MultiSelectField: React.FC<FieldRendererProps> = ({ input, value, onChange, errors }) => {
  const i = input as ScriptInput & { required?: boolean; help?: string };
  // Normalize choices into {value, label} pairs so the UI doesn't have
  // to branch on each render. Stored values are always the canonical
  // `value` string, never the display label.
  const choices: Array<{ value: string; label: string }> = (i.choices ?? []).map((c) =>
    typeof c === "string" ? { value: c, label: c } : c,
  );

  const selected: string[] = Array.isArray(value)
    ? (value as unknown[]).map(String)
    : [];

  const toggle = (choiceValue: string) => {
    const set = new Set(selected);
    if (set.has(choiceValue)) set.delete(choiceValue);
    else set.add(choiceValue);
    // Preserve declaration order from `choices` for stable downstream behaviour.
    const next = choices.map((c) => c.value).filter((v) => set.has(v));
    onChange(next);
  };

  return (
    <div style={rowStyle}>
      <span style={labelStyle}>
        {i.label}
        {i.required ? <span style={{ color: "var(--rf-error, #ef5b5b)", marginLeft: 4 }}>*</span> : null}
      </span>
      {i.help ? <div style={helpStyle}>{i.help}</div> : null}
      <div style={choiceListStyle}>
        {choices.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--rf-text-dim, #8a8a96)" }}>
            (no choices declared)
          </div>
        ) : (
          choices.map((choice) => (
            <label key={choice.value} style={choiceRowStyle}>
              <input
                type="checkbox"
                checked={selected.includes(choice.value)}
                onChange={() => toggle(choice.value)}
              />
              <span>{choice.label}</span>
            </label>
          ))
        )}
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

export default MultiSelectField;
