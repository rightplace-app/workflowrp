import { localStorage } from "../../../shims/storage";
import type { Theme } from "../atoms";

const THEME_STORAGE_KEY = "comp-rp-theme__variables";

/**
 * Inject CSS variables into the document root
 */
export function injectTheme(theme: Theme): void {
  const root = document.documentElement;

  Object.entries(theme.variables).forEach(([key, value]) => {
    root.style.setProperty(key, value);
  });
}

/**
 * Remove CSS variables from the document root (internal use)
 */
function removeTheme(): void {
  const root = document.documentElement;

  // Get all CSS variables that start with --robinpath-
  const computedStyle = getComputedStyle(root);
  const allProperties = Array.from(document.styleSheets)
    .flatMap((sheet) => {
      try {
        return Array.from(sheet.cssRules || []);
      } catch {
        return [];
      }
    })
    .filter((rule) => rule instanceof CSSStyleRule)
    .flatMap((rule) => {
      if (rule instanceof CSSStyleRule && rule.selectorText === ":root") {
        return Array.from(rule.style);
      }
      return [];
    })
    .filter((prop) => prop.startsWith("--robinpath-"));

  // Remove all --robinpath- variables
  allProperties.forEach((prop) => {
    root.style.removeProperty(prop);
  });

  // Also remove from style attribute
  const variables = Object.keys(getStoredTheme()?.variables || {});
  variables.forEach((key) => {
    root.style.removeProperty(key);
  });
}

/**
 * Save theme to localStorage (internal use)
 */
function saveThemeToStorage(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
  } catch (e) {
    console.error("Failed to save theme to localStorage:", e);
  }
}

/**
 * Load theme from localStorage
 */
export function loadThemeFromStorage(): Theme | null {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error("Failed to load theme from localStorage:", e);
  }
  return null;
}

/**
 * Get stored theme (internal use)
 */
function getStoredTheme(): Theme | null {
  return loadThemeFromStorage();
}

/**
 * Export theme as CSS string
 */
export function exportThemeAsCSS(theme: Theme): string {
  let css = `:root {\n`;

  const variables = Object.entries(theme.variables);

  // Group variables by category for better readability
  const categories: Record<string, string[]> = {
    typography: [],
    spacing: [],
    "border-radius": [],
    "colors-accents": [],
    "surface-colors": [],
    "text-colors": [],
    other: [],
  };

  variables.forEach(([key, value]) => {
    if (key.includes("font") || key.includes("letter")) {
      categories.typography.push(`  ${key}: ${value};`);
    } else if (
      key.includes("spacing") ||
      key.includes("padding") ||
      key.includes("margin")
    ) {
      categories.spacing.push(`  ${key}: ${value};`);
    } else if (key.includes("radius")) {
      categories["border-radius"].push(`  ${key}: ${value};`);
    } else if (key.includes("accent")) {
      categories["colors-accents"].push(`  ${key}: ${value};`);
    } else if (
      key.includes("bg") ||
      key.includes("border") ||
      key.includes("overlay")
    ) {
      categories["surface-colors"].push(`  ${key}: ${value};`);
    } else if (key.includes("text")) {
      categories["text-colors"].push(`  ${key}: ${value};`);
    } else {
      categories.other.push(`  ${key}: ${value};`);
    }
  });

  const categoryNames: Record<string, string> = {
    typography: "  /* --- Typography --- */\n",
    spacing: "\n  /* --- Spacing --- */\n",
    "border-radius": "\n  /* --- Border Radius --- */\n",
    "colors-accents": "\n  /* --- Colors (Brand & Accents) --- */\n",
    "surface-colors": "\n  /* --- Surface Colors --- */\n",
    "text-colors": "\n  /* --- Text Colors --- */\n",
    other: "\n  /* --- Other --- */\n",
  };

  Object.entries(categories).forEach(([category, vars]) => {
    if (vars.length > 0) {
      css += categoryNames[category] || `\n  /* --- ${category} --- */\n`;
      css += vars.join("\n") + "\n";
    }
  });

  css += "}\n";

  return css;
}

/**
 * Apply theme (inject and save)
 */
export function applyTheme(theme: Theme): void {
  // Remove all existing --robinpath- variables first
  const root = document.documentElement;
  const allProperties = Array.from(document.styleSheets)
    .flatMap((sheet) => {
      try {
        return Array.from(sheet.cssRules || []);
      } catch {
        return [];
      }
    })
    .filter((rule) => rule instanceof CSSStyleRule)
    .flatMap((rule) => {
      if (rule instanceof CSSStyleRule && rule.selectorText === ":root") {
        return Array.from(rule.style);
      }
      return [];
    })
    .filter((prop) => prop.startsWith("--robinpath-"));

  // Remove all --robinpath- variables from style attribute
  allProperties.forEach((prop) => {
    root.style.removeProperty(prop);
  });

  // Also remove from stored theme if exists
  const storedTheme = getStoredTheme();
  if (storedTheme) {
    Object.keys(storedTheme.variables).forEach((key) => {
      root.style.removeProperty(key);
    });
  }

  // Now inject the new theme
  injectTheme(theme);
  saveThemeToStorage(theme);
}
