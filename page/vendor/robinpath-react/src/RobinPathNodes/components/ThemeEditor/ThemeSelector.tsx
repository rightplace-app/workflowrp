/**
 * ThemeSelector - Theme selection grid with preview cards
 */

import React from "react";
import { VscEdit, VscTrash } from "react-icons/vsc";
import { AiOutlineDownload } from "react-icons/ai";
import type { Theme, ThemeId } from "../../atoms";

interface ThemeSelectorProps {
  availableThemes: Theme[];
  currentThemeId: ThemeId;
  onThemeChange: (themeId: ThemeId) => void;
  onEditTheme: (themeId: ThemeId) => void;
  onDeleteTheme: (themeId: ThemeId) => void;
  onExportTheme: (theme: Theme) => void;
  isCustomTheme: (themeId: ThemeId) => boolean;
}

export function ThemeSelector({
  availableThemes,
  currentThemeId,
  onThemeChange,
  onEditTheme,
  onDeleteTheme,
  onExportTheme,
  isCustomTheme,
}: ThemeSelectorProps) {
  return (
    <div className="comp-rp-theme__selector">
      <label className="comp-rp-theme__selector-label">Select Theme:</label>
      <div className="comp-rp-theme__options">
        {availableThemes.map((theme) => {
          const isSelected = currentThemeId === theme.id;
          const isCustom = isCustomTheme(theme.id);

          return (
            <div key={theme.id} className="comp-rp-theme__option-wrapper">
              <div
                className={`comp-rp-theme__option ${
                  isSelected ? "comp-rp-theme__option-selected" : ""
                }`}
                onClick={() => onThemeChange(theme.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onThemeChange(theme.id);
                  }
                }}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
              >
                <ThemePreviewCard theme={theme} />
                <div className="comp-rp-theme__option-footer">
                  <span className="comp-rp-theme__option-name">
                    {theme.name}
                  </span>
                  <div className="comp-rp-theme__option-actions">
                    <button
                      className="comp-rp-theme__action-button comp-rp-theme__export-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onExportTheme(theme);
                      }}
                      title="Export theme"
                      aria-label="Export theme"
                    >
                      <AiOutlineDownload />
                    </button>
                    <button
                      className="comp-rp-theme__action-button comp-rp-theme__edit-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditTheme(theme.id);
                      }}
                      title="Edit theme"
                      aria-label="Edit theme"
                    >
                      <VscEdit />
                    </button>
                    {isCustom && (
                      <button
                        className="comp-rp-theme__action-button comp-rp-theme__delete-button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteTheme(theme.id);
                        }}
                        title="Delete theme"
                        aria-label="Delete theme"
                      >
                        <VscTrash />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * ThemePreviewCard - Small preview of theme colors
 */
function ThemePreviewCard({ theme }: { theme: Theme }) {
  return (
    <div
      className="comp-rp-theme__preview-banner"
      style={{
        backgroundColor: theme.variables["--robinpath-bg-main"],
        borderColor: theme.variables["--robinpath-border-main"],
      }}
    >
      <div
        className="comp-rp-theme__preview-container"
        style={{
          backgroundColor: theme.variables["--robinpath-bg-canvas"],
        }}
      >
        <div
          className="comp-rp-theme__preview-card"
          style={{
            backgroundColor: theme.variables["--robinpath-bg-card"],
            borderColor: theme.variables["--robinpath-border-main"],
          }}
        >
          <div className="comp-rp-theme__preview-header">
            <div
              className="comp-rp-theme__preview-dot"
              style={{
                backgroundColor: theme.variables["--robinpath-accent-blue"],
              }}
            />
            <div
              className="comp-rp-theme__preview-dot"
              style={{
                backgroundColor: theme.variables["--robinpath-accent-cyan"],
              }}
            />
            <div
              className="comp-rp-theme__preview-dot"
              style={{
                backgroundColor: theme.variables["--robinpath-accent-green"],
              }}
            />
          </div>
          <div className="comp-rp-theme__preview-lines">
            <div
              className="comp-rp-theme__preview-line"
              style={{
                backgroundColor: theme.variables["--robinpath-text-main"],
              }}
            />
            <div
              className="comp-rp-theme__preview-line comp-rp-theme__preview-line-short"
              style={{
                backgroundColor: theme.variables["--robinpath-text-dim"],
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
