/**
 * Bottom-of-sidebar "Add field" control.
 *
 * Picks a `kind` from a small dropdown, generates a unique variable
 * name (`FIELD_N` where N avoids collisions), and emits a starter
 * `FormField` to the parent via `onPick`. The parent decides whether
 * to also open the FieldEditor on the freshly-added row — keeping
 * that decision out of here lets the sidebar drive UX flow.
 */

import { useState } from 'react'
import { LuPlus } from 'react-icons/lu'
import { WpButton, colors as C } from '../internal/primitives'
import type { FormField, FormFieldKind } from '../lib/formConfig.types'

interface Props {
  /** Existing field names — used to avoid `FIELD_N` collisions. */
  existingNames: string[]
  onPick: (field: FormField) => void
  disabled?: boolean
}

const KINDS: ReadonlyArray<{ value: FormFieldKind; label: string }> = [
  { value: 'string', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'bool', label: 'Checkbox' },
  { value: 'select', label: 'Select' },
  { value: 'credential', label: 'Credential' },
]

export function AddFieldPicker({ existingNames, onPick, disabled }: Props) {
  const [kind, setKind] = useState<FormFieldKind>('string')

  const handleAdd = () => {
    const name = uniqueFieldName(existingNames)
    const field: FormField = {
      name,
      kind,
      label: humanizeName(name),
    }
    if (kind === 'select') field.choices = ['Option 1']
    onPick(field)
  }

  // Shared height keeps the picker row visually aligned with the
  // sticky-footer Save button on the preview pane — both the kind
  // select and the Add button pin to 30px so the bottom of the
  // sidebar reads as one continuous control bar.
  const ROW_HEIGHT = 30

  return (
    <div
      style={{
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        padding: 10,
        borderTop: `1px solid ${C.border}`,
        background: C.bgSubtle,
      }}
    >
      <select
        value={kind}
        onChange={(e) => setKind(e.target.value as FormFieldKind)}
        disabled={disabled}
        style={{
          flex: 1,
          height: ROW_HEIGHT,
          padding: '0 8px',
          fontSize: 13,
          border: `1px solid ${C.border}`,
          borderRadius: C.radiusSm,
          background: C.bg,
          color: C.text,
          outline: 'none',
          boxSizing: 'border-box',
        }}
      >
        {KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      <WpButton
        size="sm"
        onClick={handleAdd}
        disabled={disabled}
        // Match the footer Save button: same icon size (13×13), same
        // pill height. WpButton sm defaults are slightly shorter so we
        // pin a height + horizontal padding here.
        style={{ height: ROW_HEIGHT, padding: '0 12px' }}
      >
        <LuPlus style={{ width: 13, height: 13 }} /> Add
      </WpButton>
    </div>
  )
}

function uniqueFieldName(taken: string[]): string {
  const set = new Set(taken)
  for (let i = 1; i < 1000; i++) {
    const candidate = `FIELD_${i}`
    if (!set.has(candidate)) return candidate
  }
  return `FIELD_${Date.now()}`
}

function humanizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}
