import React, { useState } from "react";
import { VscChevronRight } from "react-icons/vsc";
import type { IconType } from "react-icons";

export interface InfoAccordionProps {
  /** Stable id — used as React key when rendered in a list. */
  id: string;
  /** Section label (rendered uppercase via CSS letter-spacing). */
  label: string;
  /** Icon component, e.g. one of `react-icons/vsc`. */
  icon?: IconType;
  /** Optional small numeric badge in the header. */
  badge?: number;
  /** Always-visible content on the header right (e.g. status pill). */
  info?: React.ReactNode;
  /** Hover-revealed actions on the right. */
  actions?: React.ReactNode;
  /** Default expanded state (uncontrolled). */
  defaultOpen?: boolean;
  /** Controlled open state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}

/**
 * Collapsible section that mirrors rightplace-core's `SortableAccordion`
 * pattern: chevron-rotates header, icon, uppercase label, optional
 * count badge, hover-revealed actions, body collapses below.
 *
 * Visual chrome only — no drag/sort. Plain CSS using the project's
 * existing `--robinpath-*` tokens so it slots into the dark panel.
 */
export function InfoAccordion({
  label,
  icon: Icon,
  badge,
  info,
  actions,
  defaultOpen = true,
  open,
  onOpenChange,
  children,
}: InfoAccordionProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = open ?? internalOpen;

  const toggle = () => {
    const next = !isOpen;
    if (open === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <div
      className={`comp-rp-info-accordion ${
        isOpen
          ? "comp-rp-info-accordion--open"
          : "comp-rp-info-accordion--closed"
      }`}
    >
      <div className="comp-rp-info-accordion__header">
        <button
          type="button"
          className="comp-rp-info-accordion__trigger"
          onClick={toggle}
          aria-expanded={isOpen}
        >
          <span className="comp-rp-info-accordion__chevron">
            <VscChevronRight />
          </span>
          {Icon && (
            <span className="comp-rp-info-accordion__icon">
              <Icon />
            </span>
          )}
          <span className="comp-rp-info-accordion__title">{label}</span>
          {badge != null && badge > 0 && (
            <span className="comp-rp-info-accordion__badge">{badge}</span>
          )}
        </button>
        {info && (
          <span className="comp-rp-info-accordion__info">{info}</span>
        )}
        {actions && (
          <span className="comp-rp-info-accordion__actions">{actions}</span>
        )}
      </div>
      {isOpen && (
        <div className="comp-rp-info-accordion__body">{children}</div>
      )}
    </div>
  );
}
