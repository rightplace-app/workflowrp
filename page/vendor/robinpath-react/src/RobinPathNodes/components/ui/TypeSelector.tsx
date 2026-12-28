import React, { useState, useRef, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { usePortalContainer, usePortalPositionOffset } from "../../contexts/PortalContext";
import "./TypeSelector.css";

export interface TypeOption {
  value: string;
  label: string;
}

export interface TypeCategory {
  label: string;
  options: TypeOption[];
}

interface TypeSelectorProps {
  value: string;
  onChange: (value: string) => void;
  categories: TypeCategory[];
  className?: string;
}

export function TypeSelector({
  value,
  onChange,
  categories,
  className = "",
}: TypeSelectorProps) {
  const portalContainer = usePortalContainer();
  const portalOffset = usePortalPositionOffset();
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0, width: 0, showAbove: false, maxHeight: 400 });
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Find current label from categories
  const currentLabel = (() => {
    for (const category of categories) {
      const found = category.options.find((opt) => opt.value === value);
      if (found) return found.label;
    }
    return value;
  })();

  // Calculate dropdown position (above or below)
  useLayoutEffect(() => {
    if (isOpen && containerRef.current) {
      const containerRect = containerRef.current.getBoundingClientRect();
      const dropdownHeight = dropdownRef.current?.scrollHeight || 200;
      const spaceBelow = window.innerHeight - containerRect.bottom;
      const spaceAbove = containerRect.top;

      const shouldShowAbove =
        spaceBelow < dropdownHeight + 8 && spaceAbove > spaceBelow;

      const maxH = Math.min(300, shouldShowAbove ? spaceAbove - 8 : spaceBelow - 8);
      const renderedHeight = Math.min(dropdownHeight, maxH);

      const top = shouldShowAbove
        ? containerRect.top - renderedHeight - 4
        : containerRect.bottom + 4;

      setDropdownPosition({
        top,
        left: containerRect.left,
        width: containerRect.width,
        showAbove: shouldShowAbove,
        maxHeight: maxH,
      });
    }
  }, [isOpen]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleSelect = (optionValue: string) => {
    onChange(optionValue);
    setIsOpen(false);
  };

  const handleToggle = () => {
    setIsOpen(!isOpen);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setIsOpen(!isOpen);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  const dropdownContent = isOpen && (
    <div
      ref={dropdownRef}
      className={`comp-rp-type-selector__dropdown ${dropdownPosition.showAbove ? "comp-rp-type-selector__dropdown-above" : ""}`}
      role="listbox"
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        top: dropdownPosition.top - portalOffset.y,
        left: dropdownPosition.left - portalOffset.x,
        minWidth: dropdownPosition.width,
        maxHeight: Math.min(dropdownPosition.maxHeight, 300),
        pointerEvents: "auto",
      }}
    >
      {categories.map((category, categoryIndex) => (
        <div key={category.label} className="comp-rp-type-selector__category">
          <div className="comp-rp-type-selector__category-label">
            {category.label}
          </div>
          {category.options.map((option) => (
            <div
              key={option.value}
              className={`comp-rp-type-selector__option ${
                value === option.value ? "selected" : ""
              }`}
              onClick={() => handleSelect(option.value)}
              role="option"
              aria-selected={value === option.value}
            >
              {option.label}
            </div>
          ))}
          {categoryIndex < categories.length - 1 && (
            <div className="comp-rp-type-selector__divider" />
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div
      className={`comp-rp-type-selector ${className}`}
      ref={containerRef}
    >
      <button
        type="button"
        className="comp-rp-type-selector__trigger"
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="comp-rp-type-selector__value">{currentLabel}</span>
        <svg
          className={`comp-rp-type-selector__arrow ${isOpen ? "open" : ""}`}
          width="10"
          height="6"
          viewBox="0 0 10 6"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M1 1L5 5L9 1"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {dropdownContent && createPortal(dropdownContent, portalContainer)}
    </div>
  );
}

// Type labels for display. Kept short and Title Cased so they read as
// UI options rather than identifier strings ("resource" → "Resource").
const TYPE_LABELS: Record<string, string> = {
  lastValue: "Last Value",
  subexpr: "Sub Expression",
  var: "Variable",
  varname: "Variable Name",
  string: "String",
  number: "Number",
  literal: "Literal",
  textarea: "Text Area",
  code: "Code",
  object: "Object",
  array: "Array",
  checkbox: "Checkbox",
  json: "JSON",
  boolean: "Boolean",
  dropdown: "Dropdown",
  resource: "Resource",
  select: "Select",
  multiselect: "Multi-select",
  date: "Date",
  datetime: "Date & Time",
  file: "File",
  richtext: "Rich Text",
  color: "Color",
};

// Types that belong to "References" category
const REFERENCE_TYPES = ["lastValue", "subexpr", "var"];

// Pre-defined categories for command argument types
export const COMMAND_ARG_TYPE_CATEGORIES: TypeCategory[] = [
  {
    label: "References",
    options: [
      { value: "lastValue", label: "Last Value" },
      { value: "subexpr", label: "Sub Expression" },
      { value: "var", label: "Variable" },
    ],
  },
  {
    label: "Values",
    options: [
      { value: "string", label: "String" },
      { value: "number", label: "Number" },
      { value: "literal", label: "Literal" },
      { value: "object", label: "Object" },
      { value: "array", label: "Array" },
    ],
  },
];

/**
 * Creates categorized type options from an array of allowed types.
 * Separates "References" (lastValue, subexpr, var) from "Values" (everything else).
 */
export function createTypeCategories(allowedTypes: string[]): TypeCategory[] {
  const references: TypeOption[] = [];
  const values: TypeOption[] = [];

  for (const type of allowedTypes) {
    const option: TypeOption = {
      value: type,
      label: TYPE_LABELS[type] || type,
    };

    if (REFERENCE_TYPES.includes(type)) {
      references.push(option);
    } else {
      values.push(option);
    }
  }

  const categories: TypeCategory[] = [];

  // Add References first if there are any
  if (references.length > 0) {
    categories.push({ label: "References", options: references });
  }

  // Add Values if there are any
  if (values.length > 0) {
    categories.push({ label: "Values", options: values });
  }

  return categories;
}
