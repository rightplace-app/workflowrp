import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiChevronDown } from "react-icons/fi";
import "./CustomSelect.css";

export interface CustomSelectOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
}

export interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  label?: React.ReactNode;
  labelClassName?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  width?: string | number;
  /** Optional id for the trigger button, used by external <label htmlFor>. */
  id?: string;
  /** Forwarded to the trigger button. */
  name?: string;
}

/**
 * React-based dropdown that replaces native `<select>`. Renders a
 * trigger styled to match the rest of the form chrome and a
 * portalled menu so it can escape overflow-clipped panels.
 *
 * Same shape as the host's other selects: label / required / value /
 * onChange. No animation — matches the project's "no transitions on
 * hover" rule.
 */
export function CustomSelect({
  value,
  onChange,
  options,
  placeholder,
  label,
  labelClassName = "",
  required,
  disabled,
  className = "",
  width,
  id,
  name,
}: CustomSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuRect, setMenuRect] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);
  const triggerLabel = selected ? selected.label : placeholder || "";

  useEffect(() => {
    if (!isOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  // Re-measure on open + on scroll/resize so the menu tracks the
  // trigger when something behind it shifts.
  useEffect(() => {
    if (!isOpen) {
      setMenuRect(null);
      return;
    }
    const measure = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuRect({
        top: rect.bottom + 4,
        left: rect.left,
        width: rect.width,
      });
    };
    measure();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [isOpen]);

  const triggerStyle: React.CSSProperties = {};
  if (width != null) {
    triggerStyle.width = typeof width === "number" ? `${width}px` : width;
  }

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      id={id}
      name={name}
      disabled={disabled}
      className={`comp-rp-custom-select__trigger ${className}`.trim()}
      style={triggerStyle}
      onClick={() => !disabled && setIsOpen((v) => !v)}
      aria-haspopup="listbox"
      aria-expanded={isOpen}
    >
      <span
        className={`comp-rp-custom-select__value${
          selected ? "" : " comp-rp-custom-select__value--placeholder"
        }`}
      >
        {triggerLabel}
      </span>
      <FiChevronDown className="comp-rp-custom-select__chevron" aria-hidden />
    </button>
  );

  const menu =
    isOpen && menuRect
      ? createPortal(
          <div
            ref={menuRef}
            className="comp-rp-custom-select__menu"
            style={{
              top: `${menuRect.top}px`,
              left: `${menuRect.left}px`,
              minWidth: `${menuRect.width}px`,
            }}
            role="listbox"
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  type="button"
                  key={opt.value}
                  className={`comp-rp-custom-select__option${
                    isSelected
                      ? " comp-rp-custom-select__option--selected"
                      : ""
                  }${
                    opt.disabled
                      ? " comp-rp-custom-select__option--disabled"
                      : ""
                  }`}
                  disabled={opt.disabled}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  role="option"
                  aria-selected={isSelected}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>,
          document.body
        )
      : null;

  if (label) {
    return (
      <div className="comp-rp-custom-select__wrapper">
        <div className={`comp-rp-custom-select__label ${labelClassName}`.trim()}>
          {label}
          {required && (
            <span className="comp-rp-custom-select__required">*</span>
          )}
        </div>
        {trigger}
        {menu}
      </div>
    );
  }

  return (
    <>
      {trigger}
      {menu}
    </>
  );
}
