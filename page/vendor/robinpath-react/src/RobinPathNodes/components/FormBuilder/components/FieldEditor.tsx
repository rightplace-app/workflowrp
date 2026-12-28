/**
 * Modal for editing a single form field's properties.
 *
 * Owns a local draft so the user can cancel without polluting parent
 * state. On Save, runs validation (variable-name shape + collision
 * check against `existingNames`) before emitting `onCommit(updated)`.
 *
 * Rename is allowed in v1; the parent treats the rename as a delete
 * + add, so any orphan `set $OLD as ...` line in the source will be
 * surfaced to the user as a warning toast on Save (not auto-cleaned —
 * silent source mutation is worse than a stale line).
 */

import { useEffect, useState } from 'react'
import { Modal, WpButton, WpInput, WpTextarea, colors as C } from '../internal/primitives'
import type { FormField, FormFieldKind } from '../lib/formConfig.types'

interface Props {
  open: boolean
  field: FormField | null
  /** All other field names — for collision validation on rename. */
  existingNames: string[]
  onCommit: (updated: FormField) => void
  onCancel: () => void
}

const KINDS: ReadonlyArray<{ value: FormFieldKind; label: string }> = [
  { value: 'string', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'bool', label: 'Checkbox' },
  { value: 'select', label: 'Select' },
  { value: 'credential', label: 'Credential' },
]

const VAR_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

export function FieldEditor({ open, field, existingNames, onCommit, onCancel }: Props) {
  const [draft, setDraft] = useState<FormField | null>(field)
  const [nameError, setNameError] = useState<string | null>(null)

  // Reset the local draft whenever a new field is targeted (open flips
  // true). Editing the same field across re-renders (same ref) keeps
  // the user's in-progress changes.
  useEffect(() => {
    if (open) {
      setDraft(field)
      setNameError(null)
    }
  }, [open, field])

  if (!open || !draft) return null

  const update = <K extends keyof FormField>(key: K, value: FormField[K]) => {
    setDraft((d) => (d ? { ...d, [key]: value } : d))
  }

  const validateAndCommit = () => {
    if (!VAR_RE.test(draft.name)) {
      setNameError('Use letters, numbers, and underscores. Must start with a letter or underscore.')
      return
    }
    if (draft.name !== field?.name && existingNames.includes(draft.name)) {
      setNameError(`A field named "${draft.name}" already exists.`)
      return
    }
    onCommit(canonical(draft))
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Edit field"
      description="Configure how this input renders and what variable it sets."
      width={520}
      footer={
        <>
          <WpButton variant="ghost" onClick={onCancel}>
            Cancel
          </WpButton>
          <WpButton onClick={validateAndCommit}>Save field</WpButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>Variable name</label>
            <WpInput
              value={draft.name}
              onChange={(e) => {
                update('name', e.target.value)
                setNameError(null)
              }}
              placeholder="USER_EMAIL"
              error={nameError ?? undefined}
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
            />
            <p style={hintStyle}>Read in scripts as <code>${draft.name || 'NAME'}</code>.</p>
          </div>
          <div>
            <label style={labelStyle}>Kind</label>
            <select
              value={draft.kind}
              onChange={(e) => update('kind', e.target.value as FormFieldKind)}
              style={selectStyle}
            >
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <WpInput
          label="Label"
          value={draft.label ?? ''}
          onChange={(e) => update('label', e.target.value)}
          placeholder={draft.name}
        />

        {draft.kind !== 'bool' && (
          <WpInput
            label="Placeholder"
            value={draft.placeholder ?? ''}
            onChange={(e) => update('placeholder', e.target.value || undefined)}
            optional
          />
        )}

        <WpTextarea
          label="Help text"
          rows={2}
          value={draft.description ?? ''}
          onChange={(e) => update('description', e.target.value || undefined)}
          optional
        />

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: C.textSecondary }}>
          <input
            type="checkbox"
            checked={!!draft.required}
            onChange={(e) => update('required', e.target.checked || undefined)}
          />
          Required
        </label>

        {draft.kind === 'select' && (
          <WpTextarea
            label="Choices"
            rows={3}
            value={(draft.choices ?? []).join('\n')}
            // Don't trim or filter mid-keystroke — that's what made
            // pressing Enter (creates an empty trailing line) and
            // typing a trailing space silently disappear. Keep the
            // raw split here; `canonical()` strips empties + trims
            // when the user clicks Save field.
            onChange={(e) => update('choices', e.target.value.split('\n'))}
            placeholder={'Option 1\nOption 2\nOption 3'}
          />
        )}

        {draft.kind === 'credential' && (
          <WpInput
            label="Credential type filter"
            value={draft.typeFilter ?? ''}
            onChange={(e) => update('typeFilter', e.target.value || undefined)}
            placeholder="slack_bot_token"
            optional
          />
        )}

        <WpInput
          label="Default value"
          value={draft.defaultValue == null ? '' : String(draft.defaultValue)}
          onChange={(e) => update('defaultValue', coerceDefault(draft.kind, e.target.value))}
          optional
        />
      </div>
    </Modal>
  )
}

function coerceDefault(kind: FormFieldKind, raw: string): unknown {
  if (raw === '') return undefined
  if (kind === 'number') {
    const n = Number(raw)
    return Number.isFinite(n) ? n : raw
  }
  if (kind === 'bool') return raw === 'true' || raw === '1' || raw === 'on'
  return raw
}

/** Strip undefined keys so the persisted JSON stays minimal. */
function canonical(f: FormField): FormField {
  const out: FormField = { name: f.name.trim(), kind: f.kind }
  if (f.label !== undefined && f.label !== '') out.label = f.label
  if (f.description !== undefined && f.description !== '') out.description = f.description
  if (f.placeholder !== undefined && f.placeholder !== '') out.placeholder = f.placeholder
  if (f.required) out.required = true
  if (f.defaultValue !== undefined && f.defaultValue !== '') out.defaultValue = f.defaultValue
  if (f.choices && f.choices.length > 0) {
    // Trim + drop empties at commit time — the editor stores the raw
    // textarea split so newlines and trailing spaces are preserved
    // while the user is typing. The persisted JSON should never carry
    // empty / whitespace-only choices.
    const cleaned = f.choices.map((c) => c.trim()).filter((c) => c.length > 0)
    if (cleaned.length > 0) out.choices = cleaned
  }
  if (f.typeFilter !== undefined && f.typeFilter !== '') out.typeFilter = f.typeFilter
  return out
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12.5,
  fontWeight: 600,
  color: C.textSecondary,
  marginBottom: 6,
}
const hintStyle: React.CSSProperties = {
  fontSize: 11.5,
  color: C.textMuted,
  margin: '4px 0 0',
}
const selectStyle: React.CSSProperties = {
  width: '100%',
  padding: '7px 10px',
  border: `1px solid ${C.border}`,
  borderRadius: C.radiusSm,
  fontSize: 13.5,
  color: C.text,
  background: C.bg,
  outline: 'none',
  boxSizing: 'border-box',
}
