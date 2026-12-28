/**
 * Manifest-driven form renderer.
 *
 * Renders a form from a `ScriptManifest` (extracted via
 * `rp.extractScriptManifest(script)`). Each `@type` input becomes one
 * field; the user's values come back as `Record<string, unknown>` keyed
 * by input name (without the `$` prefix).
 *
 * The host wires this to a runtime: pass `listCredentials` so the
 * `credential` kind can render a picker, then on submit pass the
 * values to `rp.setVariable(name, value)` + `rp.executeScript(script)`.
 *
 * No runtime dependency on `@robinpath/core` — the manifest type is
 * imported as `type` only, so this component renders fine even if the
 * host is on a different runtime version.
 *
 * ## Pluggable renderers
 *
 * The 5 stock kinds (`credential`, `string`, `number`, `bool`, `select`)
 * are exposed as `BUILT_IN_FIELD_RENDERERS`. Hosts can extend the form
 * with `customRenderers={{ multiline: MyMultilineRenderer, ... }}`.
 *
 * Note: `@type secret` was intentionally removed in favor of
 * `@type credential`. Long-lived secrets belong in the encrypted vault,
 * resolved at runtime via `credential.get`. For one-shot ephemeral
 * input (2FA codes, CAPTCHAs), hosts can register a custom kind.
 *
 * Resolution order per input:
 *   1. `customRenderers[input.kind]`
 *   2. `BUILT_IN_FIELD_RENDERERS[input.kind]`
 *   3. fallback text input that surfaces an "(unknown kind: X)" warning
 *
 * Visibility: pass `visibilityResolver(input, values) => boolean` to skip
 * inputs whose conditions aren't met. The resolver itself is owned by the
 * host (so it can read `showIf` / `dependsOn` from manifest extensions);
 * this component just consults it.
 *
 * Errors: pass a flat `errors` array; the form filters per input and
 * hands each renderer only the errors for its own field.
 */

import React from "react";
import type { ScriptManifest, ScriptInput } from "@robinpath/core";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { useFilteredManifest } from "./useFilteredManifest";
import type {
  FieldRenderer,
  FieldRendererProps,
  FieldRendererRegistry,
  ValidationError,
  CredentialOption,
} from "./registry";

export type { CredentialOption, ValidationError } from "./registry";

export interface ScriptFormProps {
  manifest: ScriptManifest;
  values: Record<string, unknown>;
  onChange: (values: Record<string, unknown>) => void;
  /**
   * Optional callback to list credentials for `kind="credential"` inputs.
   * If omitted, credential inputs render as a plain text field for the slug.
   * The `typeFilter` is forwarded so the host can scope the picker.
   */
  listCredentials?: (typeFilter?: string) => Promise<CredentialOption[]>;
  /**
   * Closes the loop on credential pickers — when set, every credential
   * input renders a "+ Create" button that calls this callback. The host
   * is responsible for opening its credential-creation UI (e.g. the WP
   * plugin's `SimpleSecretModal`); the resolved value is auto-selected
   * in the picker. Returning `null` (user cancelled) leaves the picker
   * unchanged.
   */
  onCreateCredential?: (typeFilter?: string) => Promise<CredentialOption | null>;
  /**
   * Optional callback resource-picker renderers can use to fetch options
   * from a host-resolved `loadFrom` callable. Forwarded verbatim to every
   * renderer; the form does not invoke it.
   */
  fetchResourceOptions?: (
    loadFrom: string,
    deps: Record<string, unknown>,
  ) => Promise<Array<{ value: string; label: string }>>;
  /**
   * Optional submit button. When provided, the form wraps inputs in a
   * `<form>` and the submit button fires `onSubmit(values)`. Without it,
   * the parent decides when to commit.
   */
  onSubmit?: (values: Record<string, unknown>) => void;
  submitLabel?: string;
  className?: string;
  /**
   * Plug in extra field renderers keyed by `ScriptInput.kind`. A custom
   * renderer for a kind already in `BUILT_IN_FIELD_RENDERERS` overrides
   * the built-in.
   */
  customRenderers?: FieldRendererRegistry;
  /**
   * Per-input validation errors. Filtered to the matching `inputName`
   * before being passed to a renderer.
   */
  errors?: ValidationError[];
  /**
   * Decide whether an input is visible. When omitted, every input shows.
   * When provided, inputs returning `false` are filtered out before
   * rendering. The resolver runs against the LIVE `values` map.
   */
  visibilityResolver?: (input: ScriptInput, values: Record<string, unknown>) => boolean;
}

/**
 * Resolve a default for an input that has no value yet. Honours the
 * `defaultValue` declared in `@type` and falls back to a kind-appropriate
 * empty value.
 */
function defaultFor(input: ScriptInput): unknown {
  if (input.defaultValue !== undefined) return input.defaultValue;
  switch (input.kind) {
    case "number":
      return 0;
    case "bool":
      return false;
    case "select":
      return input.choices?.[0] ?? "";
    case "credential":
      return "";
    default:
      return "";
  }
}

/**
 * Coerce a form input string to the declared input kind. The runtime
 * accepts `setVariable(name, string)` for everything, but coercing here
 * means scripts that do `$retries + 1` don't have to defensively cast.
 */
function coerceValue(input: ScriptInput, raw: string): unknown {
  switch (input.kind) {
    case "number": {
      if (raw === "") return undefined;
      const n = Number(raw);
      return Number.isFinite(n) ? n : raw;
    }
    case "bool":
      return raw === "true" || raw === "1" || raw === "on";
    default:
      return raw;
  }
}

/** Cache of credential listings, keyed by typeFilter (or "*" for all). */
function useCredentials(
  inputs: ScriptInput[],
  listCredentials: ScriptFormProps["listCredentials"],
): Record<string, CredentialOption[]> {
  const [byFilter, setByFilter] = React.useState<Record<string, CredentialOption[]>>({});

  React.useEffect(() => {
    if (!listCredentials) return;
    const filters = new Set<string>();
    for (const i of inputs) {
      if (i.kind === "credential") filters.add(i.typeFilter ?? "*");
    }
    if (filters.size === 0) return;

    let cancelled = false;
    (async () => {
      const next: Record<string, CredentialOption[]> = {};
      await Promise.all(
        Array.from(filters).map(async (f) => {
          try {
            const list = await listCredentials(f === "*" ? undefined : f);
            next[f] = list ?? [];
          } catch {
            next[f] = [];
          }
        }),
      );
      if (!cancelled) setByFilter(next);
    })();

    return () => {
      cancelled = true;
    };
  }, [inputs, listCredentials]);

  return byFilter;
}

const inputRowStyle: React.CSSProperties = {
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

const descStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--rf-text-dim, #8a8a96)",
  marginTop: -2,
};

const errorStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--rf-text-error, #f06b6b)",
  marginTop: 2,
};

const requiredStarStyle: React.CSSProperties = {
  color: "var(--rf-text-error, #f06b6b)",
  marginLeft: 4,
};

const helpStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--rf-text-dim, #a8a8b3)",
  marginTop: 2,
  fontStyle: "italic",
};

/**
 * Shared label block reused by every built-in renderer. Renders:
 *   - the input label
 *   - a red asterisk if `required: true`
 *   - the optional `description` (line under label)
 *   - the optional `help` text (smaller, italic)
 *
 * Fields under fields/ have their own label rendering — they were
 * built before this unified one existed. Both look similar.
 */
const FieldLabel: React.FC<{ input: ScriptInput }> = ({ input }) => (
  <span style={labelStyle}>
    {input.label}
    {input.required ? <span style={requiredStarStyle}>*</span> : null}
    {input.description ? <div style={descStyle}>{input.description}</div> : null}
    {input.help ? <div style={helpStyle}>{input.help}</div> : null}
  </span>
);

/** Shared inline error list reused by every built-in renderer. */
const FieldErrors: React.FC<{ errors?: FieldRendererProps["errors"] }> = ({ errors }) => {
  if (!errors || errors.length === 0) return null;
  return (
    <div>
      {errors.map((e, i) => (
        <div key={`${e.rule}-${i}`} style={errorStyle}>
          {e.message}
        </div>
      ))}
    </div>
  );
};

const sectionHeaderStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: "var(--rf-text-main, #ddd)",
  textTransform: "uppercase",
  letterSpacing: 0.5,
  marginTop: 16,
  marginBottom: 4,
  paddingBottom: 6,
  borderBottom: "1px solid var(--rf-border-dim, #2a2a2a)",
};

const sectionDescStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--rf-text-dim, #888)",
  marginTop: -2,
  marginBottom: 8,
  fontWeight: 400,
  textTransform: "none",
  letterSpacing: 0,
};

const infoBlockStyle: React.CSSProperties = {
  fontSize: 12,
  color: "var(--rf-text-dim, #a8a8b3)",
  background: "rgba(91, 142, 240, 0.06)",
  borderLeft: "3px solid var(--rf-accent-blue, #5b8ef0)",
  padding: "8px 10px",
  margin: "8px 0",
  borderRadius: 3,
  lineHeight: 1.5,
};

/**
 * Group inputs by section, interleave info blocks, and render section
 * headers in declaration order. Inputs without a section render first
 * (the "ungrouped" / pre-header batch).
 *
 * Section visibility is evaluated against the live `values` map using
 * the same resolver the form uses for individual inputs.
 */
function renderGroupedBody(
  manifest: ScriptManifest,
  values: Record<string, unknown>,
  visibilityResolver: ((input: ScriptInput, values: Record<string, unknown>) => boolean) | undefined,
  renderField: (input: ScriptInput) => React.ReactNode,
): React.ReactNode {
  const sections = manifest.sections ?? [];
  const infos = manifest.infos ?? [];
  // Bucket inputs by section name (or "" for ungrouped).
  const inputsBySection = new Map<string, ScriptInput[]>();
  for (const input of manifest.inputs) {
    const key = input.section ?? "";
    const list = inputsBySection.get(key) ?? [];
    list.push(input);
    inputsBySection.set(key, list);
  }
  const infosBySection = new Map<string, string[]>();
  for (const info of infos) {
    const key = info.section ?? "";
    const list = infosBySection.get(key) ?? [];
    list.push(info.text);
    infosBySection.set(key, list);
  }

  // Section visibility — reuse the same resolver shape by faking a
  // ScriptInput-like object. If the resolver isn't provided, sections
  // are always visible.
  const sectionVisible = (s: { name: string; showWhen?: string; hideWhen?: string }): boolean => {
    if (!visibilityResolver) return true;
    return visibilityResolver(
      { kind: "section", name: s.name, label: s.name, showWhen: s.showWhen, hideWhen: s.hideWhen } as ScriptInput,
      values,
    );
  };

  const renderSectionContents = (sectionName: string): React.ReactNode => {
    const sectionInputs = inputsBySection.get(sectionName) ?? [];
    const sectionInfos = infosBySection.get(sectionName) ?? [];
    return (
      <>
        {sectionInfos.map((text, i) => (
          <div key={`info-${sectionName}-${i}`} style={infoBlockStyle}>
            {text}
          </div>
        ))}
        {sectionInputs.map(renderField)}
      </>
    );
  };

  return (
    <>
      {/* Ungrouped (pre-section) batch first */}
      {(inputsBySection.get("")?.length ?? 0) > 0 || (infosBySection.get("")?.length ?? 0) > 0
        ? renderSectionContents("")
        : null}

      {/* Each declared section */}
      {sections.map((section) => {
        if (!sectionVisible(section)) return null;
        const hasContent =
          (inputsBySection.get(section.name)?.length ?? 0) > 0 ||
          (infosBySection.get(section.name)?.length ?? 0) > 0;
        if (!hasContent) return null;
        return (
          <div key={`section-${section.name}`}>
            <div style={sectionHeaderStyle}>{section.name}</div>
            {section.description ? <div style={sectionDescStyle}>{section.description}</div> : null}
            {renderSectionContents(section.name)}
          </div>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
// Built-in renderers — one per supported kind. Each is a self-contained
// `FieldRenderer` so hosts can swap any of them out via `customRenderers`.
// ---------------------------------------------------------------------------

const CredentialRenderer: FieldRenderer = ({ input, value, onChange, listCredentials, onCreateCredential, errors }) => {
  const filter = input.typeFilter ?? "*";
  const [options, setOptions] = React.useState<CredentialOption[] | null>(null);
  // Tracks the in-flight "+ Create" call so the button can show a
  // disabled/loading state while the host's modal is open. Without
  // it, repeated clicks during the open modal would queue up.
  const [creating, setCreating] = React.useState(false);

  // Stable refresh fn so both the mount effect and the post-create
  // refresh path go through the same code. Returning the list lets
  // the create handler auto-select the new row even if SWR's refresh
  // hasn't propagated yet.
  const refresh = React.useCallback(async (): Promise<CredentialOption[]> => {
    if (!listCredentials) return [];
    try {
      const list = await listCredentials(input.typeFilter);
      return list ?? [];
    } catch {
      return [];
    }
  }, [listCredentials, input.typeFilter]);

  React.useEffect(() => {
    if (!listCredentials) {
      setOptions(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const list = await refresh();
      if (!cancelled) setOptions(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [listCredentials, refresh, filter]);

  const handleCreate = React.useCallback(async () => {
    if (!onCreateCredential || creating) return;
    setCreating(true);
    try {
      const created = await onCreateCredential(input.typeFilter);
      if (!created) return; // User cancelled — leave selection unchanged.
      // Re-fetch the list so the new row appears; auto-select it so
      // the user can move on without a second click. Optimistic-append
      // would also work, but we prefer the source-of-truth re-fetch
      // since the modal might have created a row with a normalized
      // slug different from what the host echoed back.
      const list = await refresh();
      setOptions(list);
      onChange(created.slug);
    } finally {
      setCreating(false);
    }
  }, [onCreateCredential, creating, input.typeFilter, refresh, onChange]);

  // No host listCredentials at all → degrade to plain text input. This
  // is the rare case where the host doesn't support credential picking
  // (e.g. a stub renderer). Hosts that pass listCredentials always go
  // through the Select path below — even before options load — so the
  // first paint matches the post-load layout (no input→select flash).
  if (!listCredentials) {
    return (
      <div style={inputRowStyle}>
        <FieldLabel input={input} />
        <div style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
          <div style={{ flex: 1 }}>
            <Input
              value={String(value ?? "")}
              onChange={(e) => onChange(e.target.value)}
              placeholder={input.typeFilter ? `${input.typeFilter} credential slug` : "credential slug"}
            />
          </div>
          {onCreateCredential && (
            <CreateCredentialButton onClick={handleCreate} disabled={creating} />
          )}
        </div>
        <FieldErrors errors={errors} />
      </div>
    );
  }

  // Host supports the picker. Render the Select unconditionally — even
  // while options is still loading (`null`) — so the first paint already
  // looks like the final state. Without this, the renderer briefly
  // shows a text input on mount and visibly snaps to a select once the
  // listCredentials promise resolves.
  const isLoading = options === null;
  const opts = options ?? [];
  return (
    <div style={inputRowStyle}>
      <FieldLabel input={input} />
      <div style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
        <div style={{ flex: 1 }}>
          <Select
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value)}
            disabled={isLoading}
          >
            <option value="">
              {isLoading
                ? "Loading…"
                : opts.length === 0
                  ? "(no credentials — use + Create)"
                  : "Select…"}
            </option>
            {opts.map((o) => (
              <option key={o.slug} value={o.slug}>
                {o.label ? `${o.label} (${o.slug})` : `${o.slug} — ${o.type}`}
              </option>
            ))}
          </Select>
        </div>
        {onCreateCredential && (
          <CreateCredentialButton onClick={handleCreate} disabled={creating || isLoading} />
        )}
      </div>
      <FieldErrors errors={errors} />
    </div>
  );
};

/**
 * Slim "+ Create" button — kept inline so the renderer stays a single
 * unit. Style is intentionally subdued so it doesn't compete with the
 * field's primary control. Hosts that want a different affordance can
 * supply a custom CredentialRenderer via `customRenderers.credential`.
 */
const CreateCredentialButton: React.FC<{ onClick: () => void; disabled?: boolean }> = ({ onClick, disabled }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title="Create a new credential"
    style={{
      flexShrink: 0,
      padding: "0 10px",
      fontSize: 12,
      fontWeight: 500,
      color: disabled ? "var(--rf-text-dim, #888)" : "var(--rf-accent, #4a90e2)",
      background: "transparent",
      border: "1px solid var(--rf-border, #d0d0d8)",
      borderRadius: 4,
      cursor: disabled ? "wait" : "pointer",
      whiteSpace: "nowrap",
    }}
  >
    {disabled ? "…" : "+ Create"}
  </button>
);

const SelectRenderer: FieldRenderer = ({ input, value, onChange, errors }) => {
  const choices = input.choices ?? [];
  return (
    <div style={inputRowStyle}>
      <FieldLabel input={input} />
      <Select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
        {choices.map((c) => {
          const v = typeof c === "string" ? c : c.value;
          const label = typeof c === "string" ? c : c.label;
          return (
            <option key={v} value={v}>
              {label}
            </option>
          );
        })}
      </Select>
      <FieldErrors errors={errors} />
    </div>
  );
};

const BoolRenderer: FieldRenderer = ({ input, value, onChange, errors }) => (
  <div style={{ ...inputRowStyle, flexDirection: "row", alignItems: "center", gap: 10 }}>
    <input
      type="checkbox"
      checked={Boolean(value)}
      onChange={(e) => onChange(e.target.checked)}
    />
    <FieldLabel input={input} />
    <FieldErrors errors={errors} />
  </div>
);

const StringRenderer: FieldRenderer = ({ input, value, onChange, errors }) => (
  <div style={inputRowStyle}>
    <FieldLabel input={input} />
    <Input
      type="text"
      value={String(value ?? "")}
      placeholder={input.placeholder}
      onChange={(e) => onChange(coerceValue(input, e.target.value))}
    />
    <FieldErrors errors={errors} />
  </div>
);

const NumberRenderer: FieldRenderer = ({ input, value, onChange, errors }) => (
  <div style={inputRowStyle}>
    <FieldLabel input={input} />
    <Input
      type="number"
      value={String(value ?? "")}
      placeholder={input.placeholder}
      min={input.min}
      max={input.max}
      onChange={(e) => onChange(coerceValue(input, e.target.value))}
    />
    <FieldErrors errors={errors} />
  </div>
);

/**
 * Stock registry covering every `@type` kind the parser knows about today.
 * Hosts can override any entry by passing the same key in `customRenderers`.
 *
 * Keep this map closed-over the renderer components above; agent 3 owns
 * adding new kinds (multiline, json, resource, …) and will extend the
 * registry from outside this module.
 */
export const BUILT_IN_FIELD_RENDERERS: FieldRendererRegistry = {
  credential: CredentialRenderer,
  string: StringRenderer,
  number: NumberRenderer,
  bool: BoolRenderer,
  select: SelectRenderer,
};

/**
 * Fallback renderer used when no entry matches `input.kind`. Renders a
 * plain text input plus an inline warning so the missing kind is obvious
 * during development without breaking the form.
 */
const UnknownKindRenderer: FieldRenderer = ({ input, value, onChange, errors }) => (
  <div style={inputRowStyle}>
    <FieldLabel input={input} />
    <Input
      type="text"
      value={String(value ?? "")}
      onChange={(e) => onChange(e.target.value)}
    />
    <div style={{ ...descStyle, color: "var(--rf-text-warn, #d6a85e)" }}>
      (unknown kind: {input.kind})
    </div>
    <FieldErrors errors={errors} />
  </div>
);

export const ScriptForm: React.FC<ScriptFormProps> = ({
  manifest,
  values,
  onChange,
  listCredentials,
  onCreateCredential,
  fetchResourceOptions,
  onSubmit,
  submitLabel = "Run",
  className,
  customRenderers,
  errors,
  visibilityResolver,
}) => {
  const filteredManifest = useFilteredManifest(manifest, values, visibilityResolver);

  // Pre-fetch credentials so the host gets the same eager-load behaviour
  // as before even when the credential renderer is overridden. Built-in
  // CredentialRenderer also fetches on mount; React's useEffect dedupes
  // identical requests through the shared `listCredentials` cache layer
  // hosts typically use.
  useCredentials(filteredManifest.inputs, listCredentials);

  const setField = React.useCallback(
    (name: string, value: unknown) => {
      onChange({ ...values, [name]: value });
    },
    [values, onChange],
  );

  const errorsByName = React.useMemo(() => {
    const map: Record<string, Array<{ message: string; rule: string }>> = {};
    if (!errors) return map;
    for (const e of errors) {
      const list = map[e.inputName] ?? (map[e.inputName] = []);
      list.push({ message: e.message, rule: e.rule });
    }
    return map;
  }, [errors]);

  const renderField = (input: ScriptInput) => {
    const Renderer: FieldRenderer =
      customRenderers?.[input.kind] ??
      BUILT_IN_FIELD_RENDERERS[input.kind] ??
      UnknownKindRenderer;

    const current = values[input.name] ?? defaultFor(input);
    const fieldErrors = errorsByName[input.name];

    return (
      <Renderer
        key={input.name}
        input={input}
        value={current}
        onChange={(next) => setField(input.name, next)}
        listCredentials={listCredentials}
        onCreateCredential={onCreateCredential}
        fetchResourceOptions={fetchResourceOptions}
        errors={fieldErrors}
      />
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit?.(values);
  };

  const body = (
    <>
      {filteredManifest.title || filteredManifest.description ? (
        <div style={{ marginBottom: 16 }}>
          {filteredManifest.title ? (
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>{filteredManifest.title}</div>
          ) : null}
          {filteredManifest.description ? (
            <div style={{ fontSize: 12, color: "var(--rf-text-dim, #a8a8b3)" }}>{filteredManifest.description}</div>
          ) : null}
        </div>
      ) : null}

      {filteredManifest.inputs.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--rf-text-dim, #8a8a96)" }}>
          This script declares no inputs. Run as-is.
        </div>
      ) : (
        renderGroupedBody(filteredManifest, values, visibilityResolver, renderField)
      )}

      {onSubmit ? (
        <button
          type="submit"
          style={{
            marginTop: 12,
            padding: "8px 16px",
            background: "var(--rf-accent-blue, #5b8ef0)",
            color: "white",
            border: "none",
            borderRadius: 4,
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          {submitLabel}
        </button>
      ) : null}
    </>
  );

  return onSubmit ? (
    <form className={className} onSubmit={handleSubmit}>
      {body}
    </form>
  ) : (
    <div className={className}>{body}</div>
  );
};

export default ScriptForm;
