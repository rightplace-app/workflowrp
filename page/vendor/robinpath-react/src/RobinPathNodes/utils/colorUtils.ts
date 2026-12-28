/**
 * Color utility functions for handling color format conversions.
 */

/**
 * Check if a value is a valid color string (hex or rgba/rgb).
 */
export function isColorValue(value: string | undefined | null): boolean {
  if (!value) return false;
  return /^#([0-9A-Fa-f]{3,8})$|^rgba?\(/.test(value.trim());
}

/**
 * Expand shorthand hex color (#RGB) to full hex (#RRGGBB). (internal use)
 */
function expandShorthandHex(hex: string): string {
  if (hex.length === 4) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  return hex;
}

/**
 * Parse RGB/RGBA string to components. (internal use)
 * Returns null if parsing fails.
 */
function parseRgba(
  value: string
): { r: number; g: number; b: number; a?: number } | null {
  const match = value.match(
    /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/
  );
  if (match) {
    return {
      r: parseInt(match[1], 10),
      g: parseInt(match[2], 10),
      b: parseInt(match[3], 10),
      a: match[4] ? parseFloat(match[4]) : undefined,
    };
  }
  return null;
}

/**
 * Convert a hex color string to RGB components. (internal use)
 */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const expanded = expandShorthandHex(hex);
  return {
    r: parseInt(expanded.slice(1, 3), 16),
    g: parseInt(expanded.slice(3, 5), 16),
    b: parseInt(expanded.slice(5, 7), 16),
  };
}

/**
 * Convert RGB components to hex string. (internal use)
 */
function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Convert any color value (hex, rgb, rgba) to hex format for color input.
 * Used for <input type="color"> which only accepts hex.
 */
export function colorValueToHex(value: string): string {
  // If already hex, expand shorthand if needed
  if (value.startsWith("#")) {
    return expandShorthandHex(value);
  }

  // Try to parse rgba/rgb
  const rgba = parseRgba(value);
  if (rgba) {
    return rgbToHex(rgba.r, rgba.g, rgba.b);
  }

  return "#000000";
}

/**
 * Convert hex color to the same format as the original value.
 * Preserves rgba/rgb format if the original used that format.
 */
export function hexToOriginalFormat(hex: string, originalValue: string): string {
  const { r, g, b } = hexToRgb(hex);

  // If original was rgba, keep as rgba
  if (originalValue.startsWith("rgba")) {
    const alphaMatch = originalValue.match(/rgba?\([^)]+,\s*([\d.]+)\)/);
    const alpha = alphaMatch ? alphaMatch[1] : "1";
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // If original was rgb, keep as rgb
  if (originalValue.startsWith("rgb") && !originalValue.startsWith("rgba")) {
    return `rgb(${r}, ${g}, ${b})`;
  }

  // Otherwise return hex
  return hex;
}

/**
 * Lighten a hex color by a percentage (0-100). (internal use)
 */
function lightenColor(hex: string, percent: number): string {
  const { r, g, b } = hexToRgb(hex);
  const factor = percent / 100;
  return rgbToHex(
    Math.round(r + (255 - r) * factor),
    Math.round(g + (255 - g) * factor),
    Math.round(b + (255 - b) * factor)
  );
}

/**
 * Darken a hex color by a percentage (0-100). (internal use)
 */
function darkenColor(hex: string, percent: number): string {
  const { r, g, b } = hexToRgb(hex);
  const factor = 1 - percent / 100;
  return rgbToHex(
    Math.round(r * factor),
    Math.round(g * factor),
    Math.round(b * factor)
  );
}

/**
 * Get a contrasting text color (black or white) for a given background color. (internal use)
 */
function getContrastingTextColor(hex: string): "#000000" | "#ffffff" {
  const { r, g, b } = hexToRgb(hex);
  // Using relative luminance formula
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? "#000000" : "#ffffff";
}
