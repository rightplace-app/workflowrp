import { useEffect, useRef, forwardRef } from "react";
import "./AutoSizeTextarea.css";

interface AutoSizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  maxHeight?: number;
  minHeight?: number;
  label?: string;
  labelClassName?: string;
  required?: boolean;
  onDelete?: () => void;
}

export const AutoSizeTextarea = forwardRef<
  HTMLTextAreaElement,
  AutoSizeTextareaProps
>(function AutoSizeTextarea(
  {
    value,
    onChange,
    maxHeight = 240,
    minHeight,
    className = "",
    style,
    label,
    labelClassName = "",
    required,
    onDelete,
    ...props
  },
  forwardedRef
) {
  const internalRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // Always use internalRef for height calculations
    const el = internalRef.current;
    if (!el) return;

    // Reset height to auto to get accurate scrollHeight
    el.style.height = "auto";

    // Calculate new height based on content
    const scrollHeight = el.scrollHeight;

    // Apply minHeight first if provided
    let newHeight = scrollHeight;
    if (minHeight !== undefined) {
      newHeight = Math.max(scrollHeight, minHeight);
    }

    // Then apply maxHeight constraint
    newHeight = Math.min(newHeight, maxHeight);

    // Apply final height
    el.style.height = newHeight + "px";

    // Handle overflow - show scrollbar if content exceeds maxHeight
    if (scrollHeight > maxHeight) {
      el.style.overflowY = "auto";
    } else {
      el.style.overflowY = "hidden";
    }
  }, [value, maxHeight, minHeight]);

  // Handle ref - support both callback ref and object ref
  const setRef = (element: HTMLTextAreaElement | null) => {
    // Always set internal ref for height calculations
    internalRef.current = element;

    // Also forward to parent ref if provided
    if (forwardedRef) {
      if (typeof forwardedRef === "function") {
        forwardedRef(element);
      } else {
        forwardedRef.current = element;
      }
    }
  };

  const textarea = (
    <textarea
      ref={setRef}
      value={value}
      onChange={onChange}
      className={`comp-rp-autosize-textarea ${className}`}
      style={{
        overflow: "hidden",
        resize: "none",
        paddingRight: onDelete ? "2rem" : undefined,
        ...style,
      }}
      rows={1}
      {...props}
    />
  );

  const textareaWithDelete = onDelete ? (
    <div className="comp-rp-autosize-textarea__container">
      {textarea}
      <button
        type="button"
        onClick={onDelete}
        className="comp-rp-autosize-textarea__delete-button"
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
    textarea
  );

  if (label) {
    return (
      <div className="comp-rp-autosize-textarea__wrapper">
        <div className={`comp-rp-autosize-textarea__label ${labelClassName}`}>
          {label}
          {required && (
            <span className="comp-rp-autosize-textarea__required">*</span>
          )}
        </div>
        <div className="comp-rp-autosize-textarea__value">
          {textareaWithDelete}
        </div>
      </div>
    );
  }

  return textareaWithDelete;
});
