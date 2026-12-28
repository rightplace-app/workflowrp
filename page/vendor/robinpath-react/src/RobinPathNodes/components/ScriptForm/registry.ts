/**
 * Pluggable field-renderer registry for `ScriptForm`.
 *
 * Hosts can extend the form by passing a `customRenderers` map keyed by
 * `ScriptInput.kind`. Each renderer receives a uniform props contract so
 * the form host doesn't need to know what the renderer does — it just
 * forwards the current value, an `onChange`, and (when relevant) credential
 * + resource-loader callbacks.
 *
 * Resolution order in `ScriptForm`:
 *   customRenderers[kind] → BUILT_IN_FIELD_RENDERERS[kind] → fallback text input
 *
 * The contract intentionally leaves room for future kinds (multiline, json,
 * resource pickers, etc.) without changing this surface.
 */

import type React from "react";
import type { ScriptInput } from "@robinpath/core";

/** A single credential entry returned by the host's `listCredentials` callback. */
export interface CredentialOption {
  slug: string;
  type: string;
  label?: string;
}

/** A single resource-picker option returned by the host's `fetchResourceOptions` callback. */
export interface ResourceOption {
  value: string;
  label: string;
}

/**
 * Validation error attached to a particular input. Errors are filtered by
 * the form before being handed to a renderer, so each renderer only sees
 * the errors that belong to its own field.
 */
export interface ValidationError {
  /** The `ScriptInput.name` (without `$`) the error applies to. */
  inputName: string;
  /** Human-readable message rendered next to the field. */
  message: string;
  /** Machine-readable rule id (e.g. "required", "min", "regex"). */
  rule: string;
}

/**
 * Per-field error after the form has filtered by `inputName`. The renderer
 * does not need to look up the input — it already has it.
 */
export interface FieldError {
  message: string;
  rule: string;
}

/**
 * Uniform props contract for every field renderer.
 *
 * Renderers MUST be controlled — call `onChange(next)` whenever the user
 * edits the field. The form owns the values map.
 */
export interface FieldRendererProps {
  input: ScriptInput;
  value: unknown;
  onChange: (next: unknown) => void;
  /** For credential pickers: list registered credentials. */
  listCredentials?: (typeFilter?: string) => Promise<Array<{ slug: string; type: string; label?: string }>>;
  /**
   * Closes the loop on credential pickers — opens the host's "create
   * credential" UI inline, scoped to the current automation if applicable.
   * Resolves to the newly-created credential (so the picker can
   * auto-select it) or `null` when the user cancels. The host owns
   * the modal — the renderer only triggers it.
   *
   * `typeFilter` is forwarded so the host can pre-select the matching
   * credential type (e.g. opening the modal pre-typed as
   * `telegram_bot_token` when the picker is filtered to that type).
   */
  onCreateCredential?: (typeFilter?: string) => Promise<{ slug: string; type: string; label?: string } | null>;
  /**
   * For resource pickers: fetch options from a `loadFrom` callable. The
   * host resolves `loadFrom` (e.g. "slack.listChannels") against its
   * runtime and returns the option list. `deps` is the values of the
   * input's `dependsOn` fields, supplied by the form.
   */
  fetchResourceOptions?: (
    loadFrom: string,
    deps: Record<string, unknown>,
  ) => Promise<Array<{ value: string; label: string }>>;
  /** Errors for THIS field — already filtered. Render them inline. */
  errors?: Array<{ message: string; rule: string }>;
}

/** A field renderer is just a React component over `FieldRendererProps`. */
export type FieldRenderer = React.ComponentType<FieldRendererProps>;

/** Map of `ScriptInput.kind` → renderer. */
export type FieldRendererRegistry = Record<string, FieldRenderer>;
