/** What the menus of the canvas offer: that of the chosen steps, of a way, of a name, and of the empty canvas. */
import type { ContextMenuItem } from "@rightplace/ui";
import { CopyContextIcon } from "../../../lib/CopyContextIcon.js";
import { uses } from "../../model/edit.ts";
import { fieldsOf, resultField } from "../../model/fields.ts";
import { makersOf, numbersOf, usersOf } from "../../model/names.ts";
import { isOff } from "../../model/off.ts";
import { RUN_FROM } from "../../../lib/run/words.ts";
import { countSteps, findStep, isAsks, lineAt } from "../../model/read.ts";
import { functionOf } from "../../model/sentence.ts";
import type { Step } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { markedIn } from "../../state/outside.ts";
import { countChosen } from "../../state/places.ts";
import { whyApart } from "../../state/statement.ts";
import type { PutKind } from "../../state/statement.ts";
import type { ValueAt } from "../../state/types.ts";
import { iconOf, NO_ICON } from "../Icon.tsx";
import { goToPart, makerOf, nameOfStep } from "../trail.ts";
import { keysOf } from "./keys.ts";
import type { CommandId } from "./keys.ts";
import { isMadeAt } from "./marks.ts";
import { pointedNames } from "./pointed.ts";
import { waysToKeep } from "./take-out.ts";
import type { WayToKeep } from "./take-out.ts";

export interface MenuDesk {
  editor: CanvasEditor;
  run(command: CommandId): void;
  hold(id: string): void;
  /** Shows this line of the script. */
  onCode?(line: number): void;
  /** Marks the steps with this name and goes to them in the step list, as its key does. */
  onUses?(name: string): void;
  /** Goes to the field in which one looks for a step. */
  onFind?(): void;
  /** Opens "All steps". What is added there comes to the end of the part. */
  onAll?(): void;
  /** Hands these steps to an agent, or without any the whole workflow. */
  onCopyContext?(steps: readonly string[] | null): void;
  /** Runs the workflow from this step on, with what the last run had come to before it. */
  runFrom?: RunFrom;
}
export interface RunFrom {
  /** Why it can not be done now; "" when it can. */
  why(): string;
  go(id: string): void;
}

/** What the menus offer besides the canvas. */
export type Offers = Pick<MenuDesk, "onUses" | "onFind" | "onAll" | "onCopyContext" | "runFrom">;

export interface MenuItem extends ContextMenuItem {
  /** Why it can not be done now. It stands below the words, which are dimmed. */
  why?: string;
  /** Words above the others that nobody can press. */
  isHeading?: true;
  children?: MenuItem[];
}

const LINE: MenuItem = { label: "", separator: true, onAction: () => undefined };

const item = (label: string, onAction: () => unknown, more: Partial<MenuItem> & { icon?: never; picture?: string } = {}): MenuItem => {
  const { picture, ...rest } = more;
  return { label, onAction: () => void onAction(), icon: picture === "Context" ? CopyContextIcon : picture ? iconOf(picture) : NO_ICON, ...rest };
};

const heading = (label: string): MenuItem => ({ label, isHeading: true, disabled: true, onAction: () => undefined });

const PUTS: [PutKind, string, string][] = [
  ["if", "If …", "GitBranch"], ["for", "For each …", "Repeat"], ["repeat", "Repeat …", "Repeat"], ["together", "At the same time", "Layers"], ["try", "Try, and if it fails", "Box"], ["group", "Do group", "Box"], ["def", "A new function", "SquareFunction"],
];

const counted = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);
const stepsIn = (step: Step): number => step.ways.reduce((count, way) => count + countSteps(way.list), 0);

/** What the chosen steps can be put into. When they do not stand together, all of it is dimmed and it says why. */
export function putMenu({ editor }: Pick<MenuDesk, "editor">): MenuItem[] {
  const { chosen, script } = editor.get();
  const why = whyApart(script, chosen);
  const items = PUTS.map(([kind, label, picture]) => item(label, () => editor.wrap(kind), { picture, ...(kind === "group" ? { shortcut: keysOf("group") } : {}), ...(why ? { disabled: true } : {}) }));
  return why ? [heading(why), ...items] : items;
}

/** A step that is turned off does nothing, so no run comes to it. */
export const canBeginWith = (step: Step): boolean => step.kind !== "code" && !isOff(step);

/** The menu of what is chosen. Everything in it works on all chosen steps, or it is not there. */
export function stepMenu(desk: MenuDesk): MenuItem[] {
  const { editor, run, hold, onCode, onCopyContext, runFrom } = desk;
  const { chosen, script, folds, part, unfinished } = editor.get();
  const [id] = chosen;
  if (id === undefined) return [];
  const isDraft = unfinished.some((one) => one.id === id);
  const step = chosen.length === 1 ? findStep(script, id) : null;
  const isPart = script.parts.some((one) => one.id === id);
  if (isPart || (chosen.length === 1 && !step && !isDraft)) {
    return [item("Add a step below", () => run("below"), { picture: "Plus", shortcut: keysOf("below") }), ...(isPart ? [] : [LINE, item("Delete", () => editor.remove(), { picture: "Trash2", shortcut: keysOf("remove"), danger: true })])];
  }
  /** What is not finished stands in no script yet: it can not be copied, nor put into something. */
  const isWritten = chosen.some((one) => findStep(script, one) !== null);
  const isBlock = (step?.ways.length ?? 0) > 0;
  const groups: MenuItem[][] = [];

  if (step && runFrom && canBeginWith(step)) {
    const why = runFrom.why();
    groups.push([item(RUN_FROM, () => runFrom.go(id), { picture: "Play", shortcut: keysOf("runFrom"), ...(why ? { disabled: true, why } : {}) })]);
  }
  const own: MenuItem[] = [];
  // A piece of script that nobody understands has no values, only its text in the panel.
  if (chosen.length === 1 && step?.kind !== "code") own.push(item(step && (step.kind === "if" || step.kind === "while") ? "Edit the condition" : "Edit values", () => run("edit"), { picture: "Pencil", shortcut: keysOf("edit") }));
  if (step) {
    if (!isAsks(step)) own.push(item("Title and note", () => run("title"), { picture: "StickyNote", shortcut: keysOf("title") }));
    own.push(...waysToAdd(step, editor), ...fieldsToAdd(step, editor));
    const made = step.result?.name;
    const place = made ? placeOfName(editor, id, made) : null;
    // Every step that reads the name changes with it, so it says which name.
    if (place) own.push(item(`Rename ${made} …`, () => (editor.setPanel(true), editor.startTyping(place, "panel")), { picture: "Variable" }));
  }
  groups.push(own);

  if (isBlock) {
    const isFolded = folds.has(id);
    groups.push([
      isFolded ? item("Open", () => (hold(id), editor.unfold(id)), { picture: "ChevronsUpDown", shortcut: keysOf("into") }) : item("Fold", () => (hold(id), editor.fold(id)), { picture: "ChevronsDownUp", shortcut: keysOf("back") }),
      ...(isFolded ? [item("Open all inside", () => run("openIn"), { shortcut: keysOf("openIn") })] : [item("Fold all inside", () => run("foldIn"), { shortcut: keysOf("foldIn") })]),
    ]);
  }

  const around = [
    item("Add a step above", () => run("above"), { picture: "Plus", shortcut: keysOf("above") }), item("Add a step below", () => run("below"), { picture: "Plus", shortcut: keysOf("below") }),
  ];
  if (isWritten) {
    const why = whyApart(script, chosen);
    around.push(item("Put into …", () => undefined, { picture: "Box", shortcut: keysOf("putInto"), ...(why ? { disabled: true, why } : { children: putMenu(desk) }) }));
  }
  const called = step?.kind === "call" ? functionOf(script, step.name) : null;
  if (called && called.id !== part) around.push(item(`Open ${called.name}`, () => goToPart(editor, called.id), { picture: "SquareFunction", shortcut: keysOf("open") }));
  if (step && isBlock) around.push(takeOut(desk, step));
  groups.push(around);

  groups.push([
    ...(isWritten ? [item("Copy", () => editor.copy(), { picture: "Copy", shortcut: keysOf("copy") }), item("Cut", () => editor.cut(), { shortcut: keysOf("cut") })] : []),
    item("Paste below", () => editor.paste(), { shortcut: keysOf("paste") }), item("Paste above", () => run("pasteAbove"), { shortcut: keysOf("pasteAbove") }),
    item("Paste in its place", () => editor.pasteOver(), { shortcut: keysOf("pasteOver") }),
    item("Duplicate", () => editor.duplicate(), { shortcut: keysOf("duplicate") }),
  ]);
  groups.push([item("Move up", () => editor.nudge(-1), { shortcut: keysOf("up") }), item("Move down", () => editor.nudge(1), { shortcut: keysOf("down") })]);
  groups.push([
    ...(step && onCode ? [item("Show its code", () => onCode(lineAt(script, step.text.from)), { picture: "Code", shortcut: keysOf("code") })] : []),
    ...(isWritten && onCopyContext ? [item("Copy context", () => onCopyContext(chosen), { picture: "Context" })] : []),
  ]);
  const inside = step && isBlock ? stepsIn(step) : 0;
  groups.push([item(chosen.length > 1 ? `Delete ${counted(countChosen(script, chosen))}` : inside > 0 ? `Delete with its ${counted(inside)}` : "Delete", () => editor.remove(), { picture: "Trash2", shortcut: keysOf("remove"), danger: true })]);
  return withLines(groups);
}

/** Only one way can stay, and some blocks have more to lose than the block. So the menu asks, where the edit could only refuse. */
function takeOut({ editor, hold }: Pick<MenuDesk, "editor" | "hold">, step: Step): MenuItem {
  const [label, picture] = ["Take the steps out", "PackageOpen"];
  const ways = waysToKeep(editor.ctx(), step);
  if (ways.length === 0 || (ways.length === 1 && ways[0].lost === null)) return item(label, () => (hold(step.id), editor.unwrap(step.id)), { picture });
  const row = ({ way, name, lost }: WayToKeep) =>
    item(ways.length > 1 ? `Keep those of “${name}”` : "Take them out all the same", () => (hold(step.id), editor.unwrap(step.id, { way, lose: true })), lost ? { why: lost } : {});
  return item(label, () => undefined, { picture, children: ways.map(row) });
}

/** A line between the groups, and none where there is nothing. */
const withLines = (groups: readonly MenuItem[][]): MenuItem[] => groups.filter((group) => group.length > 0).flatMap((group, index) => (index === 0 ? group : [LINE, ...group]));

/** A condition is written in the panel first: without one there is no way yet. */
export function addWayTo(editor: CanvasEditor, id: string, kind: "elseif" | "else" | "lane" | "catch"): void {
  if (kind === "elseif") editor.setPanel(true);
  editor.addWay(id, kind);
}

/** What a step can have and hardly ever needs. The panel shows it once it is asked for. */
function fieldsToAdd(step: Step, editor: CanvasEditor): MenuItem[] {
  const rare = fieldsOf(step, editor.ctx()).filter((field) => field.rare && field.text === "");
  return rare.map(({ key, label }) => item(`Add “${label}”`, () => (editor.setPanel(true), editor.startTyping({ step: step.id, key }, "panel")), { picture: "Plus" }));
}

/** What a block can still get: an "if" as many conditions as one wants, but one "Otherwise" only. */
function waysToAdd(step: Step, editor: CanvasEditor): MenuItem[] {
  const has = (kind: string) => step.ways.some((way) => way.kind === kind);
  const add = (label: string, kind: "elseif" | "else" | "lane" | "catch") => item(label, () => addWayTo(editor, step.id, kind), { picture: "Plus" });
  if (step.kind === "if") return [add("Add “Otherwise if”", "elseif"), ...(has("else") ? [] : [add("Add “Otherwise”", "else")])];
  if (step.kind === "together") return [add("Add a lane", "lane")];
  return has("try") && !has("catch") ? [add("Add “If it fails”", "catch")] : [];
}

/** The menu of one way of a block. The keys for pasting and deleting belong to the chosen step, so none of them stands here. */
export function wayMenu({ editor, hold }: MenuDesk, wayId: string, stepId: string): MenuItem[] {
  const step = findStep(editor.get().script, stepId);
  const at = step?.ways.findIndex((way) => way.id === wayId) ?? -1;
  if (!step || at < 0) return [];
  const { list, kind } = step.ways[at];
  const isFolded = editor.get().folds.has(wayId);
  // "Otherwise" stays the last one, and "Then" of a plain "If" has nothing to change places with.
  const canMove = (to: number) => step.ways[to] !== undefined && (kind === "lane" || Boolean(step.ways[at].cond && step.ways[to].cond));
  const canGo = kind === "then" ? Boolean(step.ways[at + 1]?.cond) : kind !== "body" && kind !== "try";
  const inside = countSteps(list);
  return withLines([
    [
      item(isFolded ? "Open this way" : "Fold this way", () => (hold(wayId), isFolded ? editor.unfold(wayId) : editor.fold(wayId)), { picture: isFolded ? "ChevronsUpDown" : "ChevronsDownUp" }),
      item("Add a step here", () => (editor.unfold(wayId), editor.openAdd({ list: list.id, at: list.items.length })), { picture: "Plus" }),
      item("Paste here", () => editor.paste({ list: list.id, at: list.items.length })),
    ],
    [
      ...(canMove(at - 1) ? [item("Move to the left", () => editor.moveWay(stepId, at, at - 1))] : []),
      ...(canMove(at + 1) ? [item("Move to the right", () => editor.moveWay(stepId, at, at + 1))] : []),
    ],
    canGo ? [item(inside === 0 ? "Delete this way" : inside === 1 ? "Delete with its step" : `Delete with its ${counted(inside)}`, () => editor.removeWay(stepId, at), { picture: "Trash2", danger: true })] : [],
  ]);
}

/** Where this step, or the first card of a function, gives something the name: the place at which another one can be typed. */
function placeOfName(editor: CanvasEditor, id: string, name: string): ValueAt | null {
  const { script } = editor.get();
  const input = script.parts.find((one) => one.id === id && one.kind === "def")?.params.findIndex((one) => one.name === name) ?? -1;
  if (input >= 0) return { step: id, key: `param:${input}` };
  const step = findStep(script, id);
  const field = step && [...fieldsOf(step, editor.ctx()), resultField(step, editor.ctx())].find((one) => one && isMadeAt(one.key) && one.text === name);
  return field ? { step: id, key: field.key } : null;
}

/** The menu of a name on a card; empty when no name stands at this place. */
export function nameMenu({ editor, onUses }: Pick<MenuDesk, "editor" | "onUses">, at: ValueAt): MenuItem[] {
  const ctx = editor.ctx();
  const { script } = ctx;
  const { names: [name], isMade } = pointedNames(ctx, { id: at.step, word: at });
  if (name === undefined) return [];
  const isPart = (id: string) => script.parts.some((one) => one.id === id);
  const makers = isMade ? [at.step] : (makersOf(script, at.step).find((one) => one.name === name)?.by ?? []).map((one) => one.id);
  const readers = new Set(makers.flatMap((id) => usersOf(script, id).filter((user) => user.name === name && user.id !== id).map((user) => user.id)));
  const numbers = [...new Set(makers.flatMap((id) => numbersOf(script).get(id) ?? []))].sort((a, b) => a - b);
  const given = makers.find(isPart);
  const made = numbers.length > 0 ? `Made by ${numbers.length === 1 ? `step ${numbers[0]}` : `steps ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`}` : given ? `Given to this ${script.parts.find((one) => one.id === given)?.kind === "on" ? "event" : "function"}` : "No step makes it";
  const maker = makers.find((id) => id !== at.step);
  const { part } = editor.get();
  const place = makers.map((id) => placeOfName(editor, id, name)).find((one) => one !== null);
  const steps = uses(script, part, name).filter((one) => one.type === "step").length;
  // The keys ask the chosen step for its name. When that is another one they are not shown here.
  const byKey = makerOf(editor, null);
  return withLines([
    [
      heading(`${made}, used by ${readers.size === 0 ? "no step" : counted(readers.size)}`),
      ...(maker ? [item("Go to where it is made", () => editor.choose(maker), { picture: "ArrowRight", ...("id" in byKey && byKey.id === maker ? { shortcut: keysOf("made") } : {}) })] : []),
      item("Show everywhere it is used", () => (onUses ? onUses(name) : editor.find(name)), { picture: "Search", ...(nameOfStep(editor.get()) === name ? { shortcut: keysOf("used") } : {}) }),
      ...(place ? [item(`Rename${steps > 1 ? ` in ${counted(steps)}` : ""} …`, () => (editor.setPanel(true), editor.startTyping(place, "panel")), { picture: "Pencil" })] : []),
    ],
    [item("Copy the name", () => editor.copyWords(name), { picture: "Copy" })],
  ]);
}

/** The menu of the empty canvas. */
export function canvasMenu({ editor, run, onFind, onAll, onCopyContext }: MenuDesk): MenuItem[] {
  const { undo, redo, chosen, elsewhere, script } = editor.get();
  const marked = markedIn(elsewhere, script).length;
  return withLines([
    marked === 0 ? [] : [
      item(marked === 1 ? "Go to the changed step" : "Go to the next changed step", () => void editor.chooseChanged(), { picture: "Bot" }),
      item(marked === 1 ? "Take its mark away" : `Take all ${marked} marks away`, () => editor.lookedAtAll()),
    ],
    [
      item("Add a step at the end", () => (editor.choose(null), run("below")), { picture: "Plus" }),
      ...(onAll ? [item("All steps …", onAll, { picture: "ListTree" })] : []),
      // With a chosen step the key pastes below that one.
      item("Paste at the end", () => (editor.choose(null), editor.paste()), chosen.length === 0 ? { shortcut: keysOf("paste") } : {}),
      item("Choose all steps", () => editor.chooseAll(), { shortcut: keysOf("all") }),
    ],
    [item("Fold all blocks", () => editor.foldAll(true), { picture: "ChevronsDownUp" }), item("Open all blocks", () => editor.foldAll(false), { picture: "ChevronsUpDown" })],
    [
      item("See all of it", () => run("fit"), { picture: "Maximize", shortcut: keysOf("fit") }), item("100%", () => run("full"), { shortcut: keysOf("full") }),
      ...(onFind ? [item("Find a step", onFind, { picture: "Search", shortcut: keysOf("find") })] : []),
    ],
    [
      item(undo ? `Undo: ${undo}` : "Undo", () => editor.undo(), { picture: "Undo2", shortcut: keysOf("undo"), disabled: undo === null }),
      item(redo ? `Redo: ${redo}` : "Redo", () => editor.redo(), { shortcut: keysOf("redo"), disabled: redo === null }),
    ],
    onCopyContext ? [item("Copy context", () => onCopyContext(null), { picture: "Context" })] : [],
  ]);
}
