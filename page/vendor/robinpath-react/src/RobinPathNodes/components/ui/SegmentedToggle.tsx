import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface SegmentedToggleOption<T extends string> {
  /** Stable key written to `value` when this option becomes active. */
  value: T;
  /** Optional icon shown before / instead of the label. */
  icon?: React.ReactNode;
  /** Visible label. Pass `null` for icon-only buttons. */
  label?: React.ReactNode;
  /** Tooltip + aria-label. */
  title?: string;
  /** Modifier className suffix appended to `__view-toggle-option--`. */
  shape?: "icon" | "text";
}

interface SegmentedToggleProps<T extends string> {
  options: ReadonlyArray<SegmentedToggleOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  /** Whether the whole toggle is visible. When false, renders nothing
   *  but the parent's CSS transition can fade/collapse the wrapper. */
  className?: string;
}

/**
 * Segmented pill with a sliding active "thumb" — the highlighted
 * background animates between buttons instead of jumping. Reuses the
 * existing `comp-rp-graph-tab-bar__view-toggle*` class names so the
 * surrounding chrome (border, padding, font) stays identical to the
 * original static markup.
 */
export function SegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: SegmentedToggleProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef(new Map<T, HTMLButtonElement>());
  const [thumbStyle, setThumbStyle] = useState<{
    left: number;
    width: number;
    height: number;
    visible: boolean;
  }>({ left: 0, width: 0, height: 0, visible: false });

  // Measure the active button on mount, on value change, and when the
  // container resizes (font load, parent width change). useLayoutEffect
  // so the thumb appears in the right spot before the browser paints
  // — avoids a one-frame flash from (0,0) on first render.
  const recalc = () => {
    const btn = buttonRefs.current.get(value);
    const container = containerRef.current;
    if (!btn || !container) return;
    const cRect = container.getBoundingClientRect();
    const bRect = btn.getBoundingClientRect();
    setThumbStyle({
      left: bRect.left - cRect.left,
      width: bRect.width,
      height: bRect.height,
      visible: true,
    });
  };

  useLayoutEffect(() => {
    recalc();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options.length]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => recalc());
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={containerRef}
      className={`comp-rp-graph-tab-bar__view-toggle${className ? ` ${className}` : ""}`}
      role="group"
      aria-label={ariaLabel}
    >
      <span
        className="comp-rp-graph-tab-bar__view-toggle-thumb"
        aria-hidden
        style={{
          left: thumbStyle.left,
          width: thumbStyle.width,
          height: thumbStyle.height,
          opacity: thumbStyle.visible ? 1 : 0,
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        const shape = opt.shape ?? (opt.label ? "text" : "icon");
        return (
          <button
            key={opt.value}
            ref={(el) => {
              if (el) buttonRefs.current.set(opt.value, el);
              else buttonRefs.current.delete(opt.value);
            }}
            type="button"
            className={`comp-rp-graph-tab-bar__view-toggle-option comp-rp-graph-tab-bar__view-toggle-option--${shape}${
              active ? " comp-rp-graph-tab-bar__view-toggle-option--active" : ""
            }`}
            onClick={() => onChange(opt.value)}
            title={opt.title}
            aria-label={opt.title}
            aria-pressed={active}
          >
            {opt.icon && (
              <span className="comp-rp-graph-tab-bar__view-toggle-icon" aria-hidden>
                {opt.icon}
              </span>
            )}
            {opt.label && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
