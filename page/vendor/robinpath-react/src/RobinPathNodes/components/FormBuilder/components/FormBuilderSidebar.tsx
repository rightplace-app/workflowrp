/**
 * Left-column field list for the Configure tab.
 *
 * Controlled component — owns no state of its own. The parent
 * (`ConfigureTab`) holds `config` + `selectedName` and reacts to
 * the `onSelect / onAdd / onMove / onDelete` callbacks emitted here.
 *
 * Reorder UX in v1: ↑/↓ arrow buttons on each row. Drag-to-reorder
 * (via `@dnd-kit/sortable`) is a v2 addition; the row affordance set
 * stays the same when DnD lands — buttons just gain a drag handle.
 */

import { LuChevronUp, LuChevronDown, LuTrash2, LuGripVertical, LuPencil } from 'react-icons/lu'
import { colors as C } from '../internal/primitives'
import type { FormConfig, FormField } from '../lib/formConfig.types'
import { AddFieldPicker } from './AddFieldPicker'

interface Props {
  config: FormConfig
  selectedName: string | null
  readOnly?: boolean
  onSelect: (name: string | null) => void
  onAdd: (field: FormField) => void
  onMove: (name: string, direction: 'up' | 'down') => void
  onDelete: (name: string) => void
  /** Open the field editor for a row. Lives here (not on the preview
   *  pane chrome) so the affordance sits next to the thing it edits —
   *  the preview pane's chrome bar is reserved for the form-level
   *  Save action and the lib's Run All toolbar. */
  onEditField: (name: string) => void
}

export function FormBuilderSidebar({
  config,
  selectedName,
  readOnly,
  onSelect,
  onAdd,
  onMove,
  onDelete,
  onEditField,
}: Props) {
  const existingNames = config.fields.map((f) => f.name)
  return (
    <div
      style={{
        // `flex: 1` so the sidebar fills its fixed-width parent slot
        // (parent uses `width: sidebarWidth + flexShrink: 0`).
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        background: C.bg,
        borderRight: `1px solid ${C.border}`,
        minWidth: 0,
      }}
    >
      <div
        style={{
          padding: '12px 14px',
          borderBottom: `1px solid ${C.border}`,
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: C.textMuted,
        }}
      >
        Form
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>
        {config.fields.length === 0 ? (
          <EmptyState />
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {config.fields.map((field, idx) => {
              const selected = selectedName === field.name
              const canMoveUp = idx > 0
              const canMoveDown = idx < config.fields.length - 1
              return (
                <li
                  key={field.name}
                  onClick={() => onSelect(selected ? null : field.name)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 10px',
                    borderBottom: `1px solid ${C.bgMuted}`,
                    cursor: 'pointer',
                    background: selected ? C.bgBlueLight : C.bg,
                    transition: 'background 0.1s',
                  }}
                >
                  <LuGripVertical
                    style={{ width: 12, height: 12, color: C.textFaint, flexShrink: 0 }}
                    aria-hidden
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        color: selected ? C.bgBlue : C.text,
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {field.label || field.name}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: C.textMuted,
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      }}
                    >
                      ${field.name} · {field.kind}
                    </div>
                  </div>
                  {!readOnly && (
                    <div
                      style={{ display: 'flex', gap: 1, flexShrink: 0 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <IconButton
                        title="Edit field"
                        onClick={() => onEditField(field.name)}
                      >
                        <LuPencil style={{ width: 14, height: 14 }} />
                      </IconButton>
                      <IconButton
                        title="Move up"
                        disabled={!canMoveUp}
                        onClick={() => onMove(field.name, 'up')}
                      >
                        <LuChevronUp style={{ width: 14, height: 14 }} />
                      </IconButton>
                      <IconButton
                        title="Move down"
                        disabled={!canMoveDown}
                        onClick={() => onMove(field.name, 'down')}
                      >
                        <LuChevronDown style={{ width: 14, height: 14 }} />
                      </IconButton>
                      <IconButton
                        title="Delete field"
                        danger
                        onClick={() => onDelete(field.name)}
                      >
                        <LuTrash2 style={{ width: 14, height: 14 }} />
                      </IconButton>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {!readOnly && <AddFieldPicker existingNames={existingNames} onPick={onAdd} />}
    </div>
  )
}

function EmptyState() {
  return (
    <div
      style={{
        padding: '32px 18px',
        textAlign: 'center',
        color: C.textMuted,
        fontSize: 12.5,
        lineHeight: 1.5,
      }}
    >
      <p style={{ margin: 0, fontWeight: 600, color: C.textSecondary }}>No fields yet</p>
      <p style={{ margin: '6px 0 0' }}>
        Add an input below — text, number, select, checkbox, or credential — to start the form.
      </p>
    </div>
  )
}

function IconButton({
  title,
  onClick,
  disabled,
  danger,
  children,
}: {
  title: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        background: 'none',
        border: 'none',
        cursor: disabled ? 'default' : 'pointer',
        padding: 4,
        borderRadius: 4,
        color: disabled ? C.textFaint : danger ? C.textError : C.textMuted,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  )
}
