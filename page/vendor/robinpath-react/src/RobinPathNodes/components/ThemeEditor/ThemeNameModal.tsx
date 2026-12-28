/**
 * ThemeNameModal - Modal for entering theme name when saving
 */

import React, { useRef, useEffect } from "react";
import { VscChromeClose } from "react-icons/vsc";

interface ThemeNameModalProps {
  isOpen: boolean;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

export function ThemeNameModal({
  isOpen,
  value,
  onChange,
  onSave,
  onCancel,
}: ThemeNameModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when modal opens
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="comp-rp-theme__name-modal-overlay" onClick={onCancel}>
      <div
        className="comp-rp-theme__name-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="comp-rp-theme__name-modal-header">
          <h3 className="comp-rp-theme__name-modal-title">Save Theme</h3>
          <button
            className="comp-rp-theme__name-modal-close"
            onClick={onCancel}
            aria-label="Close"
          >
            <VscChromeClose />
          </button>
        </div>
        <p className="comp-rp-theme__name-modal-description">
          Enter a name for your custom theme. This will save your current theme
          settings.
        </p>
        <div className="comp-rp-theme__name-modal-field">
          <label className="comp-rp-theme__name-modal-label">Name</label>
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onSave();
              } else if (e.key === "Escape") {
                onCancel();
              }
            }}
            placeholder="Enter theme name..."
            className="comp-rp-theme__name-input"
          />
        </div>
        <div className="comp-rp-theme__name-modal-actions">
          <button
            className="comp-rp-theme__name-cancel-button"
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
          <button
            className="comp-rp-theme__name-save-button"
            onClick={onSave}
            type="button"
          >
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
}
