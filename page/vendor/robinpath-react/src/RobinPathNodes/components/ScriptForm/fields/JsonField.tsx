/**
 * JsonField — kind: "json"
 *
 * Monospace `<textarea>` that parses on every keystroke. We keep the
 * raw text in local state so users don't lose keystrokes while the
 * buffer is mid-edit and unparseable. On a successful parse we fire
 * `onChange(parsed)`; on a parse failure we surface the error inline
 * but DO NOT clobber upstream value.
 *
 * Initial display: `JSON.stringify(value, null, 2)`.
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

const textareaStyle: React.CSSProperties = {
  minHeight: 120,
  padding: "8px 10px",
  fontFamily:
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  fontSize: 12,
  background: "var(--rf-input-bg, #1f1f24)",
  color: "var(--rf-text, #e6e6ec)",
  border: "1px solid var(--rf-border, #353541)",
  borderRadius: 4,
  resize: "vertical",
  width: "100%",
  boxSizing: "border-box",
};

function safeStringify(v: unknown): string {
  if (v === undefined) return "";
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

const JsonField: React.FC<FieldRendererProps> = ({ input, value, onChange, errors }) => {
  const i = input as ScriptInput & {
    required?: boolean;
    placeholder?: string;
    help?: string;
  };

  // Local raw text. Initialised from `value`. We intentionally do NOT
  // re-sync on every value change because that would clobber keystrokes
  // — we only re-sync if the upstream value object reference changes
  // and the local text is currently parseable to a different shape.
  const [text, setText] = React.useState<string>(() => safeStringify(value));
  const [parseError, setParseError] = React.useState<string | null>(null);
  const lastEmittedRef = React.useRef<string>(text);

  React.useEffect(() => {
    const incoming = safeStringify(value);
    if (incoming !== lastEmittedRef.current) {
      setText(incoming);
      setParseError(null);
      lastEmittedRef.current = incoming;
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setText(next);
    if (next.trim() === "") {
      setParseError(null);
      lastEmittedRef.current = next;
      onChange(undefined);
      return;
    }
    try {
      const parsed = JSON.parse(next);
      setParseError(null);
      lastEmittedRef.current = next;
      onChange(parsed);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : String(err));
      // do not propagate broken value upstream
    }
  };

  return (
    <div style={rowStyle}>
      <span style={labelStyle}>
        {i.label}
        {i.required ? <span style={{ color: "var(--rf-error, #ef5b5b)", marginLeft: 4 }}>*</span> : null}
      </span>
      {i.help ? <div style={helpStyle}>{i.help}</div> : null}
      <textarea
        rows={6}
        spellCheck={false}
        style={textareaStyle}
        value={text}
        placeholder={i.placeholder ?? "{ }"}
        onChange={handleChange}
      />
      {parseError ? <div style={errorStyle}>JSON parse error: {parseError}</div> : null}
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

export default JsonField;
