// RightPlace's colours for the code editor.

/** What a word of the script is, and the variable of `.wf-editor` with its colour. The panel shows a line of the script in the same ones. */
const WORDS: Record<string, { name: string; fontStyle?: string }> = {
  "": { name: "--foreground" },
  keyword: { name: "--wf-code-word", fontStyle: "bold" },
  "keyword.operator": { name: "--foreground", fontStyle: "" },
  variable: { name: "--wf-code-name" },
  string: { name: "--wf-code-text" },
  "string.escape": { name: "--wf-code-text" },
  number: { name: "--wf-code-text" },
  "constant.language": { name: "--wf-code-text" },
  "type.identifier": { name: "--foreground" },
  function: { name: "--foreground" },
  identifier: { name: "--foreground" },
  operator: { name: "--foreground" },
  delimiter: { name: "--foreground" },
  "delimiter.bracket": { name: "--foreground" },
  comment: { name: "--muted-foreground", fontStyle: "" },
  annotation: { name: "--muted-foreground" },
};

/** The code editor takes its colours as hex values, not as CSS variables. `inside`: an element that knows the variables. */
export function codeTheme(dark: boolean, inside: Element = document.documentElement) {
  const brush = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  // A mix of colours is worked out only when it is the colour of something, so an element has to wear it.
  const worn = inside.appendChild(document.createElement("i"));
  const hex = (name: string) => {
    worn.style.color = `var(${name})`;
    if (!brush || getComputedStyle(inside).getPropertyValue(name) === "") return undefined;
    brush.clearRect(0, 0, 1, 1);
    brush.fillStyle = getComputedStyle(worn).color;
    brush.fillRect(0, 0, 1, 1);
    return `#${[...brush.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  };
  const colors = {
    "editor.background": hex("--background"), "editorGutter.background": hex("--background"), "editor.foreground": hex("--foreground"),
    "editorLineNumber.foreground": hex("--muted-foreground"), "editorLineNumber.activeForeground": hex("--muted-foreground"), "editorCursor.foreground": hex("--foreground"),
    // Brackets are no colour of their own.
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((depth) => [`editorBracketHighlight.foreground${depth}`, hex("--foreground")])),
  };
  const rules = Object.entries(WORDS).map(([token, { name, fontStyle }]) => ({ token, foreground: hex(name)?.slice(1), ...(fontStyle === undefined ? {} : { fontStyle }) }));
  worn.remove();
  return {
    base: dark ? ("vs-dark" as const) : ("vs" as const),
    inherit: true,
    rules: rules.filter((rule) => rule.foreground !== undefined),
    colors: Object.fromEntries(Object.entries(colors).filter((entry): entry is [string, string] => entry[1] !== undefined)),
  };
}
