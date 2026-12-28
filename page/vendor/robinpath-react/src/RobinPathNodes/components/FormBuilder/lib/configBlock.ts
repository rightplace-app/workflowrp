/**
 * Form-builder config block: parse, serialize, replace, and mirror.
 *
 * Storage strategy (hybrid mirror — see plan):
 *
 *   1. JSON config block — authoritative for the builder UI.
 *      Markers `#<config:start>` / `#<config:end>`, each body line
 *      `#`-prefixed so the interpreter sees only line comments.
 *
 *   2. Managed region — the regenerated mirror that the runtime reads.
 *      Markers `#<form:managed:start>` / `#<form:managed:end>`. Owned
 *      entirely by the builder; replaced atomically on every save.
 *      Contains the canonical `@type / @label / @placeholder / @help /
 *      @choices` decorators + `set $VAR as <literal>` lines so:
 *        - cron / webhook runs (no form fill) get sane defaults
 *        - `parseInputsFromSource` keeps producing a manifest, so the
 *          older Settings → Inputs page still works
 *
 * "set-line wins for values": before regenerating the managed region we
 * read each field's existing `set $VAR as <literal>` from the entire
 * source (managed region or hand-written) and use that as the new
 * literal — JSON owns *shape*, the source owns *value*. So a power-user
 * tweak to a default in the Code tab survives the next builder Save.
 */

import type { ScriptInput } from '@robinpath/core-react'
import type { FormConfig, FormField, ParseResult } from './formConfig.types'
import { formatLiteral, readCurrentValue } from './sourceRewrite'

const CONFIG_START = '#<config:start>'
const CONFIG_END = '#<config:end>'
const MANAGED_START = '#<form:managed:start>'
const MANAGED_END = '#<form:managed:end>'

// ─── Hash ───────────────────────────────────────────────────────────

/**
 * FNV-1a 32-bit hash over `name+kind` tuples joined by `|`. Stable
 * across runs — same input always yields the same 8-char hex string.
 *
 * Used to detect hand-edits to the JSON block: a serialized block
 * carries the hash it was written with; on parse we recompute from the
 * parsed contents and compare. A mismatch means someone touched the
 * block by hand and the builder should warn before round-tripping.
 */
export function computeFieldsHash(fields: FormField[]): string {
  const seed = fields.map((f) => `${f.name}:${f.kind}`).join('|')
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

// ─── Parse ──────────────────────────────────────────────────────────

/**
 * Find the first `#<config:start>...#<config:end>` block and parse its
 * `# `-prefixed body as JSON. See `ParseResult` for the three return
 * shapes (clean / absent / malformed).
 */
export function parseConfigBlock(source: string): ParseResult {
  const lines = source.split(/\r?\n/)
  let startIdx = -1
  let endIdx = -1
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]?.trim() ?? ''
    if (startIdx === -1 && trimmed === CONFIG_START) {
      startIdx = i
    } else if (startIdx !== -1 && trimmed === CONFIG_END) {
      endIdx = i
      break
    }
  }
  if (startIdx === -1 || endIdx === -1) {
    return { config: null, raw: null }
  }

  const bodyLines = lines.slice(startIdx + 1, endIdx)
  const raw = bodyLines.join('\n')
  // Strip leading `# ` (or `#` alone) from each line.
  const json = bodyLines
    .map((l) => l.replace(/^\s*#\s?/, ''))
    .join('\n')
    .trim()

  if (json === '') {
    return { config: null, raw, error: 'Config block is empty.' }
  }

  try {
    const parsed = JSON.parse(json)
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.fields)) {
      return { config: null, raw, error: 'Config block is missing a `fields` array.' }
    }
    const config: FormConfig = {
      version: 1,
      fields: parsed.fields.filter(isValidField),
      hash: typeof parsed.hash === 'string' ? parsed.hash : '',
    }
    if (parsed.meta && typeof parsed.meta === 'object') {
      const m = parsed.meta as Record<string, unknown>
      const meta: FormConfig['meta'] = {}
      if (typeof m.title === 'string') meta.title = m.title
      if (typeof m.description === 'string') meta.description = m.description
      if (meta.title !== undefined || meta.description !== undefined) config.meta = meta
    }
    return { config, raw }
  } catch (e) {
    return { config: null, raw, error: e instanceof Error ? e.message : 'Invalid JSON' }
  }
}

function isValidField(x: unknown): x is FormField {
  if (!x || typeof x !== 'object') return false
  const f = x as Record<string, unknown>
  if (typeof f.name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(f.name)) return false
  if (
    f.kind !== 'string' &&
    f.kind !== 'number' &&
    f.kind !== 'bool' &&
    f.kind !== 'select' &&
    f.kind !== 'credential'
  ) {
    return false
  }
  return true
}

// ─── Serialize ──────────────────────────────────────────────────────

/**
 * Emit the canonical `#<config:start>...#<config:end>` block. Always
 * recomputes `hash` so it matches the serialized fields. Prefixes every
 * body line with `# ` so the interpreter ignores them as comments.
 *
 * **Single-line JSON intentional**: the script's visual node view treats
 * each `#`-prefixed line as a separate `comment` node, so a 12-line
 * pretty-printed block would clutter the canvas with 12 useless nodes.
 * One line = one comment node. Diff-readability of the source loses out
 * to canvas usability — the JSON is meant to be edited via the builder
 * anyway, not by hand.
 */
export function serializeConfigBlock(config: FormConfig): string {
  const stable: FormConfig = {
    version: 1,
    fields: config.fields.map(canonicalizeField),
    hash: computeFieldsHash(config.fields),
  }
  if (config.meta) {
    const meta: FormConfig['meta'] = {}
    if (config.meta.title) meta.title = config.meta.title
    if (config.meta.description) meta.description = config.meta.description
    if (meta.title !== undefined || meta.description !== undefined) stable.meta = meta
  }
  const json = JSON.stringify(stable)
  return [CONFIG_START, `# ${json}`, CONFIG_END].join('\n')
}

/** Drop undefined keys + reorder so diffs stay readable. */
function canonicalizeField(f: FormField): FormField {
  const out: FormField = { name: f.name, kind: f.kind }
  if (f.label !== undefined) out.label = f.label
  if (f.description !== undefined) out.description = f.description
  if (f.placeholder !== undefined) out.placeholder = f.placeholder
  if (f.required !== undefined) out.required = f.required
  if (f.defaultValue !== undefined) out.defaultValue = f.defaultValue
  if (f.choices !== undefined) out.choices = f.choices
  if (f.typeFilter !== undefined) out.typeFilter = f.typeFilter
  return out
}

// ─── Replace config block ───────────────────────────────────────────

/**
 * Replace the existing `#<config:start>...#<config:end>` block in
 * `source` with `newBlock`, preserving surrounding lines exactly. When
 * no block is present, insert it after the leading `@title`/`@desc`
 * header group (or at top-of-file when neither exists), padded by a
 * blank line above and below.
 */
export function replaceConfigBlock(source: string, newBlock: string): string {
  const lines = source.split(/\r?\n/)
  let startIdx = -1
  let endIdx = -1
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]?.trim() ?? ''
    if (startIdx === -1 && trimmed === CONFIG_START) startIdx = i
    else if (startIdx !== -1 && trimmed === CONFIG_END) {
      endIdx = i
      break
    }
  }
  if (startIdx !== -1 && endIdx !== -1) {
    const before = lines.slice(0, startIdx).join('\n')
    const after = lines.slice(endIdx + 1).join('\n')
    return before + (before ? '\n' : '') + newBlock + (after ? '\n' + after : '')
  }
  return insertAfterHeader(source, newBlock)
}

/**
 * Insert `block` after the leading `@title`/`@desc` decorator group.
 * Group ends at the first non-`@`, non-blank line. If no header exists,
 * inserts at the very top.
 */
function insertAfterHeader(source: string, block: string): string {
  const lines = source.split(/\r?\n/)
  let cursor = 0
  // Skip a leading shebang/comment-of-info area if present (lines starting
  // with `#` that aren't our own markers).
  while (cursor < lines.length) {
    const t = lines[cursor]?.trim() ?? ''
    if (t === '' || t.startsWith('#')) {
      cursor++
      continue
    }
    if (t.startsWith('@')) {
      cursor++
      continue
    }
    break
  }
  const head = lines.slice(0, cursor).join('\n')
  const tail = lines.slice(cursor).join('\n')
  const padTop = head && !head.endsWith('\n') ? '\n' : ''
  const padBottom = tail ? '\n' : ''
  return head + padTop + (head ? '\n' : '') + block + (padBottom ? '\n' : '') + tail
}

// ─── Managed mirror region ──────────────────────────────────────────

/**
 * Replace (or insert) the managed mirror — `#<form:managed:start>...
 * #<form:managed:end>` — with a freshly generated block of decorators
 * + `set $VAR as <literal>` lines for every field in `config`.
 *
 * Each field's `set` literal is read from the current source first; if
 * present, that literal is preserved (the user's authority on values).
 * Only when no existing `set` line is found do we emit the field's
 * `defaultValue` from the JSON.
 *
 * The managed region is placed immediately after the JSON config block
 * when one exists (so they cluster at the top of the file); otherwise
 * inserted after the `@title`/`@desc` header group.
 */
export function regenerateDecoratorsAndSetters(source: string, config: FormConfig): string {
  const stripped = stripManagedRegion(source)
  if (config.fields.length === 0) return stripped

  const block = buildManagedRegion(stripped, config.fields)
  return insertAfterConfigBlockOrHeader(stripped, block)
}

function stripManagedRegion(source: string): string {
  const lines = source.split(/\r?\n/)
  const out: string[] = []
  let inside = false
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i]?.trim() ?? ''
    if (!inside && t === MANAGED_START) {
      inside = true
      // Drop the preceding blank line if it exists, to keep stripping clean.
      if (out.length > 0 && (out[out.length - 1] ?? '').trim() === '') out.pop()
      continue
    }
    if (inside && t === MANAGED_END) {
      inside = false
      // Skip a trailing blank line so we don't leak whitespace.
      if (i + 1 < lines.length && (lines[i + 1] ?? '').trim() === '') i++
      continue
    }
    if (inside) continue
    out.push(lines[i] ?? '')
  }
  return out.join('\n')
}

function buildManagedRegion(source: string, fields: FormField[]): string {
  // Each field becomes a `@type ...` decorator line PAIRED with a
  // matching `default $X to <literal>` statement. Two reasons we use
  // `default` (not `set`):
  //
  //  1. `set $X as Y` *always* overwrites, even when the host has
  //     pre-bound a value (form input arrives as `setVariable($name,
  //     $value)` in `Engine::execute`). The form value would get
  //     clobbered the moment script execution reached our managed
  //     `set` line — making the form preview UI lie.
  //  2. `default $X to Y` is the host-deferring counterpart in the
  //     interpreter (`Executor::executeAssignment` line 950+ — checks
  //     `$stmt->isDefault` and returns the existing value when set).
  //     So the literal in the managed region only kicks in for runs
  //     that don't ship form data (cron / webhook), exactly matching
  //     "form values win, fall back to default when no form".
  //
  // The pairing (`@type` + `default`) is still required: RobinPath
  // validates that every header `@type` has a "following statement"
  // — without it, an automation with no other body code triggers an
  // "Orphan @type" runtime error.
  //
  // No "managed by" preamble comments here — every preamble line
  // becomes a comment node in the visual graph view, cluttering the
  // canvas. The start/end markers alone are enough.
  const parts: string[] = [MANAGED_START]
  for (const field of fields) {
    parts.push(emitCanonicalTypeLine(source, field))
    // Always emit a default — including credentials, where the picker
    // overrides at runtime. The default exists so every `@type` has a
    // following statement (otherwise the validator throws "Orphan
    // @type") even on automations with no body code.
    const literal = field.kind === 'credential' ? '""' : pickDefaultLiteral(source, field)
    parts.push(`default $${field.name} to ${literal}`)
  }
  parts.push(MANAGED_END)
  return parts.join('\n')
}

/**
 * Emit one canonical `@type` decorator line per the form-input convention:
 *
 *   @type <kind> $<name> "<label>" <defaultLiteral> {options...}
 *
 * Single-line rich form is what the interpreter validates against — emitting
 * separate `@label / @placeholder / @help / @choices` lines triggers a
 * `@type decorator requires at least: kind $name` warning at parse time.
 *
 * The default literal honours "set wins for values": if a `set $NAME as ...`
 * line exists anywhere in the source we read its literal first, then fall
 * back to the JSON's `defaultValue`, then to the kind-specific empty.
 */
function emitCanonicalTypeLine(source: string, f: FormField): string {
  const optionsParts: string[] = []
  if (f.required) optionsParts.push('required: true')
  if (f.placeholder) optionsParts.push(`placeholder: "${quote(f.placeholder)}"`)
  if (f.description) optionsParts.push(`help: "${quote(f.description)}"`)
  if (f.kind === 'select' && f.choices && f.choices.length > 0) {
    const arr = f.choices.map((c) => `"${quote(c)}"`).join(', ')
    optionsParts.push(`choices: [${arr}]`)
  }
  if (f.kind === 'credential' && f.typeFilter) {
    optionsParts.push(`typeFilter: "${quote(f.typeFilter)}"`)
  }
  const optionsBlock = optionsParts.length > 0 ? ` {${optionsParts.join(', ')}}` : ''

  const labelArg = `"${quote(f.label ?? f.name)}"`

  // Credentials don't carry a default literal — picker resolves at runtime.
  if (f.kind === 'credential') {
    return `@type credential $${f.name} ${labelArg}${optionsBlock}`
  }

  const defaultLiteral = pickDefaultLiteral(source, f)
  return `@type ${f.kind} $${f.name} ${labelArg} ${defaultLiteral}${optionsBlock}`
}

function quote(s: string): string {
  return s.replace(/"/g, '\\"')
}

/** Decide the default literal to emit. Priority:
 *  1. existing `set $NAME as <literal>` in the source (preserve user edits)
 *  2. JSON `defaultValue`
 *  3. kind-specific empty (`""` / `0` / `false`)
 */
function pickDefaultLiteral(source: string, field: FormField): string {
  const existing = readCurrentValue(source, field.name)
  if (existing !== undefined) {
    return formatLiteral(asScriptInput(field), existing) ?? '""'
  }
  if (field.defaultValue !== undefined) {
    return formatLiteral(asScriptInput(field), field.defaultValue) ?? '""'
  }
  return formatLiteral(asScriptInput(field), null) ?? '""'
}

function asScriptInput(f: FormField): ScriptInput {
  const out: ScriptInput = {
    name: f.name,
    kind: f.kind,
  }
  if (f.label !== undefined) out.label = f.label
  if (f.description !== undefined) out.description = f.description
  if (f.choices !== undefined) out.choices = f.choices
  if (f.typeFilter !== undefined) out.typeFilter = f.typeFilter
  return out
}

function insertAfterConfigBlockOrHeader(source: string, block: string): string {
  const lines = source.split(/\r?\n/)
  // Prefer placement right after the JSON config block when one exists.
  for (let i = 0; i < lines.length; i++) {
    if ((lines[i] ?? '').trim() === CONFIG_END) {
      const before = lines.slice(0, i + 1).join('\n')
      const after = lines.slice(i + 1).join('\n')
      const blank = after.startsWith('\n') ? '' : '\n'
      return before + '\n\n' + block + (after ? blank + after : '')
    }
  }
  return insertAfterHeader(source, block)
}
