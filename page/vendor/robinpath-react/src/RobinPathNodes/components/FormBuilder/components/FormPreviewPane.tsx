/**
 * Right-column preview pane.
 *
 * Renders the live form via `<ScriptForm>` from `@robinpath/core-react`
 * — the same component the run-time form uses, so what users build is
 * exactly what runs.
 *
 * Layout note: the top of the pane is intentionally chrome-free. The
 * library's absolute-positioned Run All toolbar (z-50, y < 120) lives
 * up there, so we keep our actions out of its way:
 *   - Save form → sticky footer (right-aligned, primary CTA, never
 *                 hidden by long-form scroll).
 *   - Edit field → small pencil on each FormBuilderSidebar row, next
 *                  to the field it edits.
 */

import { LuSave, LuLoader, LuCheck } from 'react-icons/lu'
import { ScriptForm } from '../../ScriptForm'
import type { CredentialOption } from '../../ScriptForm'
import type { ScriptManifest } from '../../../../utils/scriptManifest'
import { WpButton, colors as C } from '../internal/primitives'

interface Props {
  manifest: ScriptManifest
  values: Record<string, unknown>
  onChange: (values: Record<string, unknown>) => void
  /** Footer Save state. Footer renders only when `onSave` is provided. */
  dirty?: boolean
  saving?: boolean
  savedFlash?: boolean
  onSave?: () => void
  listCredentials?: (typeFilter?: string) => Promise<CredentialOption[]>
  onCreateCredential?: (typeFilter?: string) => Promise<CredentialOption | null>
  readOnly?: boolean
}

export function FormPreviewPane({
  manifest,
  values,
  onChange,
  dirty,
  saving,
  savedFlash,
  onSave,
  listCredentials,
  onCreateCredential,
  readOnly,
}: Props) {
  return (
    <div
      style={{
        // `flex: 1` so the pane fills its column-flex sibling slot. Without it
        // the pane shrinks to content width and a wide grey gap appears on the
        // right of the Configure tab.
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        background: C.bgSubtle,
        minWidth: 0,
      }}
    >
      <div style={{ flex: 1, overflowY: 'auto', padding: '24px 24px 40px' }}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          {/* No local heading — `<ScriptForm>` already renders the
              manifest's title/description above its inputs. Duplicating
              them here produced "Hello / Hello". The runtime renderer is
              the source of truth so preview matches what users actually
              see when they run the form. */}

          {manifest.inputs.length === 0 ? (
            <EmptyPreview />
          ) : (
            <ScriptForm
              manifest={manifest}
              values={values}
              onChange={onChange}
              listCredentials={listCredentials}
              onCreateCredential={onCreateCredential}
            />
          )}
        </div>
      </div>

      {/* Sticky footer: dirty indicator (left) + Save form (right).
          Stays fixed at the bottom of the pane so it's reachable
          regardless of how tall the form grows. Hidden in read-only
          mode and when the host didn't pass an `onSave` handler. */}
      {!readOnly && onSave && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            borderTop: `1px solid ${C.border}`,
            background: C.bg,
            gap: 8,
            flexShrink: 0,
          }}
        >
          <div style={{ fontSize: 12.5, color: C.textMuted }}>
            {dirty ? <span style={{ color: C.textSecondary }}>Unsaved changes</span> : null}
          </div>
          <WpButton
            size="sm"
            onClick={onSave}
            disabled={saving || !dirty}
            // 30px pill matches the FormBuilderSidebar's "+ Add"
            // control on the opposite side of the panel — same height,
            // same icon size, so the bottom edge reads as one bar.
            style={{ height: 30, padding: '0 12px' }}
          >
            {saving ? (
              <LuLoader style={{ width: 13, height: 13, animation: 'rp-spin 0.8s linear infinite' }} />
            ) : savedFlash ? (
              <LuCheck style={{ width: 13, height: 13 }} />
            ) : (
              <LuSave style={{ width: 13, height: 13 }} />
            )}
            {saving ? 'Saving…' : savedFlash ? 'Saved' : 'Save form'}
          </WpButton>
        </div>
      )}
      {readOnly && (
        <div
          style={{
            padding: '10px 16px',
            borderTop: `1px solid ${C.border}`,
            background: C.bg,
            fontSize: 12.5,
            color: C.textMuted,
            flexShrink: 0,
          }}
        >
          Read-only — defined by a theme/plugin file.
        </div>
      )}
    </div>
  )
}

function EmptyPreview() {
  return (
    <div
      style={{
        padding: '60px 20px',
        textAlign: 'center',
        color: C.textMuted,
        fontSize: 13,
        background: C.bg,
        border: `1px dashed ${C.borderStrong}`,
        borderRadius: 10,
      }}
    >
      <p style={{ margin: 0, fontWeight: 600, color: C.textSecondary, fontSize: 14 }}>
        Your form will appear here
      </p>
      <p style={{ margin: '8px 0 0' }}>Add fields from the sidebar to see them rendered.</p>
    </div>
  )
}
