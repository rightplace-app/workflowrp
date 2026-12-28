/**
 * ResourceField — kind: "resource"
 *
 * Renders a `<select>` whose options are resolved by calling the
 * host-supplied `fetchResourceOptions(loadFrom, deps)`.
 *
 * Dependency note (intentional v1 limitation):
 *   The `FieldRendererProps` contract only exposes this field's own
 *   `value` — there's no form-wide values map here. So we call
 *   `fetchResourceOptions(input.loadFrom, {})` with EMPTY deps. The
 *   visibility / dependency agent (agent 4) is building a
 *   `useDependencyResolver` hook that the host wires up; until then,
 *   resource fields with `dependsOn` declared will be resolved with
 *   no deps, which the host's `fetchResourceOptions` is expected to
 *   handle (e.g. by returning everything, or by 400-ing). Hosts that
 *   need the deps wired today can override
 *   `customRenderers["resource"]` and pass the deps themselves.
 *
 * If `loadFrom` is missing we render a disabled placeholder. While
 * the fetch is in flight we render a disabled "Loading…" select.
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

const selectStyle: React.CSSProperties = {
  padding: "6px 8px",
  fontFamily: "inherit",
  fontSize: 13,
  background: "var(--rf-input-bg, #1f1f24)",
  color: "var(--rf-text, #e6e6ec)",
  border: "1px solid var(--rf-border, #353541)",
  borderRadius: 4,
  width: "100%",
  boxSizing: "border-box",
};

const inputStyle: React.CSSProperties = {
  ...selectStyle,
  fontStyle: "italic",
  color: "var(--rf-text-dim, #8a8a96)",
};

interface Option {
  value: string;
  label: string;
}

const ResourceField: React.FC<FieldRendererProps> = ({
  input,
  value,
  onChange,
  fetchResourceOptions,
  errors,
}) => {
  const i = input as ScriptInput & {
    required?: boolean;
    help?: string;
    loadFrom?: string;
    dependsOn?: string[];
    placeholder?: string;
  };

  const [options, setOptions] = React.useState<Option[] | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!i.loadFrom || !fetchResourceOptions) {
      setOptions(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    // v1: no deps — see header comment.
    fetchResourceOptions(i.loadFrom, {})
      .then((opts) => {
        if (cancelled) return;
        setOptions(opts ?? []);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : String(err));
        setOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [i.loadFrom, fetchResourceOptions]);

  const labelNode = (
    <span style={labelStyle}>
      {i.label}
      {i.required ? <span style={{ color: "var(--rf-error, #ef5b5b)", marginLeft: 4 }}>*</span> : null}
    </span>
  );

  if (!i.loadFrom) {
    return (
      <div style={rowStyle}>
        {labelNode}
        {i.help ? <div style={helpStyle}>{i.help}</div> : null}
        <input style={inputStyle} disabled value="(no loadFrom configured)" readOnly />
      </div>
    );
  }

  if (loading || options === null) {
    return (
      <div style={rowStyle}>
        {labelNode}
        {i.help ? <div style={helpStyle}>{i.help}</div> : null}
        <input style={inputStyle} disabled value="Loading…" readOnly />
      </div>
    );
  }

  return (
    <div style={rowStyle}>
      {labelNode}
      {i.help ? <div style={helpStyle}>{i.help}</div> : null}
      <select
        style={selectStyle}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">
          {options.length === 0 ? "(no options)" : i.placeholder ?? "Select…"}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {loadError ? <div style={errorStyle}>Failed to load: {loadError}</div> : null}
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

export default ResourceField;
