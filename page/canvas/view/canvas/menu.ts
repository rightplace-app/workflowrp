/** What the menus of the canvas offer: that of a step, of a way, and of the empty canvas. */
import type { ContextMenuItem } from "@rightplace/ui";
import { fieldsOf } from "../../model/fields.ts";
import { functionOf } from "../../model/sentence.ts";
import { findStep, lineAt } from "../../model/read.ts";
import type { Step } from "../../model/types.ts";
import type { WrapKind } from "../../model/edit.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { iconOf, NO_ICON } from "../Icon.tsx";
import { keysOf, shown } from "./keys.ts";
import type { CommandId } from "./keys.ts";

export interface MenuDesk {
  editor: CanvasEditor;
  run(command: CommandId): void;
  hold(id: string): void;
  /** Shows this line of the script. */
  onCode?(line: number): void;
}

const LINE: ContextMenuItem = { label: "", separator: true, onAction: () => undefined };

const item = (label: string, onAction: () => unknown, more: Partial<ContextMenuItem> & { icon?: never; picture?: string } = {}): ContextMenuItem => {
  const { picture, ...rest } = more;
  return { label, onAction: () => void onAction(), icon: picture ? iconOf(picture) : NO_ICON, ...rest };
};

const WRAPS: [WrapKind, string, string][] = [
  ["if", "If …", "GitBranch"], ["for", "For each …", "Repeat"], ["repeat", "Repeat …", "Repeat"], ["together", "At the same time", "Layers"], ["try", "Try, and if it fails", "Box"], ["group", "Group", "Box"],
];

const counted = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);

/** The menu of what is chosen. Everything in it works on all chosen steps, or it is not there. */
export function stepMenu({ editor, run, hold, onCode }: MenuDesk): ContextMenuItem[] {
  const { chosen, script, folds, part, unfinished } = editor.get();
  const [id] = chosen;
  if (id === undefined) return [];
  const isDraft = unfinished.some((one) => one.id === id);
  const step = chosen.length === 1 ? findStep(script, id) : null;
  const isPart = script.parts.some((one) => one.id === id);
  if (isPart || (chosen.length === 1 && !step && !isDraft)) {
    return [item("Add a step below", () => run("below"), { picture: "Plus", shortcut: keysOf("below") }), ...(isPart ? [] : [LINE, item("Delete", () => editor.remove(), { picture: "Trash2", shortcut: shown("Backspace"), danger: true })])];
  }
  const items: ContextMenuItem[] = [];
  // A piece of script that nobody understands has no values, only its text in the panel.
  if (chosen.length === 1 && step?.kind !== "code") items.push(item("Edit values", () => run("edit"), { picture: "Pencil", shortcut: keysOf("edit") }));
  if (step) items.push(item("Title and note", () => run("title"), { picture: "StickyNote", shortcut: keysOf("title") }));
  if (step) {
    const more = [...waysToAdd(step, editor), ...fieldsToAdd(step, editor)];
    if (step.ways.length > 0) {
      const isFolded = folds.has(id);
      items.push(item(isFolded ? "Open" : "Fold", () => (hold(id), isFolded ? editor.unfold(id) : editor.fold(id)), { picture: isFolded ? "ChevronRight" : "ChevronDown", shortcut: shown(isFolded ? "ArrowRight" : "ArrowLeft") }));
    }
    items.push(...more);
    const made = step.result?.name;
    // Every step that reads the name changes with it, so it says which name.
    if (made) items.push(item(`Rename ${made} …`, () => (editor.setPanel(true), editor.startTyping({ step: id, key: "result" }, "panel")), { picture: "Variable" }));
  }
  if (items.length > 0) items.push(LINE);
  items.push(item("Add a step above", () => run("above"), { picture: "Plus", shortcut: keysOf("above") }), item("Add a step below", () => run("below"), { picture: "Plus", shortcut: keysOf("below") }));
  if (!isDraft) {
    items.push(item("Put into", () => undefined, { picture: "Box", children: WRAPS.map(([kind, label, picture]) => item(label, () => editor.wrap(kind), { picture })) }));
    const own = step?.kind === "call" ? functionOf(script, step.name) : null;
    if (own && own.id !== part) items.push(item(`Open ${own.name}`, () => editor.openPart(own.id), { picture: "SquareFunction", shortcut: keysOf("open") }));
    if (step && step.ways.length > 0) items.push(item("Take the steps out", () => (hold(id), editor.unwrap(id)), { picture: "PackageOpen" }));
  }
  items.push(
    LINE,
    item("Copy", () => editor.copy(), { picture: "Copy", shortcut: shown("mod+KeyC") }), item("Cut", () => editor.cut(), { shortcut: shown("mod+KeyX") }),
    item("Paste below", () => editor.paste(), { shortcut: shown("mod+KeyV") }), item("Paste above", () => run("pasteAbove"), { shortcut: keysOf("pasteAbove") }),
    item("Duplicate", () => editor.duplicate(), { shortcut: shown("alt+shift+ArrowDown") }),
    LINE,
    item("Move up", () => editor.nudge(-1), { shortcut: shown("alt+ArrowUp") }), item("Move down", () => editor.nudge(1), { shortcut: shown("alt+ArrowDown") }),
    LINE,
    ...(step && onCode ? [item("Show its code", () => onCode(lineAt(script, step.text.from)), { picture: "Code" }), LINE] : []),
    item(chosen.length > 1 ? `Delete ${counted(chosen.length)}` : "Delete", () => editor.remove(), { picture: "Trash2", shortcut: shown("Backspace"), danger: true }),
  );
  return items;
}

/** A condition is written in the panel first: without one there is no way yet. */
export function addWayTo(editor: CanvasEditor, id: string, kind: "elseif" | "else" | "lane" | "catch"): void {
  if (kind === "elseif") editor.setPanel(true);
  editor.addWay(id, kind);
}

/** What a step can have and hardly ever needs. The panel shows it once it is asked for. */
function fieldsToAdd(step: Step, editor: CanvasEditor): ContextMenuItem[] {
  const rare = fieldsOf(step, editor.ctx()).filter((field) => field.rare && field.text === "");
  return rare.map(({ key, label }) => item(`Add “${label}”`, () => (editor.setPanel(true), editor.startTyping({ step: step.id, key }, "panel")), { picture: "Plus" }));
}

/** What a block can still get: an "if" as many conditions as one wants, but one "Otherwise" only. */
function waysToAdd(step: Step, editor: CanvasEditor): ContextMenuItem[] {
  const has = (kind: string) => step.ways.some((way) => way.kind === kind);
  const add = (label: string, kind: "elseif" | "else" | "lane" | "catch") => item(label, () => addWayTo(editor, step.id, kind), { picture: "Plus" });
  if (step.kind === "if") return [add("Add “Otherwise if”", "elseif"), ...(has("else") ? [] : [add("Add “Otherwise”", "else")])];
  if (step.kind === "together") return [add("Add a lane", "lane")];
  return has("try") && !has("catch") ? [add("Add “If it fails”", "catch")] : [];
}

/** The menu of one way of a block. */
export function wayMenu({ editor, hold }: MenuDesk, wayId: string, stepId: string): ContextMenuItem[] {
  const step = findStep(editor.get().script, stepId);
  const at = step?.ways.findIndex((way) => way.id === wayId) ?? -1;
  if (!step || at < 0) return [];
  const { list, kind } = step.ways[at];
  const isFolded = editor.get().folds.has(wayId);
  // "Otherwise" stays the last one, and "Then" of a plain "If" has nothing to change places with.
  const canMove = (to: number) => step.ways[to] !== undefined && (kind === "lane" || Boolean(step.ways[at].cond && step.ways[to].cond));
  const canGo = kind === "then" ? Boolean(step.ways[at + 1]?.cond) : kind !== "body" && kind !== "try";
  return [
    item(isFolded ? "Open this way" : "Fold this way", () => (hold(wayId), isFolded ? editor.unfold(wayId) : editor.fold(wayId)), { picture: isFolded ? "ChevronRight" : "ChevronDown" }),
    item("Add a step here", () => (editor.unfold(wayId), editor.openAdd({ list: list.id, at: list.items.length })), { picture: "Plus" }),
    item("Paste here", () => editor.paste({ list: list.id, at: list.items.length })),
    ...(canMove(at - 1) || canMove(at + 1) ? [LINE] : []),
    ...(canMove(at - 1) ? [item("Move to the left", () => editor.moveWay(stepId, at, at - 1))] : []),
    ...(canMove(at + 1) ? [item("Move to the right", () => editor.moveWay(stepId, at, at + 1))] : []),
    ...(canGo ? [LINE, item("Delete this way and its steps", () => editor.removeWay(stepId, at), { picture: "Trash2", danger: true })] : []),
  ];
}

/** The menu of the empty canvas. */
export function canvasMenu({ editor, run }: MenuDesk): ContextMenuItem[] {
  const { undo, redo } = editor.get();
  return [
    item("Add a step at the end", () => (editor.choose(null), run("below")), { picture: "Plus" }),
    item("Paste at the end", () => (editor.choose(null), editor.paste())),
    item("Choose all steps", () => editor.chooseAll(), { shortcut: shown("mod+KeyA") }),
    LINE,
    item("Fold all blocks", () => editor.foldAll(true), { picture: "ChevronRight" }), item("Open all blocks", () => editor.foldAll(false), { picture: "ChevronDown" }),
    LINE,
    item("See all of it", () => run("fit"), { picture: "Maximize", shortcut: keysOf("fit") }), item("100%", () => run("full"), { shortcut: keysOf("full") }),
    LINE,
    item(undo ? `Undo: ${undo}` : "Undo", () => editor.undo(), { picture: "Undo2", shortcut: keysOf("undo"), disabled: undo === null }),
    item(redo ? `Redo: ${redo}` : "Redo", () => editor.redo(), { shortcut: keysOf("redo"), disabled: redo === null }),
  ];
}
