import { ReactNode } from "react";
import { IoIosArrowDown, IoIosArrowForward } from "react-icons/io";
import "./Accordion.css";

interface AccordionProps {
  label: ReactNode;
  content: ReactNode;
  isExpanded: boolean;
  onToggle: () => void;
  className?: string;
  ariaLabel?: string;
}

export function Accordion({
  label,
  content,
  isExpanded,
  onToggle,
  className = "",
  ariaLabel,
}: AccordionProps) {
  return (
    <div className={`comp-rp-accordion__group ${className}`}>
      <div
        className="comp-rp-accordion__header"
        onClick={onToggle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
        aria-label={ariaLabel || (isExpanded ? "Collapse" : "Expand")}
      >
        <span className="comp-rp-accordion__title">{label}</span>
        <span className="comp-rp-accordion__toggle">
          {isExpanded ? <IoIosArrowDown /> : <IoIosArrowForward />}
        </span>
      </div>
      {isExpanded && (
        <div className="comp-rp-accordion__content">{content}</div>
      )}
    </div>
  );
}
