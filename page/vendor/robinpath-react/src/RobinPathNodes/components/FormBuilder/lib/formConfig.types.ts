/**
 * Shared types for the form-builder JSON config block.
 *
 * The block is persisted in script source between `#<config:start>` and
 * `#<config:end>` markers (each line `#`-prefixed so the interpreter
 * ignores them as comments). See configBlock.ts for parse/serialize.
 *
 * Field shape is intentionally a superset of the core-react `ScriptInput`,
 * so the preview pane can render directly via `<ScriptForm>` without an
 * adapter step.
 */

/** Discriminator for input rendering — same set the runtime ScriptForm
 * supports. Adding a new kind requires a renderer in core-react. */
export type FormFieldKind = 'string' | 'number' | 'bool' | 'select' | 'credential'

export interface FormField {
  /** Variable name (without `$`). Becomes the script's `$NAME` and the
   *  key in the runtime values map. Must match `[A-Za-z_][A-Za-z0-9_]*`. */
  name: string
  kind: FormFieldKind
  /** User-facing label. Defaults to `name` when absent. */
  label?: string
  /** Long-form help text rendered under the input. */
  description?: string
  /** Placeholder for text/number kinds. */
  placeholder?: string
  /** When true, the field renders a "required" indicator and the runtime
   *  refuses to run if the value is empty. v1 enforcement is UI-only. */
  required?: boolean
  /** Initial value when the user hasn't edited the field yet AND no
   *  `set $VAR as <literal>` line exists. The `set`-line wins when both
   *  are present — the JSON owns shape, source owns value. */
  defaultValue?: unknown
  /** For `kind: 'select'` — list of allowed string values. */
  choices?: string[]
  /** For `kind: 'credential'` — credential-type slug (e.g. "smtp_email")
   *  used to filter the vault picker. Omit for "any credential". */
  typeFilter?: string
}

/** Config-level metadata. None of these are runtime-meaningful — they
 *  describe the config block to humans (and the list/search UI). Kept
 *  flat instead of namespaced so the JSON stays cheap to read by hand.
 *
 *  Display-only in v1; they are NOT mirrored into `@title`/`@desc`
 *  decorators because those belong to the automation as a whole, not
 *  to the config block. v2 may add submit-button copy, success-message
 *  text, schedule hints, etc. — anything portable and non-runtime.
 *
 *  Adding a new key here is safe: `serializeConfigBlock` round-trips
 *  unknown `meta.*` keys, so older clients ignore them gracefully. */
export interface FormMeta {
  /** Short heading shown above the rendered form. */
  title?: string
  /** Sentence or two of context for the operator filling the form. */
  description?: string
}

export interface FormConfig {
  /** Format version. v1. Bumped only when the JSON shape changes
   *  incompatibly; minor additions remain version 1. */
  version: 1
  meta?: FormMeta
  fields: FormField[]
  /** FNV-1a hash of `name+kind` tuples in order. Recomputed on every
   *  serialize. On parse, mismatch with the just-recomputed hash means
   *  the block was hand-edited — UI surfaces a "re-sync?" banner. */
  hash: string
}

/** Result of `parseConfigBlock`. Three distinguishable cases:
 *  - `{ config, raw }`           → block parsed cleanly
 *  - `{ config: null, raw: null }` → no block in source (use decorator fallback)
 *  - `{ config: null, raw, error }` → block present but malformed (warn + fall back)
 */
export interface ParseResult {
  config: FormConfig | null
  raw: string | null
  error?: string
}
