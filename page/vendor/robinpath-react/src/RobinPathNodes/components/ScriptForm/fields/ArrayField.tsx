/**
 * ArrayField — kind: "array"
 *
 * Repeatable list. Each row gets an inline editor chosen by
 * `input.itemKind`:
 *   - "string" / undefined  → plain text input
 *   - "number"              → numeric input
 *   - other                 → JSON-encoded text input (with hint)
 *
 * Rows can be added (`+ Add row`) and removed (trash button). The
 * value is always an array indexed by row position. v1 has no
 * drag-to-reorder — hosts that need it can override
 * `customRenderers["array"]`.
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

const itemRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
};

const itemInputStyle: React.CSSProperties = {
  flex: 1,
  padding: "6px 8px",
  fontFamily: "inherit",
  fontSize: 13,
  background: "var(--rf-input-bg, #1f1f24)",
  color: "var(--rf-text, #e6e6ec)",
  border: "1px solid var(--rf-border, #353541)",
  borderRadius: 4,
};

const monoInputStyle: React.CSSProperties = {
  ...itemInputStyle,
  fontFamily:
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  fontSize: 12,
};

const removeBtnStyle: React.CSSProperties = {
  padding: "4px 8px",
  fontSize: 14,
  background: "transparent",
  color: "var(--rf-text-dim, #8a8a96)",
  border: "1px solid var(--rf-border, #353541)",
  borderRadius: 4,
  cursor: "pointer",
};

const addBtnStyle: React.CSSProperties = {
  alignSelf: "flex-start",
  padding: "4px 10px",
  fontSize: 12,
  background: "transparent",
  color: "var(--rf-accent-blue, #5b8ef0)",
  border: "1px dashed var(--rf-border, #353541)",
  borderRadius: 4,
  cursor: "pointer",
};

const hintStyle: React.CSSProperties = {
  fontSize: 10,
  color: "var(--rf-text-dim, #8a8a96)",
  fontStyle: "italic",
};

function defaultItem(itemKind: string | undefined): unknown {
  switch (itemKind) {
    case "number":
      return 0;
    case "bool":
      return false;
    default:
      return "";
  }
}

const ArrayField: React.FC<FieldRendererProps> = ({ input, value, onChange, errors }) => {
  const i = input as ScriptInput & {
    required?: boolean;
    help?: string;
    itemKind?: string;
    itemLabel?: string;
  };
  const itemKind = i.itemKind ?? "string";
  const items: unknown[] = Array.isArray(value) ? [...(value as unknown[])] : [];

  const updateAt = (idx: number, next: unknown) => {
    const copy = [...items];
    copy[idx] = next;
    onChange(copy);
  };

  const removeAt = (idx: number) => {
    const copy = [...items];
    copy.splice(idx, 1);
    onChange(copy);
  };

  const addRow = () => {
    onChange([...items, defaultItem(itemKind)]);
  };

  const renderItemInput = (item: unknown, idx: number) => {
    if (itemKind === "string") {
      return (
        <input
          type="text"
          style={itemInputStyle}
          value={String(item ?? "")}
          onChange={(e) => updateAt(idx, e.target.value)}
        />
      );
    }
    if (itemKind === "number") {
      return (
        <input
          type="number"
          style={itemInputStyle}
          value={item === undefined || item === null ? "" : String(item)}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") return updateAt(idx, undefined);
            const n = Number(raw);
            updateAt(idx, Number.isFinite(n) ? n : raw);
          }}
        />
      );
    }
    // Complex item — JSON-encoded text. Host can override with a
    // richer renderer via `customRenderers["array"]`.
    let display: string;
    try {
      display = typeof item === "string" ? item : JSON.stringify(item);
    } catch {
      display = String(item);
    }
    return (
      <input
        type="text"
        style={monoInputStyle}
        value={display}
        onChange={(e) => {
          const raw = e.target.value;
          try {
            updateAt(idx, JSON.parse(raw));
          } catch {
            updateAt(idx, raw);
          }
        }}
      />
    );
  };

  return (
    <div style={rowStyle}>
      <span style={labelStyle}>
        {i.label}
        {i.required ? <span style={{ color: "var(--rf-error, #ef5b5b)", marginLeft: 4 }}>*</span> : null}
      </span>
      {i.help ? <div style={helpStyle}>{i.help}</div> : null}
      {itemKind !== "string" && itemKind !== "number" ? (
        <div style={hintStyle}>(complex item — use code editor)</div>
      ) : null}

      {items.map((item, idx) => (
        <div key={idx} style={itemRowStyle}>
          {renderItemInput(item, idx)}
          <button
            type="button"
            style={removeBtnStyle}
            aria-label={`Remove ${i.itemLabel ?? "row"} ${idx + 1}`}
            onClick={() => removeAt(idx)}
          >
            🗑
          </button>
        </div>
      ))}

      <button type="button" style={addBtnStyle} onClick={addRow}>
        + Add {i.itemLabel ?? "row"}
      </button>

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

export default ArrayField;
