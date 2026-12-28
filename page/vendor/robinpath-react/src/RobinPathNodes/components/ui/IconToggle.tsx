/**
 * Icon-only toggle button used across the tab bar / toolbar (navigator
 * tree, code side panel, etc.). Single visual style: 26×26 transparent
 * pill that highlights on hover and on `active`.
 *
 * Usage:
 *   <IconToggle
 *     active={codeMode}
 *     onClick={toggleCode}
 *     title="Toggle code editor"
 *     icon={<VscCode />}
 *   />
 *
 * Stays a dumb component — caller owns the active state and the
 * onClick handler. The class names follow the existing
 * `comp-rp-graph-tab-bar__nav-toggle` pattern; everywhere we mount
 * this component we get identical styling for free.
 */

import React from "react";

export interface IconToggleProps {
  active: boolean;
  icon: React.ReactNode;
  onClick: () => void;
  /** Tooltip + accessible name. */
  title: string;
  /** Optional override for the BEM block; defaults to nav-toggle's chip. */
  className?: string;
  /** Optional aria-label override; falls back to `title`. */
  ariaLabel?: string;
  disabled?: boolean;
}

const BASE_CLASS = "comp-rp-graph-tab-bar__nav-toggle";

export const IconToggle: React.FC<IconToggleProps> = ({
  active,
  icon,
  onClick,
  title,
  className,
  ariaLabel,
  disabled,
}) => {
  const cls = [
    className ?? BASE_CLASS,
    active ? `${className ?? BASE_CLASS}--active` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type="button"
      className={cls}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? title}
      aria-pressed={active}
      disabled={disabled}
    >
      {icon}
    </button>
  );
};
