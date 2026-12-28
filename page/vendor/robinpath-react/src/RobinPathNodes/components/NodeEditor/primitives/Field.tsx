import React, { useId, useState } from "react";

export interface FieldProps {
  label?: React.ReactNode;
  required?: boolean;
  help?: React.ReactNode;
  htmlFor?: string;
  inline?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Field({
  label,
  required,
  help,
  htmlFor,
  inline,
  className = "",
  children,
}: FieldProps) {
  const generatedId = useId();
  const labelId = htmlFor ? undefined : `rpne-field-label-${generatedId}`;
  const [helpOpen, setHelpOpen] = useState(false);

  const root = ["rpne-field", inline ? "rpne-field--inline" : "", className]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={root}>
      {label != null && (
        <label
          id={labelId}
          htmlFor={htmlFor}
          className="rpne-field__label"
        >
          <span>{label}</span>
          {required && (
            <span className="rpne-field__required" aria-hidden>
              *
            </span>
          )}
          {help && (
            <button
              type="button"
              className="rpne-field__help-toggle"
              onClick={(e) => {
                e.preventDefault();
                setHelpOpen((v) => !v);
              }}
              aria-expanded={helpOpen}
              aria-label="Toggle help"
            >
              ?
            </button>
          )}
        </label>
      )}
      <div className="rpne-field__control">{children}</div>
      {help && helpOpen && <div className="rpne-field__help">{help}</div>}
    </div>
  );
}
