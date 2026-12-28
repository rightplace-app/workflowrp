import React, { forwardRef } from "react";
import "./Input.css";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  inputClassName?: string;
  label?: string | React.ReactNode;
  labelClassName?: string;
  required?: boolean;
  width?: string | number;
  onDelete?: () => void;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    className = "",
    label,
    labelClassName = "",
    required,
    width,
    onDelete,
    ...props
  },
  ref
) {
  const combinedClassName = `robinpath-input ${className}`.trim();

  const inputStyle: React.CSSProperties = width
    ? { width: typeof width === "number" ? `${width}px` : width }
    : {};

  const input = (
    <input
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      {...props}
      ref={ref}
      className={combinedClassName}
      style={{
        ...inputStyle,
        paddingRight: onDelete ? "2rem" : undefined,
        ...props.style,
      }}
    />
  );

  const inputWithDelete = onDelete ? (
    <div className="comp-rp-input__container">
      {input}
      <button
        type="button"
        onClick={onDelete}
        className="comp-rp-input__delete-button"
        aria-label="Delete"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M4 4L12 12M12 4L4 12"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  ) : (
    input
  );

  if (label) {
    return (
      <div className="comp-rp-input__wrapper">
        <div className={`comp-rp-input__label ${labelClassName}`}>
          {label}
          {required && <span className="comp-rp-input__required">*</span>}
        </div>
        <div className="comp-rp-input__value">{inputWithDelete}</div>
      </div>
    );
  }

  return inputWithDelete;
});
