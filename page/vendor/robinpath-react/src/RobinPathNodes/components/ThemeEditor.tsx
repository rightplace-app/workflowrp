import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { useAtom } from "jotai";
import { VscChromeClose } from "react-icons/vsc";

import {
  currentThemeIdAtom,
  themePresets,
  customThemesAtom,
  type ThemeId,
  type Theme,
} from "../atoms";
import { applyTheme, injectTheme } from "../utils/themeUtils";
import { downloadThemeAsCSS, readThemeFromFile } from "../utils/themeImportExport";
import { THEME_EDITOR } from "../constants/ui";
import { useWindowDragging } from "../hooks/useWindowDragging";
import { usePortalContainer } from "../contexts/PortalContext";
import { ConfirmModal } from "./ConfirmModal";
import { MessageModal } from "./MessageModal";
import { ThemePreview } from "./ThemePreview";
import { ThemeVariableEditor } from "./ThemeEditor/ThemeVariableEditor";
import { ThemeSelector } from "./ThemeEditor/ThemeSelector";
import { Select } from "./ui/Select";
import { ThemeNameModal } from "./ThemeEditor/ThemeNameModal";
import "./ThemeEditor.css";

interface ThemeEditorProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ThemeEditor({ isOpen, onClose }: ThemeEditorProps) {
  const portalContainer = usePortalContainer();
  const [currentThemeId, setCurrentThemeId] = useAtom(currentThemeIdAtom);
  const [customThemes, setCustomThemes] = useAtom(customThemesAtom);

  // Window dragging/resizing
  const {
    position,
    size,
    isDragging,
    menuRef,
    handleDragBarMouseDown,
    handleResizeMouseDown,
    setPosition,
  } = useWindowDragging({
    positionStorageKey: THEME_EDITOR.POSITION_STORAGE_KEY,
    sizeStorageKey: THEME_EDITOR.SIZE_STORAGE_KEY,
    defaultWidth: THEME_EDITOR.DEFAULT_WIDTH,
    defaultHeight: THEME_EDITOR.DEFAULT_HEIGHT,
    minWidth: THEME_EDITOR.MIN_WIDTH,
    minHeight: THEME_EDITOR.MIN_HEIGHT,
    isOpen,
  });

  // Edit mode state
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingThemeId, setEditingThemeId] = useState<ThemeId | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [showThemeNameInput, setShowThemeNameInput] = useState(false);
  const [themeNameInput, setThemeNameInput] = useState("");
  const [baseTemplateId, setBaseTemplateId] = useState<ThemeId>("natural");

  // Modal state
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    onCancel: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
    onCancel: () => {},
  });
  const [messageModal, setMessageModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: "success" | "error" | "info";
  }>({
    isOpen: false,
    title: "",
    message: "",
    type: "info",
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Get current theme
  const currentTheme = useMemo(() => {
    if (customThemes[currentThemeId]) {
      return customThemes[currentThemeId];
    }
    if (themePresets[currentThemeId]) {
      return themePresets[currentThemeId];
    }
    return themePresets.natural;
  }, [currentThemeId, customThemes]);

  // Edited variables state
  const [editedVariables, setEditedVariables] = useState<Record<string, string>>(
    currentTheme.variables
  );

  // Update edited variables when theme changes
  useEffect(() => {
    setEditedVariables(currentTheme.variables);
  }, [currentTheme]);

  // Handle theme change
  const handleThemeChange = useCallback((themeId: ThemeId) => {
    const selectedTheme = customThemes[themeId] || themePresets[themeId];
    if (selectedTheme) {
      setCurrentThemeId(themeId);
      applyTheme(selectedTheme);
    }
  }, [customThemes, setCurrentThemeId]);

  // Get available themes (presets + custom themes)
  const availableThemes = useMemo(() => {
    const presetThemes = Object.values(themePresets);
    const custom = Object.values(customThemes);
    return [...presetThemes, ...custom];
  }, [customThemes]);

  // Check if theme is custom
  const isCustomTheme = useCallback(
    (themeId: ThemeId): boolean => {
      return themeId in customThemes;
    },
    [customThemes]
  );

  // Handle variable change
  const handleVariableChange = useCallback((key: string, value: string) => {
    setEditedVariables((prev) => {
      const updated = { ...prev, [key]: value };
      const tempTheme: Theme = {
        id: "temp-preview",
        name: "Preview",
        variables: updated,
      };
      injectTheme(tempTheme);
      return updated;
    });
  }, []);

  // Handle category change from variable editor (for preview mode)
  const handleCategoryChange = useCallback((category: string | null) => {
    setActiveCategory(category);
  }, []);

  // Determine preview mode based on active category
  const getPreviewMode = (): "default" | "editor" | "scrollbar" | "selection" => {
    if (!activeCategory) return "default";
    const lower = activeCategory.toLowerCase();
    if (lower.includes("code") || lower.includes("editor")) return "editor";
    if (lower.includes("scroll")) return "scrollbar";
    if (lower.includes("selection")) return "selection";
    return "default";
  };

  // Handle exit edit mode
  const handleExitEditMode = useCallback(() => {
    setIsEditMode(false);
    setEditingThemeId(null);
    setShowThemeNameInput(false);
    setThemeNameInput("");
    // Restore original theme when exiting edit mode
    const originalTheme = customThemes[currentThemeId] || themePresets[currentThemeId];
    if (originalTheme) {
      applyTheme(originalTheme);
      setEditedVariables(originalTheme.variables);
    }
  }, [currentThemeId, customThemes]);

  // Helper function to save new custom theme
  const saveNewCustomTheme = useCallback(
    (name: string) => {
      const newThemeId = `custom-${Date.now()}` as ThemeId;
      const newTheme: Theme = {
        id: newThemeId,
        name,
        variables: editedVariables,
      };

      setCustomThemes((prev) => ({
        ...prev,
        [newThemeId]: newTheme,
      }));

      setCurrentThemeId(newThemeId);
      applyTheme(newTheme);
      setIsEditMode(false);
      setEditingThemeId(null);
      setShowThemeNameInput(false);
      setThemeNameInput("");

      setMessageModal({
        isOpen: true,
        title: "Success",
        message: `Theme "${name}" has been saved successfully!`,
        type: "success",
      });
    },
    [editedVariables, setCustomThemes, setCurrentThemeId]
  );

  // Save as custom theme (new theme)
  const handleSaveAsCustom = useCallback(() => {
    const trimmedName = (themeNameInput || '').trim();
    if (!trimmedName) {
      setMessageModal({
        isOpen: true,
        title: "Error",
        message: "Please enter a theme name.",
        type: "error",
      });
      return;
    }

    // Check if name already exists
    const existingTheme = [...Object.values(themePresets), ...Object.values(customThemes)].find(
      (t) => t.name.toLowerCase() === trimmedName.toLowerCase()
    );
    if (existingTheme) {
      setMessageModal({
        isOpen: true,
        title: "Error",
        message: `A theme named "${trimmedName}" already exists. Please choose a different name.`,
        type: "error",
      });
      return;
    }

    saveNewCustomTheme(trimmedName);
  }, [themeNameInput, customThemes, saveNewCustomTheme]);

  // Cancel theme name input
  const handleCancelThemeName = useCallback(() => {
    setShowThemeNameInput(false);
    setThemeNameInput("");
  }, []);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showThemeNameInput) {
          handleCancelThemeName();
        } else if (isEditMode) {
          handleExitEditMode();
        } else if (isOpen) {
          onClose();
        }
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen, isEditMode, showThemeNameInput, handleCancelThemeName, handleExitEditMode, onClose]);

  // Handle create new theme
  const handleCreateNewTheme = useCallback(() => {
    setIsEditMode(true);
    setEditingThemeId(null);
    setBaseTemplateId(currentThemeId);
    setEditedVariables(currentTheme.variables);
    injectTheme(currentTheme);
  }, [currentThemeId, currentTheme]);

  // Handle base template change in create mode
  const handleBaseTemplateChange = useCallback((templateId: ThemeId) => {
    if (editingThemeId !== null) return;

    const baseTheme = themePresets[templateId];
    if (baseTheme) {
      setBaseTemplateId(templateId);
      setEditedVariables(baseTheme.variables);
      injectTheme(baseTheme);
    }
  }, [editingThemeId]);

  // Handle edit theme
  const handleEditTheme = useCallback((themeId: ThemeId) => {
    const themeToEdit = customThemes[themeId] || themePresets[themeId];
    if (themeToEdit) {
      setIsEditMode(true);
      setEditingThemeId(themeId);
      setEditedVariables(themeToEdit.variables);
      injectTheme(themeToEdit);
    }
  }, [customThemes]);

  // Handle save theme (in edit mode)
  const handleSaveTheme = useCallback(() => {
    if (editingThemeId === null) {
      // Creating new theme - show name input
      setShowThemeNameInput(true);
    } else if (editingThemeId in customThemes) {
      // Updating existing custom theme
      const existingTheme = customThemes[editingThemeId];
      const updatedTheme: Theme = {
        ...existingTheme,
        variables: editedVariables,
      };

      setCustomThemes((prev) => ({
        ...prev,
        [editingThemeId]: updatedTheme,
      }));

      applyTheme(updatedTheme);
      setIsEditMode(false);
      setEditingThemeId(null);

      setMessageModal({
        isOpen: true,
        title: "Success",
        message: `Theme "${existingTheme.name}" has been updated!`,
        type: "success",
      });
    } else {
      // Editing a preset - save as new custom theme
      setShowThemeNameInput(true);
    }
  }, [editingThemeId, customThemes, editedVariables, setCustomThemes]);

  // Handle delete theme
  const handleDeleteTheme = useCallback((themeId: ThemeId) => {
    const themeToDelete = customThemes[themeId];
    if (!themeToDelete) return;

    setConfirmModal({
      isOpen: true,
      title: "Delete Theme",
      message: `Are you sure you want to delete "${themeToDelete.name}"? This action cannot be undone.`,
      onConfirm: () => {
        setCustomThemes((prev) => {
          const updated = { ...prev };
          delete updated[themeId];
          return updated;
        });

        // If deleted theme was current, switch to default
        if (currentThemeId === themeId) {
          setCurrentThemeId("natural");
          applyTheme(themePresets.natural);
        }

        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        setMessageModal({
          isOpen: true,
          title: "Deleted",
          message: `Theme "${themeToDelete.name}" has been deleted.`,
          type: "info",
        });
      },
      onCancel: () => setConfirmModal((prev) => ({ ...prev, isOpen: false })),
    });
  }, [customThemes, currentThemeId, setCustomThemes, setCurrentThemeId]);

  // Handle export theme
  const handleExportTheme = useCallback((theme: Theme) => {
    try {
      downloadThemeAsCSS(theme);
      setMessageModal({
        isOpen: true,
        title: "Success",
        message: `Theme "${theme.name}" has been exported.`,
        type: "success",
      });
    } catch (error) {
      setMessageModal({
        isOpen: true,
        title: "Error",
        message: `Failed to export theme: ${error instanceof Error ? error.message : "Unknown error"}`,
        type: "error",
      });
    }
  }, []);

  // Handle import theme
  const handleImportTheme = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  // Handle file selection for import
  const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const { variables: importedVariables, themeName } = await readThemeFromFile(file);

      setIsEditMode(true);
      setEditingThemeId(null);
      setBaseTemplateId("natural");
      setEditedVariables(importedVariables);

      const themeToApply: Theme = {
        id: `imported-${Date.now()}`,
        name: themeName,
        variables: importedVariables,
      };
      injectTheme(themeToApply);

      setMessageModal({
        isOpen: true,
        title: "Success",
        message: `Theme "${themeName}" imported successfully! You can now edit and save it.`,
        type: "success",
      });
    } catch (error) {
      setMessageModal({
        isOpen: true,
        title: "Error",
        message: `Failed to import theme: ${error instanceof Error ? error.message : "Unknown error"}`,
        type: "error",
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, []);

  // Calculate modal size and position based on mode
  const modalSize = isEditMode
    ? { width: THEME_EDITOR.EDIT_MODE_WIDTH, height: THEME_EDITOR.EDIT_MODE_HEIGHT }
    : size;
  const modalPosition = isEditMode
    ? {
        x: window.innerWidth / 2 - THEME_EDITOR.EDIT_MODE_WIDTH / 2 + window.scrollX,
        y: window.innerHeight / 2 - THEME_EDITOR.EDIT_MODE_HEIGHT / 2 + window.scrollY,
      }
    : position;

  if (!isOpen) return null;

  const portalContent = createPortal(
    <div
      ref={menuRef}
      className={`comp-rp-graph-tab-bar__theme-menu ${isEditMode ? "comp-rp-theme__editor-edit-mode" : ""}`}
      style={{
        left: `${modalPosition.x}px`,
        top: `${modalPosition.y}px`,
        width: `${modalSize.width}px`,
        height: `${modalSize.height}px`,
      }}
    >
      {!isEditMode && (
        <>
          <div
            className="comp-rp-graph-tab-bar__theme-menu-drag-bar"
            onMouseDown={handleDragBarMouseDown}
            style={{ cursor: isDragging ? "grabbing" : "move" }}
          />
          <button
            className="comp-rp-graph-tab-bar__theme-menu-close-button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close"
          >
            <VscChromeClose />
          </button>
          <div className="comp-rp-graph-tab-bar__theme-menu-content">
            <div className="comp-rp-theme__editor-header">
              <div className="comp-rp-theme__editor-header-text">
                <h2 className="comp-rp-theme__editor-title">Theme Editor</h2>
                <p className="comp-rp-theme__editor-description">
                  Select a theme to customize your design system. Changes are applied immediately.
                </p>
              </div>
              <button className="comp-rp-theme__create-button" onClick={handleCreateNewTheme}>
                Create a new theme
              </button>
            </div>

            <ThemeSelector
              availableThemes={availableThemes}
              currentThemeId={currentThemeId}
              onThemeChange={handleThemeChange}
              onEditTheme={handleEditTheme}
              onDeleteTheme={handleDeleteTheme}
              onExportTheme={handleExportTheme}
              isCustomTheme={isCustomTheme}
            />
          </div>
          {/* Resize handles */}
          <div
            className="comp-rp-graph-tab-bar__theme-menu-resize-handle comp-rp-resize-handle--nw"
            onMouseDown={(e) => handleResizeMouseDown(e, "nw")}
            style={{ cursor: "nwse-resize" }}
          />
          <div
            className="comp-rp-graph-tab-bar__theme-menu-resize-handle comp-rp-resize-handle--ne"
            onMouseDown={(e) => handleResizeMouseDown(e, "ne")}
            style={{ cursor: "nesw-resize" }}
          />
          <div
            className="comp-rp-graph-tab-bar__theme-menu-resize-handle comp-rp-resize-handle--sw"
            onMouseDown={(e) => handleResizeMouseDown(e, "sw")}
            style={{ cursor: "sw-resize" }}
          />
          <div
            className="comp-rp-graph-tab-bar__theme-menu-resize-handle comp-rp-resize-handle--se"
            onMouseDown={(e) => handleResizeMouseDown(e, "se")}
            style={{ cursor: "nwse-resize" }}
          />
        </>
      )}

      {isEditMode && (
        <div className="comp-rp-theme__editor-edit-mode-content">
          <div className="comp-rp-theme__editor-edit-header">
            <div className="comp-rp-theme__editor-edit-header-left">
              <h2 className="comp-rp-theme__editor-title">
                {editingThemeId === null
                  ? "Create New Theme"
                  : `Edit Theme: ${
                      themePresets[editingThemeId]?.name ||
                      customThemes[editingThemeId]?.name ||
                      "Theme"
                    }`}
              </h2>
              {editingThemeId === null && (
                <div className="comp-rp-theme__base-template-selector">
                  <label htmlFor="base-template-select" className="comp-rp-theme__base-template-label">
                    Base Template:
                  </label>
                  <Select
                    id="base-template-select"
                    value={baseTemplateId}
                    onChange={(e) => handleBaseTemplateChange(e.target.value as ThemeId)}
                    className="comp-rp-theme__base-template-select"
                  >
                    {Object.values(themePresets)
                      .filter((theme) => theme.id !== "custom")
                      .map((theme) => (
                        <option key={theme.id} value={theme.id}>
                          {theme.name}
                        </option>
                      ))}
                  </Select>
                </div>
              )}
            </div>
            <div className="comp-rp-theme__editor-edit-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept=".css"
                style={{ display: "none" }}
                onChange={handleFileChange}
              />
              <button
                className="comp-rp-theme__edit-import-button"
                onClick={handleImportTheme}
                title="Import theme from file"
              >
                Import
              </button>
              <button className="comp-rp-theme__edit-cancel-button" onClick={handleExitEditMode}>
                Cancel
              </button>
              <button className="comp-rp-theme__edit-save-button" onClick={handleSaveTheme}>
                Save
              </button>
            </div>
          </div>

          <div className="comp-rp-theme__editor-edit-body">
            <ThemeVariableEditor
              editedVariables={editedVariables}
              onVariableChange={handleVariableChange}
              onCategoryChange={handleCategoryChange}
            />
            <div className="comp-rp-theme__editor-preview-panel">
              <ThemePreview variables={editedVariables} previewMode={getPreviewMode()} />
            </div>
          </div>
        </div>
      )}

      {/* Theme name input modal */}
      <ThemeNameModal
        isOpen={showThemeNameInput && isEditMode}
        value={themeNameInput}
        onChange={setThemeNameInput}
        onSave={handleSaveAsCustom}
        onCancel={handleCancelThemeName}
      />
    </div>,
    portalContainer
  );

  return (
    <>
      {portalContent}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal({ ...confirmModal, isOpen: false })}
      />
      <MessageModal
        isOpen={messageModal.isOpen}
        title={messageModal.title}
        message={messageModal.message}
        type={messageModal.type}
        onConfirm={() => setMessageModal({ ...messageModal, isOpen: false })}
      />
    </>
  );
}
