/**
 * The keys of the canvas and what they are called. The menus read the same table, so a menu can not show
 * a key that does nothing. What the keys do with steps, `stepKey` knows for the step list, too.
 */
export interface Pressed { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }

export type CommandId =
  | "edit" | "title" | "above" | "below" | "group" | "open" | "pasteAbove" | "menu"
  | "larger" | "smaller" | "full" | "fit" | "chosen" | "foldIn" | "openIn" | "undo" | "redo";

/** "mod" is ⌘ on a Mac and Ctrl elsewhere. The place of the key counts, not its letter: so they work with a Korean keyboard. */
const KEYS: Record<CommandId, string[]> = {
  edit: ["Enter"],
  title: ["F2"],
  above: ["alt+shift+Enter"],
  below: ["alt+Enter", "Slash"],
  group: ["mod+KeyG"],
  open: ["mod+ArrowDown"],
  pasteAbove: ["mod+shift+KeyV"],
  menu: ["shift+F10", "ContextMenu", "ctrl+Enter"],
  larger: ["mod+Equal", "mod+shift+Equal", "mod+NumpadAdd"],
  smaller: ["mod+Minus", "mod+NumpadSubtract"],
  full: ["shift+Digit0"],
  fit: ["shift+Digit1"],
  chosen: ["shift+Digit2"],
  foldIn: ["alt+ArrowLeft"],
  openIn: ["alt+ArrowRight"],
  undo: ["mod+KeyZ"],
  redo: ["mod+shift+KeyZ"],
};

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function pressed({ code, metaKey, ctrlKey, altKey, shiftKey }: Pressed, mac: boolean): string {
  const mod = mac ? metaKey : ctrlKey;
  // Elsewhere the Windows key belongs to the system, on a Mac Ctrl is a key of its own.
  const ctrl = mac ? ctrlKey : metaKey;
  return `${mod ? "mod+" : ""}${ctrl ? "ctrl+" : ""}${altKey ? "alt+" : ""}${shiftKey ? "shift+" : ""}${code === "NumpadEnter" ? "Enter" : code}`;
}

export function commandOf(event: Pressed, mac = isMac): CommandId | null {
  const wanted = pressed(event, mac);
  return (Object.keys(KEYS) as CommandId[]).find((id) => KEYS[id].includes(wanted)) ?? null;
}

/** These two count in the whole editor and not only on the canvas, also in a field. Plain Enter never runs anything. */
export const RUN_KEYS = "mod+Enter";
export const STOP_KEYS = "mod+Period";

export function runKeyOf(event: Pressed, mac = isMac): "run" | "stop" | null {
  const wanted = pressed(event, mac);
  // On some keyboards the full stop has another place.
  const isStop = wanted === STOP_KEYS || (event.key === "." && wanted.replace(/[^+]*$/, "") === "mod+");
  return wanted === RUN_KEYS ? "run" : isStop ? "stop" : null;
}

/** A letter without other keys: with it the card for a new step opens. */
export const isLetter = ({ key, metaKey, ctrlKey, altKey }: Pressed): boolean => !metaKey && !ctrlKey && !altKey && /^\p{L}$/u.test(key);

const SIGNS: Record<string, string> = { mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧", Enter: "↩", Backspace: "⌫", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Equal: "+", Minus: "−", Slash: "/", Period: "." };
const WORDS: Record<string, string> = { mod: "Ctrl", ctrl: "Win", alt: "Alt", shift: "Shift", Enter: "Enter", Backspace: "Backspace", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Equal: "+", Minus: "−", Slash: "/", Period: "." };

/** As a menu shows it: "⇧⌥↩" on a Mac, "Alt+Shift+Enter" elsewhere. */
export function shown(keys: string, mac = isMac): string {
  const parts = keys.split("+").map((part) => (mac ? SIGNS : WORDS)[part] ?? part.replace(/^(Key|Digit)/, ""));
  if (!mac) return parts.join("+");
  // The order of Apple's own menus: ⌃⌥⇧⌘ and then the key.
  const order = "⌃⌥⇧⌘";
  return parts.slice(0, -1).sort((a, b) => order.indexOf(a) - order.indexOf(b)).join("") + parts.at(-1)!;
}

export const keysOf = (id: CommandId): string => shown(KEYS[id][0]);
