/**
 * The commands of "Everything by name". Most of them are those of the menus, so whatever a menu can do has
 * its name here, too, with the same words, picture and key. The others belong to the whole editor.
 */
import { Code, House, Keyboard, ListTree, PanelRight, Play, Redo2, ScrollText, Search, Square, SquareFunction, Undo2, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { numbersOf } from "../model/names.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { countChosen } from "../state/places.ts";
import type { EditorState } from "../state/types.ts";
import { keysOf } from "./canvas/keys.ts";
import { canvasMenu, stepMenu } from "./canvas/menu.ts";
import type { MenuDesk, MenuItem } from "./canvas/menu.ts";
import { lockOf } from "./Problem.tsx";

export interface Command {
  words: string;
  /** Other words it is found by. */
  more?: string;
  /** What it is done to: "step 13". */
  about?: string;
  /** What is lost with it: a menu says it below the row, too. */
  why?: string;
  icon?: LucideIcon;
  keys?: string;
  on(): void;
}

export interface CommandDesk {
  /** What the menus of the canvas work with, or in the code, where there is no canvas, those of the panel. */
  menu: MenuDesk;
  isCanvas: boolean;
  isCode: boolean;
  /** Left out where nothing can run. */
  run?: { isGoing: boolean; start(): void; stop(): void; show(): void };
  onCode(): void;
  onFind(): void;
  onKeys(): void;
  onPanel(): void;
  isPanel: boolean;
}

/** "step 13", "3 steps", or nothing when nothing is chosen that has a number. */
export function chosenWords({ chosen, script }: Pick<EditorState, "chosen" | "script">): string {
  if (chosen.length > 1) return `${countChosen(script, chosen)} steps`;
  const number = numbersOf(script).get(chosen[0] ?? "");
  return number === undefined ? "" : `step ${number}`;
}

/** New steps have a group of their own, what is dimmed can not be done now, and for looking there is a command of the whole editor. */
const isNoCommand = ({ separator, disabled, isHeading, label, shortcut }: MenuItem): boolean =>
  separator === true || disabled === true || isHeading === true || label.startsWith("Add a step") || shortcut === keysOf("find");

const fromMenu = (items: readonly MenuItem[], about?: string): Command[] => items.flatMap((item) => {
  if (isNoCommand(item)) return [];
  if (item.children) return fromMenu(item.children, about).map((one) => ({ ...one, words: `${item.label.replace(/ …$/, "")}: ${one.words}` }));
  return [{ words: item.label, icon: item.icon, ...(item.shortcut ? { keys: item.shortcut } : {}), ...(about ? { about } : {}), ...(item.why ? { why: item.why } : {}), on: item.onAction }];
});

/** Those one can always need come first; those of the chosen step are only shown when their name is typed. */
export function commandsOf(editor: CanvasEditor, desk: CommandDesk): { always: Command[]; chosen: Command[] } {
  const state = editor.get();
  const isLocked = lockOf(state.script) !== undefined;
  const { run } = desk;
  const all = isLocked ? [] : fromMenu(canvasMenu(desk.menu));
  const named = (start: string) => all.filter(({ words }) => words.startsWith(start));
  const [undo, redo] = [named("Undo"), named("Redo")];
  // Without a canvas there is nothing to look at from nearer or farther.
  const rest = all.filter((one) => !undo.includes(one) && !redo.includes(one) && (desk.isCanvas || (one.keys !== keysOf("fit") && one.keys !== keysOf("full"))));
  const isFold = ({ words }: Command) => words === "Fold all blocks" || words === "Open all blocks";
  const always: Command[] = [
    { words: "Keys", more: "shortcuts help keyboard ?", icon: Keyboard, keys: keysOf("keys"), on: desk.onKeys },
    ...rest.filter(isFold),
    ...undo.map((one) => ({ ...one, icon: Undo2 })),
    ...redo.map((one) => ({ ...one, icon: Redo2 })),
    ...(run ? [
      run.isGoing ? { words: "Stop", more: "run end cancel", icon: Square, keys: keysOf("stop"), on: run.stop } : { words: "Run", more: "start play test", icon: Play, keys: keysOf("run"), on: run.start },
      { words: "Show the last run", more: "log result", icon: ScrollText, on: run.show },
    ] : []),
    { words: "Find a step, a value, a name", more: "search", icon: Search, keys: keysOf("find"), on: desk.onFind },
    { words: desk.isCode ? "Hide the code" : "Show the code", more: "script", icon: Code, keys: keysOf("code"), on: desk.onCode },
    ...rest.filter((one) => !isFold(one)),
    { words: state.list ? "Close the step list" : "Open the step list", icon: ListTree, on: () => editor.setList(!state.list) },
    { words: desk.isPanel ? "Close the panel" : "Open the panel", icon: PanelRight, on: desk.onPanel },
    ...state.script.parts.filter(({ id }) => id !== state.part).map(({ id, name, kind }): Command => ({
      words: `Open ${kind === "main" ? "the workflow itself" : kind === "on" ? `on ${name}` : name}`, more: kind === "main" ? "main" : kind === "on" ? "event" : "function",
      icon: kind === "main" ? House : kind === "on" ? Zap : SquareFunction, on: () => void editor.openPart(id),
    })),
  ];
  return { always, chosen: isLocked ? [] : fromMenu(stepMenu(desk.menu), chosenWords(state)) };
}
