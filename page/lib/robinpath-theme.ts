// RightPlace's theme as the variables the RobinPath editor reads. The names
// and choices come from the retired RobinPath page's `robinpathThemeMapping.ts`.
// The values are RightPlace's own CSS variables, so a theme change (light or
// dark) shows at once and there is one mapping for both.
const of = (color: string, percent: number, over = "transparent") => `color-mix(in oklch, var(--${color}) ${percent}%, ${over})`;
const BACK = "var(--background)";

const TEXT = "var(--rp-text-size, 13px)";
const FONT = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "RightPlace UI", Roboto, Helvetica, Arial, sans-serif';
const DIM = of("foreground", 78, BACK);
const FAINT = of("foreground", 70, BACK);

const ACCENTS: Record<string, string> = {
  cyan: "primary", blue: "chart-1", green: "chart-2", emerald: "chart-2", yellow: "chart-3", indigo: "chart-4", purple: "chart-4", orange: "chart-5", red: "destructive",
};

export const ROBINPATH_THEME: Record<string, string> = {
  ...px({
    // Not "inherit": as a custom property's value that means "not set", and the stylesheets fall back to their own.
    "font-family": FONT, "mono-font": FONT, "font-size": TEXT, "font-size-base": TEXT, "font-size-sm": TEXT, "font-size-s": TEXT, "font-size-xs": TEXT,
    "font-size-xxs": `calc(${TEXT} * 0.925)`, "font-size-xxx": `calc(${TEXT} * 0.85)`,
    "font-weight-normal": "normal", "font-weight-medium": "500", "font-weight-bold": "600", "letter-spacing": "0",

    "editor-header-height": "var(--toolbar-height)", "editor-header-px": "0.5rem", "editor-tab-height": "var(--toolbar-height)", "editor-tab-px": "0.5rem",
    "editor-title-size": "inherit", "editor-content-padding": "0.75rem", "editor-section-gap": "1rem",

    "spacing-1": "0.25rem", "spacing-2": "0.5rem", "spacing-3": "0.75rem", "spacing-4": "1rem", "spacing-5": "1.25rem", "spacing-6": "1.5rem", "spacing-8": "2rem",
    "spacing-3-half": "0.375rem", "padding-base": "0.5rem", "padding-large": "1rem", "padding-small": "0.25rem", "margin-base": "0.5rem", "margin-large": "1rem", "margin-small": "0.25rem",
    "radius-sm": "0.125rem", "radius-md": "0.25rem", "radius-lg": "0.375rem", "radius-xl": "0.5rem", "radius-full": "9999px",

    "bg": BACK, "bg-main": BACK, "bg-canvas": "var(--pane, var(--background))", "bg-card": "var(--card)", "bg-secondary": "var(--secondary)", "bg-active": "var(--secondary)",
    "bg-input": of("card", 50, BACK), "bg-input-dim": "var(--card)", "bg-muted": "var(--muted)", "bg-section": "var(--muted)", "bg-section-dim": of("muted", 80, BACK),
    "bg-section-highlight": "var(--secondary)", "bg-breadcrumb": of("primary", 15, BACK), "bg-code": of("foreground", 5),
    "text-breadcrumb-main": "var(--foreground)", "text-breadcrumb-dim": DIM,
    "border": "var(--border)", "border-main": "var(--border)", "border-dim": "var(--border)", "border-soft": "var(--border)", "border-hover": of("foreground", 30), "border-focus": "var(--ring)", "border-section": of("border", 70),
    "overlay-light": of("foreground", 3), "overlay-medium": of("foreground", 6), "resize-handle-hover": "var(--ring)",
    "bg-button-canvas": "var(--card)", "border-button-canvas": "var(--border)", "text-button-canvas": "var(--foreground)", "bg-button-canvas-hover": "var(--secondary)",
    "border-button-canvas-hover": of("foreground", 30), "bg-button-canvas-active": of("secondary", 80, "var(--foreground)"),

    "text": "var(--foreground)", "text-main": "var(--foreground)", "text-dim": DIM, "text-soft": DIM, "text-muted": DIM, "text-faint": FAINT, "text-description": FAINT, "text-error": "var(--destructive)",
    "danger": "var(--destructive)", "danger-soft": of("destructive", 20), "accent": "var(--primary)",

    "code-keyword": "var(--chart-4)", "code-function": "var(--primary)", "code-variable": "var(--chart-1)", "code-string": "var(--chart-3)", "code-operator": "var(--chart-5)", "code-property": "var(--chart-1)", "code-identifier": "var(--foreground)",
    "code-selection": of("primary", 25), "code-selected-node": of("primary", 20), "code-selected-node-border": of("primary", 50),
    "selection-box-bg": of("primary", 15), "selection-box-border": of("primary", 50),

    "scrollbar-width": "8px", "scrollbar-track-bg": "transparent", "scrollbar-thumb-bg": of("foreground", 20), "scrollbar-thumb-hover-bg": of("foreground", 35), "scrollbar-thumb": of("foreground", 20), "scrollbar-thumb-hover": of("foreground", 35), "scrollbar-thumb-radius": "4px",
  }),
  ...px(Object.fromEntries(Object.entries(ACCENTS).flatMap(([name, from]) => [[`accent-${name}`, `var(--${from})`], [`accent-${name}-dim`, of(from, 20)], [`accent-${name}-hover`, of(from, 85, "var(--foreground)")]]))),
};

function px(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [`--robinpath-${name}`, value]));
}

/** The code editor takes its colours as hex values, not as CSS variables. */
export function codeTheme(dark: boolean) {
  const style = getComputedStyle(document.documentElement);
  const brush = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const hex = (name: string) => {
    if (!brush) return undefined;
    brush.clearRect(0, 0, 1, 1);
    brush.fillStyle = style.getPropertyValue(name).trim();
    brush.fillRect(0, 0, 1, 1);
    return `#${[...brush.getImageData(0, 0, 1, 1).data].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  };
  const colors = { "editor.background": hex("--background"), "editorGutter.background": hex("--background"), "editor.foreground": hex("--foreground") };
  return {
    base: dark ? ("vs-dark" as const) : ("vs" as const),
    inherit: true,
    rules: [],
    colors: Object.fromEntries(Object.entries(colors).filter((entry): entry is [string, string] => entry[1] !== undefined)),
  };
}
