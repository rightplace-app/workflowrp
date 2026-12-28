/**
 * Source-level helpers for parsing and rewriting RobinPath script source.
 *
 * Used by:
 *   - InputsSection.tsx           (Settings → Inputs page)
 *   - configBlock.ts / ConfigureTab (visual form builder)
 *
 * Kept framework-agnostic — pure string/regex operations, no React, no
 * core-react imports beyond `ScriptInput` / `ScriptManifest` types.
 *
 * Why a local parser at all: `@robinpath/core@0.39.0` (the version this
 * plugin pins) doesn't expose `extractScriptManifest`. Calling it throws
 * a TypeError. Until the plugin bumps core, we use these regex helpers.
 */

import type { ScriptInput, ScriptManifest } from '@robinpath/core-react'

// ─── Parser ─────────────────────────────────────────────────────────

/**
 * Parse a script source for `@type`-decorated SETUP variables.
 *
 * Two formats supported:
 *
 *   1. **Canonical (single-line)** — what the form builder emits and what
 *      the interpreter validates:
 *      `@type <kind> $<name> "<label>" <default> {options}`
 *      e.g. `@type string $email "Email" "" {required: true, placeholder: "..."}`
 *
 *   2. **Legacy (sibling decorators)** — older curated templates:
 *      `@type "<kind>"` paired with `@label "..."`, `@help "..."`,
 *      `@placeholder "..."`, `@choices "..."` and a following
 *      `set $NAME as <literal>` line.
 *
 * For each variable name we keep the FIRST occurrence — so a managed-region
 * canonical `@type` line wins over any leftover legacy decorators below it.
 */
export function parseInputsFromSource(source: string): ScriptInput[] {
  const inputs: ScriptInput[] = []
  const seen = new Set<string>()
  const lines = source.split(/\r?\n/)

  let pending: Record<string, string> = {}
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? ''
    const line = raw.trim()
    if (line === '') continue

    // ── Canonical `@type kind $NAME "label" default {options}` ────
    const canonical = parseCanonicalTypeLine(line)
    if (canonical && !seen.has(canonical.name)) {
      inputs.push(canonical)
      seen.add(canonical.name)
      pending = {}
      continue
    }

    // ── Legacy: `@<decorator> "value"` accumulator ────────────────
    const decM = /^@(\w+)\s+(.+?)\s*$/.exec(line)
    if (decM) {
      const name = decM[1]!
      const argRaw = decM[2]!.trim()
      const arg = (argRaw.startsWith('"') && argRaw.endsWith('"'))
        || (argRaw.startsWith("'") && argRaw.endsWith("'"))
        ? argRaw.slice(1, -1)
        : argRaw
      pending[name] = arg
      continue
    }

    // ── Legacy: `set $NAME as <literal>` flushes accumulated ───────
    const setM = /^set\s+\$([A-Za-z_][A-Za-z0-9_]*)\s+as\s+(.+?)\s*$/.exec(line)
    if (setM && pending.type && !seen.has(setM[1]!)) {
      const varName = setM[1]!
      const typeStr = pending.type
      const isCred = typeStr.startsWith('credential:') || typeStr === 'credential'
      const kind: ScriptInput['kind'] = isCred
        ? 'credential'
        : typeStr === 'number'
          ? 'number'
          : (typeStr === 'bool' || typeStr === 'boolean')
            ? 'bool'
            : typeStr === 'select'
              ? 'select'
              : 'string'

      const input: ScriptInput = {
        name: varName,
        kind,
        label: pending.label ?? varName,
        description: pending.description ?? pending.help ?? undefined,
      }
      if (pending.placeholder) {
        ;(input as ScriptInput & { placeholder?: string }).placeholder = pending.placeholder
      }
      if (isCred) {
        input.typeFilter = typeStr === 'credential' ? undefined : typeStr.slice('credential:'.length)
      }
      if (kind === 'select' && pending.choices) {
        input.choices = pending.choices.split(',').map((s) => s.trim()).filter(Boolean)
      }
      inputs.push(input)
      seen.add(varName)
      pending = {}
      continue
    }

    pending = {}
  }
  return inputs
}

/**
 * Parse a canonical single-line `@type` decorator. Returns null when the
 * line isn't canonical (no `$name` — likely a legacy `@type "string"` or
 * a different decorator entirely).
 *
 * Format:
 *   `@type <kind> $<NAME> "<label>"? <defaultLiteral>? {options}?`
 *
 * Examples handled:
 *   `@type string $email "Email" ""`
 *   `@type number $retries "Retries" 3 {min: 1, max: 10}`
 *   `@type bool $notify "Notify" false`
 *   `@type select $env "Env" "prod" {choices: ["dev","stage","prod"]}`
 *   `@type credential $bot "Bot" {typeFilter: "telegram_bot_token"}`
 */
function parseCanonicalTypeLine(line: string): ScriptInput | null {
  const m = /^@type\s+(\w+)\s+\$([A-Za-z_][A-Za-z0-9_]*)\b\s*(.*)$/.exec(line)
  if (!m) return null
  const kindRaw = m[1]!
  const name = m[2]!
  const tail = m[3]!.trim()

  const kind: ScriptInput['kind'] =
    kindRaw === 'credential'
      ? 'credential'
      : kindRaw === 'number'
        ? 'number'
        : kindRaw === 'bool' || kindRaw === 'boolean'
          ? 'bool'
          : kindRaw === 'select'
            ? 'select'
            : 'string'

  // Pull off the trailing `{...}` options block if present (greedy by
  // matching the LAST `{` so a quoted `"{"` inside the label doesn't fool
  // us — RobinPath labels don't currently use literal braces).
  let label: string | undefined
  let optionsBlock: string | undefined
  let middle = tail
  const lastBrace = tail.lastIndexOf('{')
  if (lastBrace >= 0 && tail.endsWith('}')) {
    optionsBlock = tail.slice(lastBrace + 1, -1)
    middle = tail.slice(0, lastBrace).trim()
  }

  // First quoted token is the label; everything else is the default literal.
  const labelMatch = /^"((?:[^"\\]|\\.)*)"\s*(.*)$/.exec(middle)
  if (labelMatch) {
    label = labelMatch[1]!.replace(/\\"/g, '"')
    // labelMatch[2] is the (unused) default literal — JSON owns shape, we
    // don't extract it here; configBlock.ts reads it via `readCurrentValue`
    // when re-emitting.
  }

  const input: ScriptInput = {
    name,
    kind,
    label: label ?? name,
  }

  // Cheap options parser — pulls scalar string/bool/number values for keys
  // we know about. Tolerant of quoting style since RobinPath options use
  // JS-object syntax (unquoted keys, double-quoted strings).
  if (optionsBlock) {
    const placeholder = matchOption(optionsBlock, 'placeholder')
    if (placeholder) (input as ScriptInput & { placeholder?: string }).placeholder = placeholder
    const help = matchOption(optionsBlock, 'help') ?? matchOption(optionsBlock, 'description')
    if (help) input.description = help
    if (kind === 'credential') {
      const tf = matchOption(optionsBlock, 'typeFilter')
      if (tf) input.typeFilter = tf
    }
    if (kind === 'select') {
      const choicesMatch = /choices\s*:\s*\[([^\]]*)\]/.exec(optionsBlock)
      if (choicesMatch) {
        input.choices = (choicesMatch[1] ?? '')
          .split(',')
          .map((s) => s.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1'))
          .filter(Boolean)
      }
    }
  }

  return input
}

function matchOption(block: string, key: string): string | undefined {
  const re = new RegExp(`\\b${key}\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`)
  const m = re.exec(block)
  return m ? m[1]!.replace(/\\"/g, '"') : undefined
}

/**
 * Build the manifest the way `extractScriptManifest` would, but without
 * the 0.39-core dependency. Title / description are pulled from the
 * familiar @title / @desc top-of-file decorators when present.
 */
export function buildManifestFromSource(source: string): ScriptManifest {
  const titleM = /^@title\s+"([^"]+)"/m.exec(source)
  const descM = /^@desc\s+"([^"]+)"/m.exec(source)
  return {
    title: titleM?.[1] ?? '',
    description: descM?.[1] ?? '',
    inputs: parseInputsFromSource(source),
  }
}

// ─── Source rewrite helpers ─────────────────────────────────────────

/**
 * Extract the current literal value of either:
 *   - `set $VAR as <literal>`     (always-overwrite assignment)
 *   - `default $VAR to <literal>` (host-deferring assignment used in
 *                                  the form-builder's managed region)
 *
 * Both forms are recognised so the form-builder's round-trip works
 * regardless of which keyword the source uses. Returns `undefined`
 * when neither form is found. Handles string ("..."), number, and
 * boolean literals; unrecognised payloads come back as a raw string.
 */
export function readCurrentValue(source: string, varName: string): unknown {
  const escaped = escapeRegExp(varName)
  const re = new RegExp(
    `^\\s*(?:set\\s+\\$${escaped}\\s+as|default\\s+\\$${escaped}\\s+to)\\s+(.+?)\\s*$`,
    'm',
  )
  const m = re.exec(source)
  if (!m) return undefined
  const raw = m[1]?.trim() ?? ''
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1).replace(/\\"/g, '"')
  }
  if (raw === 'true' || raw === 'false') return raw === 'true'
  const asNum = Number(raw)
  if (Number.isFinite(asNum) && raw !== '' && !isNaN(asNum)) return asNum
  return raw
}

/**
 * Replace the literal in either:
 *   - `set $VAR as <old>`     →  `set $VAR as <new>`
 *   - `default $VAR to <old>` →  `default $VAR to <new>`
 *
 * The keyword (`set ... as` vs `default ... to`) is preserved exactly
 * as-is so the source's existing assignment semantics survive the
 * rewrite. Variables with no existing line of either form are
 * skipped — adding new lines is an authoring task that belongs in
 * `regenerateDecoratorsAndSetters` from configBlock.ts.
 */
export function rewriteSetters(
  source: string,
  inputs: ScriptInput[],
  values: Record<string, unknown>,
): string {
  let out = source
  for (const input of inputs) {
    if (!(input.name in values)) continue
    const literal = formatLiteral(input, values[input.name])
    if (literal === null) continue
    const escaped = escapeRegExp(input.name)
    const re = new RegExp(
      `^(\\s*(?:set\\s+\\$${escaped}\\s+as|default\\s+\\$${escaped}\\s+to)\\s+).+?(\\s*)$`,
      'm',
    )
    if (!re.test(out)) continue
    out = out.replace(re, (_match, prefix: string, trailing: string) => `${prefix}${literal}${trailing}`)
  }
  return out
}

/**
 * Format a runtime value as a RobinPath literal suitable for the
 * right-hand side of `set $VAR as ...`. Returns `null` only when the
 * caller should skip rewriting this field.
 */
export function formatLiteral(input: ScriptInput, value: unknown): string | null {
  if (value === undefined || value === null) {
    return input.kind === 'number' ? '0' : input.kind === 'bool' ? 'false' : '""'
  }
  switch (input.kind) {
    case 'number': {
      const n = typeof value === 'number' ? value : Number(value)
      return Number.isFinite(n) ? String(n) : '0'
    }
    case 'bool':
      return value === true || value === 'true' || value === 1 ? 'true' : 'false'
    default: {
      const s = String(value)
      // RobinPath strings are bare-quoted; escape inner double quotes only.
      const escaped = s.replace(/"/g, '\\"')
      return `"${escaped}"`
    }
  }
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
