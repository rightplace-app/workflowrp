import React from "react";

export interface ReadOnlyProps {
  value: React.ReactNode;
  emptyText?: string;
  className?: string;
  title?: string;
}

export function ReadOnly({
  value,
  emptyText = "—",
  className = "",
  title,
}: ReadOnlyProps) {
  const isEmpty =
    value == null ||
    (typeof value === "string" && value.trim().length === 0);

  const root = [
    "rpne-readonly",
    isEmpty ? "rpne-readonly--empty" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={root} title={title} role="textbox" aria-readonly>
      <span className="rpne-readonly__icon" aria-hidden>
        ⎘
      </span>
      <span>{isEmpty ? emptyText : value}</span>
    </span>
  );
}
