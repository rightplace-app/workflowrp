import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { VscClose, VscSplitHorizontal } from 'react-icons/vsc';
import RobinPathEditor from '../../RobinPathEditor';
import {
  codeLayoutPreferenceAtom,
  editModeAtom,
  astAtom,
  isEditorFocusedAtom,
  activeTabAtom,
  tabsAtom,
} from '../atoms';
import type { ASTNode } from '../types';
import { useRobinPathOpsSafe } from '../contexts/RobinPathOpsContext';

interface RobinPathEditorSectionProps {
  script: string;
  onScriptChange?: (script: string) => void;
  selectedNode: ASTNode | null | undefined;
  onNodeSelect: (node: any) => void;
  /**
   * Optional element rendered absolutely-positioned inside the editor
   * box (which is `position: relative`). Used in code-only edit mode
   * to host the floating Run / Stop cluster — anchored to the code
   * editor itself instead of the canvas wrapper, so its position no
   * longer cares about breadcrumb visibility above the canvas.
   */
  floatingActions?: React.ReactNode;
}

/**
 * Slice the script to the row range owned by `node.codePos`, extending
 * the start row up to the earliest preceding decorator so the user
 * sees and can edit the decorator block alongside the node body. Lines
 * are preserved verbatim (no indent stripping) so the splice on Apply
 * restores the surrounding script byte-for-byte outside the slice.
 */
function sliceScriptByCodePos(
  script: string,
  codePos: { startRow: number; endRow: number },
  decorators?: ASTNode['decorators']
): { scopedScript: string; startRow: number; endRow: number } {
  const lines = script.split('\n');
  let startRow = Math.max(0, codePos.startRow);
  if (Array.isArray(decorators)) {
    for (const dec of decorators) {
      const decPos = (dec as { codePos?: { startRow?: number } } | undefined)?.codePos;
      if (decPos && typeof decPos.startRow === 'number') {
        startRow = Math.min(startRow, Math.max(0, decPos.startRow));
      }
    }
  }
  const endRow = Math.min(lines.length - 1, codePos.endRow);
  const scopedScript = lines.slice(startRow, endRow + 1).join('\n');
  return { scopedScript, startRow, endRow };
}

function spliceScriptByCodePos(
  fullScript: string,
  startRow: number,
  endRow: number,
  replacement: string
): string {
  const lines = fullScript.split('\n');
  const replacementLines = replacement.split('\n');
  const before = lines.slice(0, startRow);
  const after = lines.slice(endRow + 1);
  return [...before, ...replacementLines, ...after].join('\n');
}

export const RobinPathEditorSection = memo(function RobinPathEditorSection({
  script,
  onScriptChange,
  selectedNode,
  onNodeSelect,
  floatingActions,
}: RobinPathEditorSectionProps) {
  // Use centralized editor AST atom instead of local state
  const [editorAst] = useAtom(astAtom);
  const setIsEditorFocused = useSetAtom(isEditorFocusedAtom);
  const [editMode, setEditMode] = useAtom(editModeAtom);
  const setCodeLayoutPreference = useSetAtom(codeLayoutPreferenceAtom);
  const moduleLookup = useRobinPathOpsSafe()?.moduleLookup ?? null;

  // Tab-scoped editing: when activeTab !== "main", restrict the editor
  // surface to the lines owned by that tab's anchor node. The user
  // edits only that slice; on Apply we splice it back into the full
  // script. activeTab === "main" shows the whole script as before.
  const activeTab = useAtomValue(activeTabAtom);
  const tabs = useAtomValue(tabsAtom);

  const tabScope = useMemo(() => {
    if (activeTab === 'main') return null;
    const tab = tabs.find((t) => t.id === activeTab);
    const node = tab?.node;
    const codePos = node?.codePos;
    if (!codePos) return null;
    return sliceScriptByCodePos(script, codePos, node?.decorators);
  }, [activeTab, tabs, script]);

  // What the editor displays. Either the full script (main tab) or the
  // tab-scoped slice. Recomputed when the upstream changes.
  const displayedScript = tabScope ? tabScope.scopedScript : script;

  // Local draft buffer — typing in the editor updates this only.
  // Host (and the parser / node graph) sees the new script only when
  // the user clicks Apply. Avoids re-parsing the AST on every keystroke
  // and the visible "node graph thrashing" the live wiring caused.
  const [draft, setDraft] = useState(displayedScript);
  // Reset draft whenever the displayed script changes from somewhere
  // other than this editor — e.g. the user switched tabs (different
  // slice), the AI applied code, or a node-editor edit. Drops in-flight
  // edits in the previous scope; that's the right tradeoff because the
  // scope itself just changed underneath us.
  useEffect(() => {
    setDraft(displayedScript);
  }, [displayedScript]);

  const handleDraftChange = useCallback((newScript: string) => {
    setDraft(newScript);
  }, []);

  const isDirty = draft !== displayedScript;

  const handleApply = useCallback(() => {
    if (!isDirty) return;
    if (tabScope) {
      const next = spliceScriptByCodePos(
        script,
        tabScope.startRow,
        tabScope.endRow,
        draft
      );
      onScriptChange?.(next);
    } else {
      onScriptChange?.(draft);
    }
  }, [isDirty, draft, onScriptChange, script, tabScope]);

  const handleDiscard = useCallback(() => {
    setDraft(displayedScript);
  }, [displayedScript]);

  return (
    <div className="comp-rp-editor__box" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="comp-rp-editor__toolbar">
        {(editMode === 'code' || editMode === 'node-code') && (
          <button
            type="button"
            className={`comp-rp-editor__split-toggle${
              editMode === 'node-code' ? ' comp-rp-editor__split-toggle--active' : ''
            }`}
            onClick={() => {
              const next = editMode === 'node-code' ? 'code' : 'node-code';
              setEditMode(next);
              setCodeLayoutPreference(next);
            }}
            aria-pressed={editMode === 'node-code'}
            title={editMode === 'node-code' ? 'Full code' : 'Split (code beside nodes)'}
          >
            <VscSplitHorizontal />
          </button>
        )}
        <span className={`comp-rp-editor__status${isDirty ? ' comp-rp-editor__status--dirty' : ''}`}>
          {isDirty ? 'Unsaved changes' : 'Synced'}
        </span>
        <div className="comp-rp-editor__toolbar-actions">
          <button
            type="button"
            className="comp-rp-editor__discard-btn"
            onClick={handleDiscard}
            disabled={!isDirty}
          >
            Discard
          </button>
          <button
            type="button"
            className="comp-rp-editor__apply-btn"
            onClick={handleApply}
            disabled={!isDirty}
            title="Apply changes (parses + updates nodes)"
          >
            Apply
          </button>
          {(editMode === 'code' || editMode === 'node-code') && (
            <button
              type="button"
              className="comp-rp-editor__close-btn"
              onClick={() => setEditMode('node')}
              title="Close code editor"
              aria-label="Close code editor"
            >
              <VscClose />
            </button>
          )}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <RobinPathEditor
          value={draft}
          onChange={handleDraftChange}
          placeholder="Enter your RobinPath script here..."
          height="100%"
          selectedNode={selectedNode}
          ast={editorAst}
          onNodeSelect={onNodeSelect}
          onFocusChange={setIsEditorFocused}
          moduleLookup={moduleLookup}
        />
        {floatingActions && (
          <div className="comp-rp-editor__floating-actions">
            {floatingActions}
          </div>
        )}
      </div>
    </div>
  );
});
