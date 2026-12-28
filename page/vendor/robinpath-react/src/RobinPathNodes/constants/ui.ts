/**
 * UI Constants for RobinPath components.
 * Centralized location for hardcoded values used across components.
 */

// Theme Editor window defaults
export const THEME_EDITOR = {
  DEFAULT_WIDTH: 680,
  DEFAULT_HEIGHT: 600,
  MIN_WIDTH: 680,
  MIN_HEIGHT: 150,
  EDIT_MODE_WIDTH: 1200,
  EDIT_MODE_HEIGHT: 800,
  POSITION_STORAGE_KEY: "comp-rp-theme__editor-position",
  SIZE_STORAGE_KEY: "comp-rp-theme__editor-size",
} as const;

// Node Form input types
export const INPUT_TYPES = [
  "string",
  "number",
  "literal",
  "textarea",
  "code",
  "var",
  "varname",
  "lastValue",
  "subexpr",
  "object",
  "array",
  "checkbox",
  "json",
  "boolean",
  "dropdown",
] as const;

export type InputType = (typeof INPUT_TYPES)[number];
