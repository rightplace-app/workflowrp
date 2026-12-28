/**
 * Top-level Configure-tab component.
 *
 * Three-column layout (Settings-style):
 *   - col 1: SectionNav  — narrow pill nav (Form, General, …).
 *            Decides which content the second sidebar shows.
 *   - col 2: section content — currently FormBuilderSidebar when
 *            section === 'form'. `General` is a stub for upcoming
 *            metadata / scheduling / sharing controls; the column
 *            stays even when empty so the splitter geometry is stable.
 *   - col 3: FormPreviewPane (<ScriptForm> preview + contextual button)
 * with a draggable splitter between cols 2 and 3. The first sidebar
 * has a fixed width — it's pure navigation, doesn't compete for space.
 *
 * Source-of-truth flow on mount / source change:
 *   1. Try `parseConfigBlock(source)`.
 *      - Clean parse → use it.
 *      - Malformed → log + warn, fall back to step 2.
 *      - Absent → step 2.
 *   2. Build a starter config from `parseInputsFromSource(source)` so
 *      users with hand-authored `@type` decorators see them in the
 *      builder. The starter is *not* persisted until the user saves —
 *      that prevents writing a JSON block on automations that don't
 *      need one.
 *
 * Save: `serializeConfigBlock` → `replaceConfigBlock` → `regenerate-
 * DecoratorsAndSetters` → `PUT /robinpath-wp/v1/scripts/{id}` with
 * `{ source: newSource }`. Same endpoint AutomationsPage already uses.
 */

import { localStorage } from "../../../../shims/storage";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LuTriangleAlert, LuSave, LuLoader, LuCheck } from 'react-icons/lu'
import type { ScriptManifest } from '../../../utils/scriptManifest'
import type { CredentialOption } from '../ScriptForm'
import type { FormConfig, FormField, FormMeta } from './lib/formConfig.types'
import {
  parseConfigBlock,
  regenerateDecoratorsAndSetters,
  replaceConfigBlock,
  serializeConfigBlock,
} from './lib/configBlock'
import { parseInputsFromSource, readCurrentValue } from './lib/sourceRewrite'
import { FormBuilderSidebar } from './components/FormBuilderSidebar'
import { FormPreviewPane } from './components/FormPreviewPane'
import { FieldEditor } from './components/FieldEditor'
import { WpButton, WpInput, WpTextarea, colors as C } from './internal/primitives'

interface Props {
  /** Source-of-truth script. Edited locally, persisted via `onSaveSource`. */
  source: string
  /** Form values surfaced live from the manifest. */
  values: Record<string, unknown>
  onValuesChange: (values: Record<string, unknown>) => void
  /**
   * Persist the regenerated source. The host owns the storage layer
   * (REST, file write, IndexedDB, …); the lib only knows how to compose
   * the new source from the JSON config block + managed region.
   *
   * Should reject on failure — the lib catches the rejection, surfaces
   * the message, and leaves the dirty flag set so the user can retry.
   */
  onSaveSource: (newSource: string) => Promise<void>
  /**
   * Optional — fired after a successful save so the host can update
   * its own `editScript` state. Distinct from `onSaveSource` so the
   * lib can pre-mark `lastParsedSource` before notifying, which
   * prevents the source-prop-change-after-save re-hydrate loop.
   */
  onSourceUpdated?: (newSource: string) => void
  /** Optional — context for orphan-reference warnings. Negative ids are
   *  treated as read-only (file-backed automations). */
  automationId?: number | null
  /** Force read-only regardless of automationId (e.g., locked workspace). */
  isReadOnly?: boolean
  listCredentials?: (typeFilter?: string) => Promise<CredentialOption[]>
  onCreateCredential?: (typeFilter?: string) => Promise<CredentialOption | null>
}

const SIDEBAR_WIDTH_KEY = 'robinpath:configure:sidebar:w'
const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 480
const SIDEBAR_DEFAULT = 280

export function FormBuilder({
  source,
  values,
  onValuesChange,
  onSaveSource,
  onSourceUpdated,
  automationId,
  isReadOnly: isReadOnlyProp,
  listCredentials,
  onCreateCredential,
}: Props) {
  const [config, setConfig] = useState<FormConfig>(() => emptyConfig())
  const [parseWarning, setParseWarning] = useState<string | null>(null)
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [editingField, setEditingField] = useState<FormField | null>(null)
  const [orphanWarning, setOrphanWarning] = useState<string | null>(null)
  // Active left-nav section. Persisted across reloads so power-users
  // who live on `General` don't get bounced back to Form every time.
  const [section, setSection] = useState<ConfigureSection>(() => readSectionFromStorage())

  // File-backed automations get a negative id from the host; treat
  // those as read-only. Hosts can also force read-only via the prop
  // (e.g. locked workspace, plan-gated feature).
  const isReadOnly = isReadOnlyProp || (typeof automationId === 'number' && automationId < 0)

  const sidebarWidth = useResizableWidth(SIDEBAR_WIDTH_KEY, SIDEBAR_DEFAULT, SIDEBAR_MIN, SIDEBAR_MAX)

  // Track the source we last hydrated from. Without this, our own Save
  // (which calls onSourceUpdated → new source prop) would re-hydrate
  // and clobber the freshly-saved local state with the parsed copy.
  // Identical strings still re-hydrate (cheap) but mutations from
  // outside (e.g. AI chat editing the script) flow in correctly.
  const lastParsedSource = useRef<string>('')

  useEffect(() => {
    if (source === lastParsedSource.current) return
    lastParsedSource.current = source
    const result = parseConfigBlock(source)
    if (result.config) {
      setConfig(result.config)
      setParseWarning(null)
    } else if (result.error) {
      setParseWarning(`Form config block is malformed (${result.error}). Falling back to @type decorators.`)
      setConfig(buildStarterFromDecorators(source))
    } else {
      setParseWarning(null)
      setConfig(buildStarterFromDecorators(source))
    }
    setDirty(false)
    setSaveError(null)
    setOrphanWarning(null)
  }, [source])

  // Derived ScriptManifest passed to <ScriptForm>. Defaults are read
  // from `set $VAR as <literal>` lines so an existing literal beats
  // the JSON's stored defaultValue (per the plan's "set wins for
  // values" rule). Form values are seeded from the manifest defaults
  // when the user hasn't filled them in.
  const manifest = useMemo<ScriptManifest>(() => {
    return {
      title: config.meta?.title ?? '',
      description: config.meta?.description ?? '',
      inputs: config.fields.map((f) => {
        const fromSource = readCurrentValue(source, f.name)
        const defaultValue = fromSource !== undefined ? fromSource : f.defaultValue
        return {
          name: f.name,
          kind: f.kind,
          label: f.label ?? f.name,
          description: f.description,
          choices: f.choices,
          typeFilter: f.typeFilter,
          ...(defaultValue !== undefined ? { defaultValue } : {}),
        }
      }),
    }
  }, [config, source])

  // Seed missing values from manifest defaults. Mirrors the seeding
  // AutomationsPage does for `editorFormValues` so the field renders
  // populated on first open even before the user types anything.
  useEffect(() => {
    if (manifest.inputs.length === 0) return
    const next = { ...values }
    let changed = false
    for (const input of manifest.inputs) {
      if (next[input.name] === undefined && input.defaultValue !== undefined) {
        next[input.name] = input.defaultValue
        changed = true
      }
    }
    if (changed) onValuesChange(next)
    // Intentionally not depending on `values` — would loop. We only
    // seed once per manifest change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest])

  const updateConfig = useCallback((updater: (c: FormConfig) => FormConfig) => {
    setConfig((c) => updater(c))
    setDirty(true)
  }, [])

  const handleAddField = useCallback(
    (field: FormField) => {
      updateConfig((c) => ({ ...c, fields: [...c.fields, field] }))
      setSelectedName(field.name)
      setEditingField(field)
    },
    [updateConfig],
  )

  const handleMove = useCallback(
    (name: string, direction: 'up' | 'down') => {
      updateConfig((c) => {
        const idx = c.fields.findIndex((f) => f.name === name)
        if (idx < 0) return c
        const target = direction === 'up' ? idx - 1 : idx + 1
        if (target < 0 || target >= c.fields.length) return c
        const next = c.fields.slice()
        const [moved] = next.splice(idx, 1)
        next.splice(target, 0, moved!)
        return { ...c, fields: next }
      })
    },
    [updateConfig],
  )

  const handleDelete = useCallback(
    (name: string) => {
      if (!confirm(`Delete field "${name}"?`)) return
      updateConfig((c) => ({ ...c, fields: c.fields.filter((f) => f.name !== name) }))
      if (selectedName === name) setSelectedName(null)
      // Only warn when the variable is actually referenced in the script body
      // (outside the managed region). Save regenerates the managed region, so
      // the field's own decorator is cleaned up automatically — the only
      // real risk is a `$NAME` reference left somewhere in the body.
      if (isReferencedInBody(source, name)) {
        setOrphanWarning(`$${name} is still referenced in the script body. Open the Edit tab to remove or update those references.`)
      } else {
        setOrphanWarning(null)
      }
    },
    [selectedName, source, updateConfig],
  )

  const handleFieldCommit = useCallback(
    (updated: FormField) => {
      const oldName = editingField?.name
      updateConfig((c) => ({
        ...c,
        fields: c.fields.map((f) => (f.name === oldName ? updated : f)),
      }))
      setSelectedName(updated.name)
      setEditingField(null)
      if (oldName && oldName !== updated.name) {
        // Same logic as delete: warn only when the old name is actually used
        // in the script body. Pure-form-builder fields (never referenced in
        // body code) rename silently.
        if (isReferencedInBody(source, oldName)) {
          setOrphanWarning(`Renamed $${oldName} to $${updated.name}, but $${oldName} is still referenced in the script body. Open the Edit tab to update those references.`)
        } else {
          setOrphanWarning(null)
        }
      }
    },
    [editingField, source, updateConfig],
  )

  const handleMetaChange = useCallback(
    (meta: FormMeta) => {
      // Drop the meta object entirely when every field is empty so
      // the JSON block doesn't carry an empty `"meta": {}`. Iterate
      // by keys so adding a new field later doesn't require touching
      // this guard.
      const hasAny = (Object.keys(meta) as Array<keyof FormMeta>).some((k) => {
        const v = meta[k]
        return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== ''
      })
      updateConfig((c) => ({ ...c, meta: hasAny ? meta : undefined }))
    },
    [updateConfig],
  )

  const handleSave = useCallback(async () => {
    if (isReadOnly) return
    setSaving(true)
    setSaveError(null)
    try {
      const block = serializeConfigBlock(config)
      const withBlock = replaceConfigBlock(source, block)
      const newSource = regenerateDecoratorsAndSetters(withBlock, config)
      // Host owns persistence (REST, file write, IndexedDB, etc.).
      // Reject → caught below; success → mirror the new source into
      // local state so the source-prop-change doesn't re-hydrate over
      // what we just wrote.
      await onSaveSource(newSource)
      lastParsedSource.current = newSource
      onSourceUpdated?.(newSource)
      setDirty(false)
      setSavedFlash(true)
      // 3.5s — long enough for the user to read the confirmation,
      // short enough that returning to the natural Save-form label
      // still feels responsive when they next make a change.
      setTimeout(() => setSavedFlash(false), 3500)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }, [config, isReadOnly, onSaveSource, onSourceUpdated, source])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* No dedicated top action bar — Save + dirty indicator live in the
          FormPreviewPane chrome bar so they sit below the library's z-50
          absolute-positioned Run All toolbar (~y < 120) and never collide. */}

      {/* Banners */}
      {(parseWarning || saveError || orphanWarning) && (
        <div style={{ flexShrink: 0 }}>
          {parseWarning && <Banner tone="warn">{parseWarning}</Banner>}
          {orphanWarning && <Banner tone="info">{orphanWarning}</Banner>}
          {saveError && <Banner tone="error">{saveError}</Banner>}
        </div>
      )}

      {/* Three-column body: section nav → section content → preview.
          When `section === 'general'` the middle content column has
          nothing real to show yet, so we collapse it (and the
          splitter) entirely — the preview pane absorbs the freed
          width. The saved sidebar width stays in localStorage, so
          flipping back to Form restores its previous size. */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <SectionNav
          value={section}
          onChange={(s) => {
            setSection(s)
            writeSectionToStorage(s)
          }}
        />
        {section === 'form' && (
          <>
            <div style={{ width: sidebarWidth.value, flexShrink: 0, display: 'flex', minHeight: 0 }}>
              <FormBuilderSidebar
                config={config}
                selectedName={selectedName}
                readOnly={isReadOnly}
                onSelect={setSelectedName}
                onAdd={handleAddField}
                onMove={handleMove}
                onDelete={handleDelete}
                onEditField={(name) => {
                  const field = config.fields.find((f) => f.name === name) ?? null
                  if (field) {
                    setSelectedName(name)
                    setEditingField(field)
                  }
                }}
              />
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={sidebarWidth.startResize}
              style={{
                width: 4,
                cursor: 'col-resize',
                background: sidebarWidth.isResizing ? C.bgBlue : 'transparent',
                transition: 'background 0.15s',
                flexShrink: 0,
              }}
              title="Drag to resize"
            />
          </>
        )}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', minHeight: 0 }}>
          {section === 'general' ? (
            <GeneralPanel
              meta={config.meta}
              onChange={handleMetaChange}
              dirty={dirty}
              saving={saving}
              savedFlash={savedFlash}
              onSave={handleSave}
              readOnly={isReadOnly}
            />
          ) : (
          <FormPreviewPane
            manifest={manifest}
            values={values}
            onChange={onValuesChange}
            dirty={dirty}
            saving={saving}
            savedFlash={savedFlash}
            onSave={handleSave}
            listCredentials={listCredentials}
            onCreateCredential={onCreateCredential}
            readOnly={isReadOnly}
          />
          )}
        </div>
      </div>

      <FieldEditor
        open={!!editingField}
        field={editingField}
        existingNames={config.fields.map((f) => f.name).filter((n) => n !== editingField?.name)}
        onCommit={handleFieldCommit}
        onCancel={() => setEditingField(null)}
      />
    </div>
  )
}

// ─── Section nav ────────────────────────────────────────────────────

/** Sections surfaced in the left-most nav column. Keep narrow — adding
 *  a section here means deciding what column 2 renders for it. */
type ConfigureSection = 'form' | 'general'
const SECTION_STORAGE_KEY = 'robinpath:configure:section'

function readSectionFromStorage(): ConfigureSection {
  try {
    const v = localStorage.getItem(SECTION_STORAGE_KEY)
    if (v === 'form' || v === 'general') return v
  } catch {
    // private mode / SSR — fall through to default.
  }
  return 'general'
}

function writeSectionToStorage(s: ConfigureSection) {
  try {
    localStorage.setItem(SECTION_STORAGE_KEY, s)
  } catch {
    // Quota / private-mode — silently ignore; in-memory state still works.
  }
}

/** Fixed-width vertical pill nav. Mirrors the WP admin sub-nav style:
 *  flat labels, a colored left rail on the active row, hover tint. */
function SectionNav({
  value,
  onChange,
}: {
  value: ConfigureSection
  onChange: (s: ConfigureSection) => void
}) {
  // Order matters: General is the landing section (matches the
  // standard "settings → form" reading order — most users tweak the
  // automation's general info first, then sculpt its inputs).
  const items: Array<{ id: ConfigureSection; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'form', label: 'Form' },
  ]
  return (
    <nav
      aria-label="Configure sections"
      style={{
        width: 200,
        flexShrink: 0,
        background: C.bgMuted,
        borderRight: `1px solid ${C.border}`,
        display: 'flex',
        flexDirection: 'column',
        padding: '14px 0',
        gap: 4,
      }}
    >
      {items.map((it) => {
        const active = value === it.id
        return (
          <button
            key={it.id}
            type="button"
            onClick={() => onChange(it.id)}
            aria-current={active ? 'page' : undefined}
            style={{
              all: 'unset',
              cursor: 'pointer',
              padding: '12px 20px',
              fontSize: 15,
              fontWeight: active ? 600 : 500,
              color: active ? C.text : C.textSecondary,
              borderLeft: `3px solid ${active ? C.borderFocus : 'transparent'}`,
              background: active ? C.bg : 'transparent',
            }}
            onMouseEnter={(e) => {
              if (!active) (e.currentTarget as HTMLButtonElement).style.background = C.bg
            }}
            onMouseLeave={(e) => {
              if (!active) (e.currentTarget as HTMLButtonElement).style.background = 'transparent'
            }}
          >
            {it.label}
          </button>
        )
      })}
    </nav>
  )
}

/** General-section panel.
 *
 *  Hosts the metadata that lives at the top of the JSON config block —
 *  `meta.title` and `meta.description` today; schedule / sharing /
 *  webhook routing in follow-ups. None of these are form *fields* —
 *  they're properties of the config itself, which is why they were
 *  pulled out of the Form sidebar (where they'd sit next to actual
 *  inputs and confuse the model).
 *
 *  Layout matches `FormPreviewPane` exactly: scrollable content, sticky
 *  footer with dirty indicator (left) + Save (right). Keeping the two
 *  sections visually identical means the user's Save reflex carries
 *  over without retraining. */
function GeneralPanel({
  meta,
  onChange,
  dirty,
  saving,
  savedFlash,
  onSave,
  readOnly,
}: {
  meta: FormMeta | undefined
  onChange: (meta: FormMeta) => void
  dirty: boolean
  saving: boolean
  savedFlash: boolean
  onSave: () => void
  readOnly: boolean
}) {
  // Merge a single field into the existing meta, dropping empty
  // values so the JSON block doesn't bloat with `"key": ""`.
  const patch = (next: Partial<FormMeta>) => {
    const merged: FormMeta = { ...(meta ?? {}), ...next }
    for (const k of Object.keys(merged) as Array<keyof FormMeta>) {
      const v = merged[k]
      if (v === '' || v === undefined) delete merged[k]
    }
    onChange(merged)
  }

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        background: C.bgSubtle,
      }}
    >
      <div style={{ flex: 1, overflowY: 'auto', padding: '24px 24px 40px' }}>
        <div style={{ maxWidth: 640, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <h2 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: '0 0 4px' }}>General</h2>
            <p style={{ fontSize: 13, color: C.textMuted, margin: 0, lineHeight: 1.5 }}>
              Metadata stored inside the config block. The runtime ignores these — they only describe the config to humans and power list-view filtering / search.
            </p>
          </div>

          <WpInput
            label="Title"
            value={meta?.title ?? ''}
            onChange={(e) => patch({ title: e.target.value || undefined })}
            placeholder="Send notification"
            optional
            disabled={readOnly}
          />
          <WpTextarea
            label="Description"
            rows={3}
            value={meta?.description ?? ''}
            onChange={(e) => patch({ description: e.target.value || undefined })}
            placeholder="Short summary of what this config does."
            optional
            disabled={readOnly}
          />
        </div>
      </div>

      {/* Sticky footer — identical structure to FormPreviewPane so
          Save lives in the same screen position regardless of section. */}
      {!readOnly ? (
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
            // Pinned 30px pill — keeps Save in lock-step with the
            // sidebar's "+ Add" control and the FormPreviewPane Save.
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
      ) : (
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

// ─── Helpers ────────────────────────────────────────────────────────

function emptyConfig(): FormConfig {
  return { version: 1, fields: [], hash: '' }
}

/**
 * Check whether `$NAME` is referenced in the script body — anything
 * outside the `#<config:start>...#<config:end>` block and the
 * `#<form:managed:start>...#<form:managed:end>` region. We use this to
 * suppress the orphan-reference warning when delete/rename is safe
 * (field exists only as form metadata, never used by user code).
 *
 * Cheap regex stripper is fine here — markers are line-anchored and
 * whitespace-insensitive at parse time, so we don't need a full parse.
 */
function isReferencedInBody(source: string, name: string): boolean {
  const stripped = source
    .replace(/#<config:start>[\s\S]*?#<config:end>\s*/m, '')
    .replace(/#<form:managed:start>[\s\S]*?#<form:managed:end>\s*/m, '')
  // Word-boundary `\$NAME` — won't match `$NAME_FOO` or `XNAME`.
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\$${escaped}\\b`).test(stripped)
}

/** Build a starter FormConfig from `@type` decorators in source. Used
 *  when no JSON block exists yet, so legacy scripts open populated. */
function buildStarterFromDecorators(source: string): FormConfig {
  const inputs = parseInputsFromSource(source)
  return {
    version: 1,
    fields: inputs.map((i) => {
      const f: FormField = { name: i.name, kind: i.kind }
      if (i.label !== undefined) f.label = i.label
      if (i.description !== undefined) f.description = i.description
      if (i.choices !== undefined) f.choices = i.choices
      if (i.typeFilter !== undefined) f.typeFilter = i.typeFilter
      return f
    }),
    hash: '',
  }
}

/** Tiny resize hook — owns one width number, persists to localStorage,
 *  starts/ends a global mouseMove listener while the user drags. Kept
 *  inline rather than reaching into `@robinpath/core-react`'s
 *  `usePanelResize` because that helper isn't re-exported from the
 *  package's public surface. ~30 lines vs a cross-package edit. */
function useResizableWidth(storageKey: string, defaultPx: number, min: number, max: number) {
  const [value, setValue] = useState<number>(() => {
    if (typeof window === 'undefined') return defaultPx
    const raw = localStorage.getItem(storageKey)
    const n = raw ? Number(raw) : defaultPx
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : defaultPx
  })
  const [isResizing, setIsResizing] = useState(false)
  const startRef = useRef<{ startX: number; startWidth: number } | null>(null)

  useEffect(() => {
    if (!isResizing) return
    const onMove = (e: MouseEvent) => {
      if (!startRef.current) return
      const delta = e.clientX - startRef.current.startX
      const next = Math.max(min, Math.min(max, startRef.current.startWidth + delta))
      setValue(next)
    }
    const onUp = () => {
      setIsResizing(false)
      startRef.current = null
      try {
        localStorage.setItem(storageKey, String(value))
      } catch {
        // Ignore quota / private-mode failures.
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [isResizing, min, max, storageKey, value])

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsResizing(true)
    startRef.current = { startX: e.clientX, startWidth: value }
  }, [value])

  return { value, isResizing, startResize }
}

function Banner({ tone, children }: { tone: 'warn' | 'error' | 'info'; children: React.ReactNode }) {
  const palette =
    tone === 'error'
      ? { bg: C.bgRedLight, border: C.borderRed, text: C.textError }
      : tone === 'info'
        ? { bg: C.bgBlueLight, border: C.borderBlue, text: '#1d4ed8' }
        : { bg: '#fefce8', border: '#fde68a', text: '#92400e' }
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 16px',
        background: palette.bg,
        borderBottom: `1px solid ${palette.border}`,
        color: palette.text,
        fontSize: 12.5,
      }}
    >
      <LuTriangleAlert style={{ width: 14, height: 14, flexShrink: 0 }} aria-hidden />
      <span>{children}</span>
    </div>
  )
}
