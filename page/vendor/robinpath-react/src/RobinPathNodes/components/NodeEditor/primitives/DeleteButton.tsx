import React from "react";

export interface DeleteButtonProps {
  onClick: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  className?: string;
}

export function DeleteButton({
  onClick,
  disabled,
  ariaLabel = "Delete",
  title,
  className = "",
}: DeleteButtonProps) {
  return (
    <button
      type="button"
      className={`rpne-delete ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden
      >
        <path
          d="M4 4L12 12M12 4L4 12"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}
