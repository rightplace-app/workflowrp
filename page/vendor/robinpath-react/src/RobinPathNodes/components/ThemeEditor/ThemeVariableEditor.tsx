import React, { useMemo, useState, useCallback } from "react";
import { VscChevronDown, VscChevronRight } from "react-icons/vsc";
import { isColorValue, colorValueToHex, hexToOriginalFormat } from "../../utils/colorUtils";

interface ThemeVariableEditorProps {
  editedVariables: Record<string, string>;
  onVariableChange: (key: string, value: string) => void;
  onCategoryChange?: (category: string | null) => void;
}

type VariableGroup = Record<string, Array<{ key: string; value: string }>>;

/**
 * Groups CSS variables into logical categories for the theme editor.
 */
function groupVariables(variables: Record<string, string>): VariableGroup {
  const groups: VariableGroup = {
    "Accent Colors": [],
    "Surface Colors": [],
    "Text Colors": [],
    Selection: [],
    "Code Syntax Highlighting": [],
    "Code Selection & Highlight": [],
    "Canvas Button Colors": [],
    Scrollbar: [],
    Typography: [],
    Spacing: [],
    "Border Radius": [],
    Other: [],
  };

  Object.entries(variables).forEach(([key, value]) => {
    if (key.includes("accent-")) {
      groups["Accent Colors"].push({ key, value });
    } else if (key.includes("selection-box")) {
      groups["Selection"].push({ key, value });
    } else if (key.includes("scrollbar-")) {
      groups["Scrollbar"].push({ key, value });
    } else if (
      key.includes("bg-") ||
      key.includes("border-") ||
      key.includes("overlay") ||
      key.includes("bg-code") ||
      key.includes("indent-guide")
    ) {
      groups["Surface Colors"].push({ key, value });
    } else if (key.includes("text-")) {
      groups["Text Colors"].push({ key, value });
    } else if (
      key.includes("code-keyword") ||
      key.includes("code-function") ||
      key.includes("code-variable") ||
      key.includes("code-string") ||
      key.includes("code-operator") ||
      key.includes("code-identifier")
    ) {
      groups["Code Syntax Highlighting"].push({ key, value });
    } else if (
      key.includes("code-selection") ||
      key.includes("code-selected-node")
    ) {
      groups["Code Selection & Highlight"].push({ key, value });
    } else if (key.includes("button-canvas")) {
      groups["Canvas Button Colors"].push({ key, value });
    } else if (key.includes("font") || key.includes("letter")) {
      groups.Typography.push({ key, value });
    } else if (
      key.includes("spacing") ||
      key.includes("padding") ||
      key.includes("margin")
    ) {
      groups.Spacing.push({ key, value });
    } else if (key.includes("radius")) {
      groups["Border Radius"].push({ key, value });
    } else {
      groups.Other.push({ key, value });
    }
  });

  // Filter out empty groups
  return Object.fromEntries(
    Object.entries(groups).filter(([, vars]) => vars.length > 0)
  ) as VariableGroup;
}

/**
 * ThemeVariableEditor - Renders categorized CSS variable editor with color pickers.
 */
export function ThemeVariableEditor({
  editedVariables,
  onVariableChange,
  onCategoryChange,
}: ThemeVariableEditorProps) {
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(["Accent Colors"])
  );

  const groupedVariables = useMemo(
    () => groupVariables(editedVariables),
    [editedVariables]
  );

  const toggleCategory = useCallback(
    (category: string) => {
      setExpandedCategories((prev) => {
        const newExpanded = new Set(prev);
        if (newExpanded.has(category)) {
          newExpanded.delete(category);
          onCategoryChange?.(null);
        } else {
          newExpanded.add(category);
          onCategoryChange?.(category);
        }
        return newExpanded;
      });
    },
    [onCategoryChange]
  );

  return (
    <div className="comp-rp-theme__editor-variables-panel">
      <div className="comp-rp-theme__variable-editor-content">
        {Object.entries(groupedVariables).map(([category, variables]) => {
          const isCategoryExpanded = expandedCategories.has(category);
          return (
            <div key={category} className="comp-rp-theme__variable-category">
              <button
                className="comp-rp-theme__variable-category-header"
                onClick={() => toggleCategory(category)}
              >
                <span className="comp-rp-theme__variable-category-icon">
                  {isCategoryExpanded ? <VscChevronDown /> : <VscChevronRight />}
                </span>
                <span className="comp-rp-theme__variable-category-name">
                  {category}
                </span>
                <span className="comp-rp-theme__variable-category-count">
                  ({variables.length})
                </span>
              </button>

              {isCategoryExpanded && (
                <div className="comp-rp-theme__variable-table-container">
                  <table className="comp-rp-theme__variable-table">
                    <thead>
                      <tr>
                        <th>Variable Name</th>
                        <th>Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {variables.map(({ key, value }) => (
                        <tr key={key}>
                          <td className="comp-rp-theme__variable-name">
                            <code>{key.replace("--robinpath-", "")}</code>
                          </td>
                          <td className="comp-rp-theme__variable-value">
                            {isColorValue(value) ? (
                              <div className="comp-rp-theme__variable-color-picker">
                                <input
                                  type="color"
                                  value={colorValueToHex(value)}
                                  onChange={(e) => {
                                    const newValue = hexToOriginalFormat(
                                      e.target.value,
                                      value
                                    );
                                    onVariableChange(key, newValue);
                                  }}
                                  className="comp-rp-theme__variable-color-input"
                                />
                                <input
                                  type="text"
                                  value={value}
                                  onChange={(e) =>
                                    onVariableChange(key, e.target.value)
                                  }
                                  className="comp-rp-theme__variable-text-input"
                                />
                              </div>
                            ) : (
                              <input
                                type="text"
                                value={value}
                                onChange={(e) =>
                                  onVariableChange(key, e.target.value)
                                }
                                className="comp-rp-theme__variable-text-input"
                              />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
