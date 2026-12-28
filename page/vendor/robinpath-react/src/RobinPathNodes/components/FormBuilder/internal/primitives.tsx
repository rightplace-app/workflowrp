/**
 * Internal UI primitives for the form-builder.
 *
 * Ported from the WP plugin's `components/wp/index.tsx`. Three reasons
 * to keep this as a separate file inside the lib instead of using the
 * lib's own `components/ui/{Input,AutoSizeTextarea,CustomSelect}.tsx`:
 *
 *   1. WP shape ergonomics — `optional`, `error`, integrated label —
 *      that the lib primitives don't expose. Bumping the lib `Input`
 *      would mean an API change every existing consumer has to adapt
 *      to.
 *   2. Inline styles avoid host CSS specificity wars (these primitives
 *      need to render inside both Tauri and WP admin without theme
 *      bleed).
 *   3. Self-contained — moving the form-builder out later (or into a
 *      separate package) doesn't require lib-side coordination.
 *
 * Hardcoded color literals from WP are replaced by the lib's
 * `--robinpath-*` CSS variables so the primitives blend with the
 * library's theme instead of dragging WordPress admin colors across
 * every host.
 */

import React, { useState } from "react";

// Token map. Names are kept identical to WP's `colors as C` so the
// ported FormBuilder files don't need to change — only the underlying
// values point at the lib's real CSS vars. The lib's vocabulary is
// shorter than WP's, so several "WP only" tokens (subtle / muted /
// hover / blue-light / red-light / strong / etc.) collapse onto the
// closest lib equivalent. The result: dark-host editors get the dark
// theme automatically; light hosts (WP admin) get the light theme.
//
// Lib token reference (defined in src/robinpath-host.css for both
// dark + light themes, plus injected by the in-editor JS theme
// presets):
//   bg-main / bg-canvas / bg-card / bg-active / bg-input / bg-section
//   border-main / border-dim / border-focus / border-section
//   text-main / text-dim / text-muted / text-error / text-description
//   accent-blue (+ -dim), accent-cyan, accent-orange, accent-green,
//   accent-red, accent-indigo, accent-yellow
export const colors = {
  // Text
  text: "var(--robinpath-text-main, #0f172a)",
  textSecondary: "var(--robinpath-text-dim, #475569)",
  textMuted: "var(--robinpath-text-muted, #64748b)",
  textFaint: "var(--robinpath-text-description, #94a3b8)",
  textWhite: "#fff",
  textError: "var(--robinpath-text-error, #dc2626)",
  textSuccess: "var(--robinpath-accent-green, #16a34a)",
  textLink: "var(--robinpath-accent-blue, #2563eb)",
  // Backgrounds
  bg: "var(--robinpath-bg-card, #fff)",
  bgSubtle: "var(--robinpath-bg-canvas, #f8fafc)",
  bgMuted: "var(--robinpath-bg-section, #f1f5f9)",
  bgHover: "var(--robinpath-bg-active, #f8fafc)",
  bgBlue: "var(--robinpath-accent-blue, #2563eb)",
  bgBlueDark: "var(--robinpath-accent-blue-dim, #1d4ed8)",
  bgBlueLight: "var(--robinpath-accent-blue-dim, #eff6ff)",
  bgRedLight: "var(--robinpath-accent-red-dim, #fef2f2)",
  bgGreenLight: "var(--robinpath-accent-green-dim, #f0fdf4)",
  // Borders
  border: "var(--robinpath-border-main, #e2e8f0)",
  borderStrong: "var(--robinpath-border-section, #cbd5e1)",
  borderFocus: "var(--robinpath-border-focus, #2563eb)",
  borderBlue: "var(--robinpath-border-focus, #bfdbfe)",
  borderRed: "var(--robinpath-text-error, #fecaca)",
  borderGreen: "var(--robinpath-accent-green, #a7f3d0)",
  // Misc
  radius: 10,
  radiusSm: 6,
  radiusMd: 8,
  shadow: "0 1px 3px rgba(0,0,0,0.1)",
  focusRing: "0 0 0 3px var(--robinpath-accent-blue-dim, rgba(37,99,235,0.08))",
} as const;

const C = colors;

// ── Button ──────────────────────────────────────────────────────────

type BtnVariant = "primary" | "outline" | "ghost" | "danger";
type BtnSize = "sm" | "md" | "lg";

const btnBase: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  border: "none",
  cursor: "pointer",
  fontWeight: 600,
  transition: "background 0.15s, opacity 0.15s",
  whiteSpace: "nowrap",
};

const btnVariants: Record<BtnVariant, React.CSSProperties> = {
  primary: { background: C.bgBlue, color: C.textWhite, borderRadius: C.radiusMd },
  outline: {
    background: C.bg,
    color: C.textSecondary,
    border: `1px solid ${C.border}`,
    borderRadius: C.radiusSm,
  },
  ghost: { background: "transparent", color: C.textMuted, borderRadius: C.radiusSm },
  danger: {
    background: C.bg,
    color: C.textError,
    border: `1px solid ${C.borderRed}`,
    borderRadius: C.radiusSm,
  },
};

const btnSizes: Record<BtnSize, React.CSSProperties> = {
  sm: { padding: "4px 10px", fontSize: 12 },
  md: { padding: "6px 14px", fontSize: 13 },
  lg: { padding: "8px 18px", fontSize: 14 },
};

export function WpButton({
  variant = "primary",
  size = "md",
  disabled,
  children,
  onClick,
  style,
  ...rest
}: {
  variant?: BtnVariant;
  size?: BtnSize;
  disabled?: boolean;
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent) => void;
  style?: React.CSSProperties;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "style">) {
  const [hover, setHover] = useState(false);
  const hoverBg =
    variant === "primary" ? C.bgBlueDark : variant === "ghost" ? C.bgMuted : undefined;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        ...btnBase,
        ...btnVariants[variant],
        ...btnSizes[size],
        ...(hover && hoverBg ? { background: hoverBg } : {}),
        ...(disabled ? { opacity: 0.5, cursor: "not-allowed" } : {}),
        ...style,
      }}
      {...rest}
    >
      {children}
    </button>
  );
}

// ── Input ───────────────────────────────────────────────────────────

export function WpInput({
  label,
  required,
  optional,
  error,
  style: extraStyle,
  ...props
}: {
  label?: string;
  required?: boolean;
  optional?: boolean;
  error?: string;
  style?: React.CSSProperties;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "style">) {
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ marginBottom: 0 }}>
      {label && (
        <label
          style={{
            display: "block",
            fontSize: 12.5,
            fontWeight: 600,
            color: C.textSecondary,
            marginBottom: 6,
          }}
        >
          {label}
          {required && <span style={{ color: C.textError, marginLeft: 2 }}>*</span>}
          {optional && (
            <span style={{ color: C.textFaint, fontWeight: 400, marginLeft: 4 }}>
              (optional)
            </span>
          )}
        </label>
      )}
      <input
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          width: "100%",
          padding: "7px 10px",
          border: `1px solid ${error ? C.borderRed : focused ? C.borderFocus : C.border}`,
          borderRadius: C.radiusSm,
          fontSize: 13.5,
          color: C.text,
          background: C.bg,
          outline: "none",
          boxSizing: "border-box",
          boxShadow: focused ? C.focusRing : "none",
          transition: "border-color 0.15s, box-shadow 0.15s",
          ...extraStyle,
        }}
        {...props}
      />
      {error && (
        <p style={{ fontSize: 12, color: C.textError, marginTop: 4, marginBottom: 0 }}>{error}</p>
      )}
    </div>
  );
}

// ── Textarea ────────────────────────────────────────────────────────

export function WpTextarea({
  label,
  required,
  optional,
  error,
  rows = 3,
  style: extraStyle,
  ...props
}: {
  label?: string;
  required?: boolean;
  optional?: boolean;
  error?: string;
  rows?: number;
  style?: React.CSSProperties;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "style">) {
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ marginBottom: 0 }}>
      {label && (
        <label
          style={{
            display: "block",
            fontSize: 12.5,
            fontWeight: 600,
            color: C.textSecondary,
            marginBottom: 6,
          }}
        >
          {label}
          {required && <span style={{ color: C.textError, marginLeft: 2 }}>*</span>}
          {optional && (
            <span style={{ color: C.textFaint, fontWeight: 400, marginLeft: 4 }}>
              (optional)
            </span>
          )}
        </label>
      )}
      <textarea
        rows={rows}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          width: "100%",
          padding: "7px 10px",
          border: `1px solid ${error ? C.borderRed : focused ? C.borderFocus : C.border}`,
          borderRadius: C.radiusSm,
          fontSize: 13,
          color: C.text,
          background: C.bg,
          outline: "none",
          boxSizing: "border-box",
          resize: "vertical",
          fontFamily: "inherit",
          boxShadow: focused ? C.focusRing : "none",
          transition: "border-color 0.15s, box-shadow 0.15s",
          ...extraStyle,
        }}
        {...props}
      />
      {error && (
        <p style={{ fontSize: 12, color: C.textError, marginTop: 4, marginBottom: 0 }}>{error}</p>
      )}
    </div>
  );
}

// ── Modal ───────────────────────────────────────────────────────────

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 440,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}) {
  if (!open) return null;
  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0,0,0,0.45)",
          zIndex: 100000,
        }}
      />
      <div
        style={{
          position: "fixed",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width,
          maxWidth: "calc(100vw - 40px)",
          maxHeight: "85vh",
          overflow: "auto",
          background: C.bg,
          borderRadius: 14,
          boxShadow: "0 24px 80px rgba(0,0,0,0.2)",
          zIndex: 100001,
        }}
      >
        <div style={{ padding: "24px 24px 0" }}>
          <h3 style={{ fontSize: 18, fontWeight: 700, color: C.text, margin: "0 0 4px" }}>
            {title}
          </h3>
          {description && (
            <p style={{ fontSize: 13.5, color: C.textMuted, margin: "0 0 20px" }}>{description}</p>
          )}
          {children}
        </div>
        {footer && (
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 8,
              padding: "16px 24px",
              marginTop: 12,
              borderTop: `1px solid ${C.border}`,
              background: C.bgSubtle,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </>
  );
}
