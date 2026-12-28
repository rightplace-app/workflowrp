import React, { forwardRef } from "react";
import { FiChevronDown } from "react-icons/fi";
import "./Select.css";

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string | React.ReactNode;
  labelClassName?: string;
  required?: boolean;
  width?: string | number;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      className = "",
      label,
      labelClassName = "",
      required,
      width,
      children,
      ...props
    },
    ref
  ) {
    const combinedClassName = `robinpath-select ${className}`.trim();

    const containerStyle: React.CSSProperties = width
      ? { width: typeof width === "number" ? `${width}px` : width }
      : {};

    const selectStyle: React.CSSProperties = width
      ? { width: typeof width === "number" ? `${width}px` : width }
      : {};

    const select = (
      <div className="comp-rp-select__container" style={containerStyle}>
        <select
          {...props}
          ref={ref}
          className={combinedClassName}
          style={{ ...selectStyle, ...props.style }}
        >
          {children}
        </select>
        <FiChevronDown className="comp-rp-select__arrow" aria-hidden="true" />
      </div>
    );

    if (label) {
      return (
        <div className="comp-rp-select__wrapper">
          <div className={`comp-rp-select__label ${labelClassName}`}>
            {label}
            {required && <span className="comp-rp-select__required">*</span>}
          </div>
          <div className="comp-rp-select__value">{select}</div>
        </div>
      );
    }

    return select;
  }
);
