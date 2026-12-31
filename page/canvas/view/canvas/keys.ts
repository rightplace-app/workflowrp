/**
 * All keys of the editor, once. What listens to the keys, the menus, the tooltips and the window with all
 * keys read this one table, so none of them can show a key that does nothing. `SHEET` at the end says in
 * words what each of them does; a test makes sure that it has every key of the table.
 */
export interface Pressed { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }

/*
 * "mod" is ⌘ on a Mac and Ctrl elsewhere, and the parts stand in the order mod, ctrl, alt, shift. The place
 * of the key counts, not its letter: so they work with a Korean keyboard. ⌘P, ⌘B, ⌘J, ⌘D, ⌘T, ⌘W, ⌘N, ⌘1
 * to ⌘9 and ⌘K are RightPlace's own and may not stand here.
 */

/** On the canvas, and most of them in the step list, too. */
const CANVAS = {
  edit: ["Enter"],
  title: ["F2"],
  above: ["alt+shift+Enter"],
  below: ["alt+Enter", "Slash"],
  group: ["mod+KeyG"],
  putInto: ["mod+alt+KeyG"],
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
} satisfies Record<string, string[]>;

/** With the chosen steps, wherever they are chosen: `stepKey` does them. */
const STEPS = {
  next: ["ArrowDown"],
  previous: ["ArrowUp"],
  into: ["ArrowRight"],
  back: ["ArrowLeft"],
  first: ["Home"],
  last: ["End"],
  nextTo: ["shift+ArrowDown"],
  previousTo: ["shift+ArrowUp"],
  firstTo: ["shift+Home"],
  lastTo: ["shift+End"],
  all: ["mod+KeyA"],
  copy: ["mod+KeyC"],
  cut: ["mod+KeyX"],
  paste: ["mod+KeyV"],
  pasteOver: ["mod+alt+KeyV"],
  up: ["alt+ArrowUp"],
  down: ["alt+ArrowDown"],
  duplicate: ["alt+shift+ArrowDown"],
  remove: ["Backspace", "Delete"],
  none: ["Escape"],
} satisfies Record<string, string[]>;

/** These two count also in a field. Plain Enter never runs anything. */
export const RUN_KEYS = "mod+Enter";
export const RUN_FROM_KEYS = "mod+shift+Enter";
export const STOP_KEYS = "mod+Period";

/** In the whole editor. `Editor` does them, and leaves some to a field or to the code. */
const EDITOR = {
  run: [RUN_KEYS],
  runFrom: [RUN_FROM_KEYS],
  stop: [STOP_KEYS],
  find: ["mod+KeyF"],
  code: ["mod+KeyE"],
  // Not ⌘K: in RightPlace that is the first half of its own keys for panes (⌘K W).
  everything: ["mod+shift+KeyK"],
  keys: ["shift+Slash"],
  area: ["F6"],
  areaBack: ["shift+F6"],
  made: ["F12"],
  used: ["shift+F12"],
  out: ["mod+ArrowUp"],
} satisfies Record<string, string[]>;

export type CommandId = keyof typeof CANVAS;
export type StepKeyId = keyof typeof STEPS;
export type EditorKeyId = keyof typeof EDITOR;
export type KeyId = CommandId | StepKeyId | EditorKeyId;

export const KEYS: Record<KeyId, string[]> = { ...CANVAS, ...STEPS, ...EDITOR };

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** These have the same name on every keyboard, and more than one place: the arrows also stand among the numbers. */
const NAMED = /^(Arrow(Up|Down|Left|Right)|Home|End|Enter|Escape|Backspace|Delete|F\d+)$/;

function pressed({ key, code, metaKey, ctrlKey, altKey, shiftKey }: Pressed, mac: boolean): string {
  const mod = mac ? metaKey : ctrlKey;
  // Elsewhere the Windows key belongs to the system, on a Mac Ctrl is a key of its own.
  const ctrl = mac ? ctrlKey : metaKey;
  const place = NAMED.test(key) ? key : code === "NumpadEnter" ? "Enter" : code;
  return `${mod ? "mod+" : ""}${ctrl ? "ctrl+" : ""}${altKey ? "alt+" : ""}${shiftKey ? "shift+" : ""}${place}`;
}

const idIn = <Id extends string>(table: Record<Id, string[]>) => (event: Pressed, mac = isMac): Id | null => {
  const wanted = pressed(event, mac);
  return (Object.keys(table) as Id[]).find((id) => table[id].includes(wanted)) ?? null;
};

export const commandOf = idIn<CommandId>(CANVAS);
export const stepKeyOf = idIn<StepKeyId>(STEPS);
const inEditor = idIn<EditorKeyId>(EDITOR);

export function editorKeyOf(event: Pressed, mac = isMac): EditorKeyId | null {
  const keys = pressed(event, mac).replace(/[^+]*$/, "");
  // On some keyboards these two signs have another place.
  if (event.key === "." && keys === "mod+") return "stop";
  if (event.key === "?" && (keys === "" || keys === "shift+")) return "keys";
  return inEditor(event, mac);
}

export function runKeyOf(event: Pressed, mac = isMac): "run" | "runFrom" | "stop" | null {
  const id = editorKeyOf(event, mac);
  return id === "run" || id === "runFrom" || id === "stop" ? id : null;
}

/** A letter without other keys: with it the card for a new step opens. */
export const isLetter = ({ key, metaKey, ctrlKey, altKey }: Pressed): boolean => !metaKey && !ctrlKey && !altKey && /^\p{L}$/u.test(key);

const SIGNS: Record<string, string> = { mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧", Enter: "↩", Backspace: "⌫", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Equal: "+", Minus: "−", Slash: "/", Period: ".", Escape: "Esc" };
const WORDS: Record<string, string> = { mod: "Ctrl", ctrl: "Win", alt: "Alt", shift: "Shift", Enter: "Enter", Backspace: "Backspace", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Equal: "+", Minus: "−", Slash: "/", Period: ".", Escape: "Esc" };

/** One by one, in the order of Apple's own menus: ⌃⌥⇧⌘ and then the key. */
export function signsOf(keys: string, mac = isMac): string[] {
  // Nobody thinks of this sign as two keys.
  if (keys === "shift+Slash") return ["?"];
  const parts = keys.split("+").map((part) => (mac ? SIGNS : WORDS)[part] ?? part.replace(/^(Key|Digit)/, ""));
  if (!mac) return parts;
  const order = "⌃⌥⇧⌘";
  return [...parts.slice(0, -1).sort((a, b) => order.indexOf(a) - order.indexOf(b)), parts.at(-1)!];
}

/** As a menu shows it: "⌥⇧↩" on a Mac, "Alt+Shift+Enter" elsewhere. */
export const shown = (keys: string, mac = isMac): string => signsOf(keys, mac).join(mac ? "" : "+");

export const keysOf = (id: KeyId): string => shown(KEYS[id][0]);

/* ------------------------------------------------- the window with all keys */

/**
 * `ids`: what of the table is meant, its first keys are shown. `signs`: what is no key of the table, because
 * it is done with the mouse or belongs to a field; "mod" and the other names are shown as above.
 */
export interface SheetRow { words: string; ids?: KeyId[]; signs?: string[] }
export interface SheetGroup { title: string; rows: SheetRow[] }

const shift = shown("shift");

export const SHEET: SheetGroup[] = [
  { title: "Going about", rows: [
    { ids: ["next", "previous"], words: "Next, previous step" },
    { ids: ["into", "back"], words: "Into a block or the next way, and back out" },
    { ids: ["first", "last"], words: "First, last step" },
    { ids: ["find"], words: "Find a step, a value, a name" },
    { ids: ["open"], words: "Open the function of the step" },
    { ids: ["out"], words: "Back to where you were" },
    { ids: ["made"], words: "To the step that makes the name" },
    { ids: ["used"], words: "Every step that uses the name" },
    { ids: ["area", "areaBack"], words: "Canvas, panel, step list; and back" },
    { ids: ["everything"], words: "Steps, new steps and commands by name" },
  ] },
  { title: "Changing", rows: [
    { ids: ["edit"], words: "Edit the first value" },
    { signs: ["Tab"], words: `Next value; with ${shift} the one before` },
    { ids: ["none"], words: "One layer back" },
    { ids: ["title"], words: "The title of the step" },
    { ids: ["code"], words: "Show or hide the code of the step" },
    { ids: ["undo"], words: "Undo, with its name in the footer" },
    { ids: ["redo"], words: "Redo" },
  ] },
  { title: "Adding", rows: [
    { signs: ["any letter"], words: "Search for a step to add below" },
    { ids: ["below"], words: "Add below; also /" },
    { ids: ["above"], words: "Add above" },
    { signs: ["Enter"], words: "Add the marked step" },
    { signs: ["shift", "Enter"], words: "Add it and go on with the next" },
  ] },
  { title: "Moving and copying", rows: [
    { ids: ["up"], words: "Move up, also out of a block" },
    { ids: ["down"], words: "Move down, also into a block" },
    { ids: ["nextTo", "previousTo"], words: `Choose up to there; also ${shift} and a press` },
    { ids: ["firstTo", "lastTo"], words: "Choose up to the first, the last step" },
    { signs: ["mod", "press"], words: "One step more, or less" },
    { ids: ["all"], words: "Choose all steps" },
    { ids: ["putInto"], words: "Put into …" },
    { ids: ["group"], words: "Put into a Do group" },
    { ids: ["duplicate"], words: "Duplicate below" },
    { ids: ["copy"], words: "Copy" },
    { ids: ["cut"], words: "Cut" },
    { ids: ["paste"], words: "Paste below" },
    { ids: ["pasteAbove"], words: "Paste above" },
    { ids: ["pasteOver"], words: "Paste in its place" },
    { ids: ["remove"], words: "Delete, only on the canvas and in the step list" },
  ] },
  { title: "Looking", rows: [
    { ids: ["full"], words: "100%" },
    { ids: ["fit"], words: "See all of it" },
    { ids: ["chosen"], words: "See the chosen steps" },
    { ids: ["larger", "smaller"], words: "Larger, smaller" },
    { signs: ["Space"], words: "Hold and drag to move the canvas; scrolling does it too" },
    { signs: ["drag"], words: "Over empty canvas: a box that chooses" },
    { ids: ["foldIn", "openIn"], words: "Fold all inside a block, open all" },
    { ids: ["menu"], words: "The menu of the step" },
    { ids: ["keys"], words: "This window" },
  ] },
  { title: "Running", rows: [
    { ids: ["run"], words: "Run, from every field" },
    { ids: ["runFrom"], words: "Run from the chosen step on" },
    { ids: ["stop"], words: "Stop" },
  ] },
];

/** The keys of a row, each as its signs: [["⌘", "+"], ["⌘", "−"]]. */
export const signsOfRow = ({ ids = [], signs }: SheetRow, mac = isMac): string[][] => [
  ...ids.map((id) => signsOf(KEYS[id][0], mac)), ...(signs ? [signs.map((sign) => signsOf(sign, mac)[0])] : []),
];
