/**
 * Theme Import/Export utilities
 * Pure functions for importing and exporting theme CSS files
 */

import type { Theme } from "../atoms";
import { exportThemeAsCSS } from "./themeUtils";

/**
 * Parse CSS file content to extract theme variables
 * @throws Error if the CSS is invalid or contains no robinpath variables
 */
function parseCSSTheme(cssText: string): Record<string, string> {
  const variables: Record<string, string> = {};

  // Find :root block by matching braces properly
  const rootIndex = cssText.indexOf(":root");
  if (rootIndex === -1) {
    throw new Error("No :root block found in CSS file");
  }

  // Find the opening brace after :root
  const braceStart = cssText.indexOf("{", rootIndex);
  if (braceStart === -1) {
    throw new Error("No opening brace found after :root");
  }

  // Find matching closing brace
  let braceCount = 0;
  let braceEnd = braceStart;
  for (let i = braceStart; i < cssText.length; i++) {
    if (cssText[i] === "{") braceCount++;
    if (cssText[i] === "}") {
      braceCount--;
      if (braceCount === 0) {
        braceEnd = i;
        break;
      }
    }
  }

  if (braceCount !== 0) {
    throw new Error("Unclosed :root block in CSS file");
  }

  const rootContent = cssText.substring(braceStart + 1, braceEnd);

  // Match CSS custom properties: --robinpath-name: value;
  // This regex handles values that may contain spaces, quotes, functions, etc.
  const variableRegex = /(--robinpath-[a-zA-Z0-9-]+):\s*([^;]+);/g;
  let match;

  while ((match = variableRegex.exec(rootContent)) !== null) {
    const varName = match[1].trim();
    const varValue = match[2].trim();

    // Skip if this line is a comment
    const lineStart = rootContent.lastIndexOf("\n", match.index);
    const line = rootContent.substring(Math.max(0, lineStart), match.index);
    if (line.includes("/*") && !line.includes("*/")) {
      continue; // Inside a multi-line comment
    }

    variables[varName] = varValue;
  }

  if (Object.keys(variables).length === 0) {
    throw new Error("No valid --robinpath- variables found in CSS file");
  }

  return variables;
}

/**
 * Extract theme name from filename
 */
function extractThemeNameFromFilename(filename: string): string {
  const nameWithoutExt = filename.replace(/\.css$/i, "");
  return nameWithoutExt.replace(/^comp-rp-theme__/, "") || "Imported Theme";
}

/**
 * Download a theme as a CSS file
 */
export function downloadThemeAsCSS(theme: Theme): void {
  const cssString = exportThemeAsCSS(theme);
  const blob = new Blob([cssString], { type: "text/css" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = `comp-rp-theme__${theme.name}.css`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

/**
 * Read a CSS file and parse theme variables
 * Returns a promise with the parsed variables and suggested theme name
 */
export function readThemeFromFile(
  file: File
): Promise<{ variables: Record<string, string>; themeName: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        if (!text) {
          throw new Error("File is empty");
        }

        const variables = parseCSSTheme(text);
        const themeName = extractThemeNameFromFilename(file.name);

        resolve({ variables, themeName });
      } catch (error) {
        reject(error);
      }
    };

    reader.onerror = () => {
      reject(new Error("Failed to read file"));
    };

    reader.readAsText(file);
  });
}
