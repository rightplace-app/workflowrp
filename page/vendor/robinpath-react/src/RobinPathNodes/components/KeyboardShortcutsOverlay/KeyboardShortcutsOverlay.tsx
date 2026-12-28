/**
 * Keyboard Shortcuts Overlay — press ? to toggle
 * Shows all available shortcuts in a clean modal.
 */

import { RUN_AVAILABLE } from "../../../../shims/run-available";
import React from 'react';
import './KeyboardShortcutsOverlay.css';

interface ShortcutGroup {
  title: string;
  shortcuts: Array<{ keys: string[]; label: string }>;
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'General',
    shortcuts: [
      { keys: ['⌘', 'K'], label: 'Command palette' },
      { keys: ['⌘', 'Z'], label: 'Undo' },
      { keys: ['⌘', '⇧', 'Z'], label: 'Redo' },
      ...(RUN_AVAILABLE ? [{ keys: ['⌘', 'Enter'], label: 'Run script' }] : []),
      { keys: ['?'], label: 'Toggle this help' },
    ],
  },
  {
    title: 'Selection',
    shortcuts: [
      { keys: ['⌘', 'A'], label: 'Select all nodes' },
      { keys: ['Esc'], label: 'Deselect all' },
      { keys: ['Tab'], label: 'Select next node' },
      { keys: ['⇧', 'Tab'], label: 'Select previous node' },
      { keys: ['Click'], label: 'Select node' },
      { keys: ['⇧', 'Click'], label: 'Multi-select' },
      { keys: ['Drag canvas'], label: 'Box select' },
    ],
  },
  {
    title: 'Editing',
    shortcuts: [
      { keys: ['⌘', 'C'], label: 'Copy node' },
      { keys: ['⌘', 'X'], label: 'Cut node' },
      { keys: ['⌘', 'V'], label: 'Paste after' },
      { keys: ['⌘', 'D'], label: 'Duplicate node' },
      { keys: ['Del'], label: 'Delete selected' },
      { keys: ['Double-click'], label: 'Open node editor' },
    ],
  },
  {
    title: 'Canvas',
    shortcuts: [
      { keys: ['Scroll'], label: 'Zoom in/out' },
      { keys: ['⌘', '0'], label: 'Zoom to fit' },
      { keys: ['⌘', '+'], label: 'Zoom in' },
      { keys: ['⌘', '-'], label: 'Zoom out' },
      { keys: ['Space', 'Drag'], label: 'Pan canvas' },
      { keys: ['↑↓←→'], label: 'Nudge selected node' },
      { keys: ['Middle-click drag'], label: 'Pan canvas' },
    ],
  },
];

interface KeyboardShortcutsOverlayProps {
  open: boolean;
  onClose: () => void;
}

export function KeyboardShortcutsOverlay({ open, onClose }: KeyboardShortcutsOverlayProps) {
  if (!open) return null;

  return (
    <div className="rp-shortcuts-overlay" onClick={onClose}>
      <div className="rp-shortcuts-modal" onClick={e => e.stopPropagation()}>
        <div className="rp-shortcuts-header">
          <h2 className="rp-shortcuts-title">Keyboard Shortcuts</h2>
          <button className="rp-shortcuts-close" onClick={onClose}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M3 3L11 11M11 3L3 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="rp-shortcuts-body">
          {SHORTCUT_GROUPS.map(group => (
            <div key={group.title} className="rp-shortcuts-group">
              <h3 className="rp-shortcuts-group-title">{group.title}</h3>
              <div className="rp-shortcuts-list">
                {group.shortcuts.map((shortcut, i) => (
                  <div key={i} className="rp-shortcut-row">
                    <span className="rp-shortcut-label">{shortcut.label}</span>
                    <span className="rp-shortcut-keys">
                      {shortcut.keys.map((key, j) => (
                        <React.Fragment key={j}>
                          {j > 0 && <span className="rp-shortcut-plus">+</span>}
                          <kbd className="rp-shortcut-key">{key}</kbd>
                        </React.Fragment>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="rp-shortcuts-footer">
          Press <kbd>?</kbd> to toggle this overlay
        </div>
      </div>
    </div>
  );
}
