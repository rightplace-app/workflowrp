/**
 * The keys that count in the whole editor and not only on the canvas, except Run and Stop: from the canvas
 * to the panel and the step list, to where a name is made and used, back to where one was, and the two
 * windows: everything by name, and all keys. Which key is which, `canvas/keys.ts` says.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import type { RunDesk } from "../../lib/run/desk.ts";
import { numbersOf } from "../model/names.ts";
import type { Ctx } from "../model/sentence.ts";
import type { CanvasEditor } from "../state/editor.ts";
import type { EditorState } from "../state/types.ts";
import { useEditor } from "../state/use-editor.ts";
import { editorKeyOf } from "./canvas/keys.ts";
import type { EditorKeyId } from "./canvas/keys.ts";
import type { MenuDesk } from "./canvas/menu.ts";
import { Command } from "./Command.tsx";
import { commandsOf } from "./command-list.ts";
import type { Mode } from "./Header.tsx";
import { Keys } from "./Keys.tsx";
import { runHere } from "./panel/commands.ts";
import { lockOf } from "./Problem.tsx";
import { isGoing } from "./run-press.ts";
import { followTrail, makerOf, nameAt, nameOfStep } from "./trail.ts";
import type { Left, Trail } from "./trail.ts";

/** What the canvas does for somebody who is not on it. */
export interface CanvasControls {
  desk(): MenuDesk;
  /** From the picture of the whole part back to where one was. False when one does not see it. */
  back(): boolean;
  /** Out of that picture, to this step. */
  show(id: string): void;
}

export interface GoAboutDesk {
  editor: CanvasEditor;
  root: RefObject<HTMLElement | null>;
  canvas: RefObject<CanvasControls | null>;
  mode: Mode;
  onMode(mode: Mode): void;
  run?: RunDesk;
  onRun(): void;
  onShowRun(): void;
  isPanel: boolean;
  onPanel(): void;
  onStep(id: string): void;
  onLine(line: number): void;
  /** Shows the step list, and makes room for it. */
  onList(): void;
  /** Puts the cursor into its search field. */
  onSeek(): void;
  /** Says it to those who do not see it. */
  onTold(text: string): void;
}

export type Opened = "command" | "keys";

const CANVAS = ".wf-canvas__view";
const ROWS = ".wf-list__rows";
/** In the order of F6. What the code editor types into has another name in each of its versions. */
const AREAS = [
  { area: ".wf-work__canvas", focus: CANVAS }, { area: ".wf-panel", focus: ".wf-panel" }, { area: ".wf-list", focus: ROWS },
  { area: ".wf-code", focus: ".wf-code :is(textarea, [contenteditable=true], .native-edit-context)" },
];

const isShown = (element: HTMLElement | null | undefined): element is HTMLElement => element !== null && element !== undefined && element.getClientRects().length > 0;

/** In a field these keys go through its text, or are letters of it. */
const isField = (target: Element): boolean => target.closest("input, textarea, [contenteditable=true], .wf-code") !== null;

/** The name one is writing or standing on, if it is one. */
function nameUnder(target: Element): string | null {
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return nameAt(target.value, target.selectionStart ?? 0);
  return nameAt(target.closest("[data-wf-spot]")?.textContent ?? "", 0);
}

export function useGoAbout(desk: GoAboutDesk) {
  const { editor, root, mode, onMode, onStep, onList, onSeek } = desk;
  const [opened, setOpened] = useState<Opened | null>(null);
  /** Where the keys were when a window was opened. */
  const home = useRef<Element | null>(null);
  /** Where they were last in the work itself: a window opened from the header leads back there, too. */
  const atWork = useRef<HTMLElement | null>(null);
  const trail = useRef<Trail | null>(null);
  /** The part one came from. */
  const [from, setFrom] = useState<Left | null>(null);
  useEffect(() => {
    const way = (trail.current = followTrail(editor, setFrom));
    return way.stop;
  }, [editor]);

  useEffect(() => {
    const element = root.current;
    const hear = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && target.closest(".wf-work")) atWork.current = target;
    };
    element?.addEventListener("focusin", hear);
    return () => element?.removeEventListener("focusin", hear);
  }, [root]);

  const find = (selector: string): HTMLElement | null => root.current?.querySelector<HTMLElement>(selector) ?? null;
  const focus = (selector: string): boolean => {
    const element = find(selector);
    if (!isShown(element)) return false;
    element.focus({ preventScroll: true });
    return true;
  };

  const open = useCallback((which: Opened) => {
    // From one window to the other: the way back is still the first one.
    home.current ??= document.activeElement;
    setOpened(which);
  }, []);
  const close = useCallback(() => setOpened(null), []);
  // A press beside the window closes it. Then the keys go back to where they were, and not to where was pressed.
  useEffect(() => {
    if (opened === null) return;
    const hold = (event: globalThis.MouseEvent) => {
      if (event.target instanceof Element && event.target.querySelector(":scope > :is(.wf-command, .wf-keys)")) event.preventDefault();
    };
    document.addEventListener("mousedown", hold, true);
    return () => document.removeEventListener("mousedown", hold, true);
  }, [opened]);
  // The window took the keys with it. What was done in it may have given them to something else already.
  useLayoutEffect(() => {
    const to = home.current;
    if (opened !== null || to === null) return;
    home.current = null;
    const isFree = () => document.activeElement === null || document.activeElement === document.body;
    if (!isFree()) return;
    for (const back of [to, atWork.current]) if (isFree() && back instanceof HTMLElement && root.current?.contains(back) && isShown(back)) back.focus({ preventScroll: true });
    if (isFree()) AREAS.some((area) => focus(area.focus));
  });

  // With the code goes the cursor in it. Without a place for the focus the next key would not be heard.
  const shown = useRef(mode);
  useEffect(() => {
    if (shown.current === mode) return;
    shown.current = mode;
    if (document.activeElement === null || document.activeElement === document.body) focus(CANVAS);
  }, [mode]);
  const showCode = () => {
    onMode(mode === "edit" ? "both" : "edit");
    desk.onTold(mode === "edit" ? "Code shown" : "Code hidden");
  };

  /** The rows of the step list get the keys as soon as they are there. */
  const wantsRows = useRef(false);
  useEffect(() => {
    if (wantsRows.current) wantsRows.current = !focus(ROWS);
  });

  const goArea = (by: 1 | -1) => {
    const areas = AREAS.filter((one) => isShown(find(one.focus)));
    const at = areas.findIndex(({ area }) => find(area)?.contains(document.activeElement));
    const to = areas[at < 0 ? 0 : (at + by + areas.length) % areas.length];
    if (to) focus(to.focus);
  };
  const goToMaker = (target: Element) => {
    const found = makerOf(editor, nameUnder(target));
    if ("why" in found) return editor.say(found.why);
    // A field closes first, and what stands in it is taken.
    if (!target.closest(".wf-list")) focus(CANVAS);
    onStep(found.id);
  };
  const showUses = (target: Element) => {
    const name = nameUnder(target) ?? nameOfStep(editor.get());
    if (name === null) return editor.say(editor.get().cursor === null ? "Choose a step first." : "This step makes no name and uses none.");
    listUses(name);
  };
  const listUses = (name: string) => {
    onList();
    editor.find(name);
    wantsRows.current = true;
  };

  /** The step one comes back to is on the canvas. Keys that stayed in the panel would not lead on from it. */
  const goBack = (): boolean => {
    if (!trail.current?.back()) return false;
    if (document.activeElement?.closest(".wf-panel")) focus(CANVAS);
    return true;
  };

  const act = (key: Exclude<EditorKeyId, "run" | "stop">, target: Element): void => {
    switch (key) {
      case "find": return onList(), onSeek();
      case "code": return showCode();
      case "everything": return open("command");
      case "keys": return open("keys");
      case "area": return goArea(1);
      case "areaBack": return goArea(-1);
      case "made": return goToMaker(target);
      case "used": return showUses(target);
      case "out": return void (goBack() || editor.say("There is no way back from here."));
    }
  };

  /** Taken before anything below hears of it: the code editor and the fields have keys of their own for some of these. True when it was one. */
  const onKey = (event: KeyboardEvent): boolean => {
    const key = editorKeyOf(event);
    const target = event.target as Element;
    if (key === null || key === "run" || key === "stop") return false;
    if ((key === "keys" || key === "out") && isField(target)) return false;
    // In the code these belong to the code: it finds, deletes a line and goes to a definition with them.
    if ((key === "find" || key === "everything" || key === "made" || key === "used") && target.closest(".wf-code")) return false;
    // A key that is held down asks once, except for going on.
    if (!event.repeat || key === "area" || key === "areaBack") act(key, target);
    return true;
  };

  useHostFind(root, () => act("find", document.body));

  /** One goes on working at the step, so the keys go there, too. In the step list they are there already. */
  const goTo = (id: string) => {
    if (!home.current?.closest(".wf-list")) home.current = find(CANVAS) ?? home.current;
    onStep(id);
  };
  const windows: ReactNode = opened === "command" ? <ByName desk={{ ...desk, onStep: goTo }} onOpen={open} onCode={showCode} onClose={close} />
    : opened === "keys" ? <Keys canRun={desk.run !== undefined} onClose={close} /> : null;
  const back = from && { ...from, go: () => void goBack() };
  return { open, onKey, listUses, windows, back };
}

/**
 * On a Mac ⌘F is the "Find" of RightPlace's own menu, and no page hears of the key. RightPlace tells the
 * page in front instead. In the code the code editor finds, and nothing is done here.
 */
function useHostFind(root: RefObject<HTMLElement | null>, onFind: () => void): void {
  const latest = useRef(onFind);
  latest.current = onFind;
  useEffect(() => {
    const hear = ({ source, data }: MessageEvent) => {
      if (source !== window.parent || data?.type !== "rp:command" || data.name !== "find") return;
      const { activeElement, body } = document;
      const isHere = activeElement === null || activeElement === body || root.current?.contains(activeElement);
      if (isHere && !activeElement?.closest(".wf-code")) latest.current();
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [root]);
}

/** Where a new step would go, in words. */
export function addsTo({ script, chosen, unfinished }: EditorState): string {
  const id = chosen.at(-1);
  if (id === undefined) return "Add at the end";
  const number = numbersOf(script).get(id);
  if (number !== undefined) return `Add below step ${number}`;
  if (script.parts.some((part) => part.id === id)) return "Add at the start";
  return unfinished.some((one) => one.id === id) ? "Add below the step that is not finished" : "Add below the heading";
}

function ByName({ desk, onOpen, onCode, onClose }: { desk: GoAboutDesk; onOpen(which: Opened): void; onCode(): void; onClose(): void }) {
  const { editor, canvas, mode, onMode, run, onRun, onShowRun, isPanel, onPanel, onStep, onLine, onList, onSeek } = desk;
  const state = useEditor(editor);
  const { script, part } = state;
  const controls = canvas.current;
  const menu: MenuDesk = controls?.desk() ?? { editor, run: (command) => runHere(editor, command), hold: () => undefined, onCode: onLine };
  const isRunning = run ? isGoing(run.get()) : false;
  const find = () => (onList(), onSeek());
  const commands = commandsOf(editor, {
    menu, isCanvas: controls !== null, isCode: mode !== "edit", isPanel, onPanel, onCode, onFind: find, onKeys: () => onOpen("keys"),
    ...(run ? { run: { isGoing: isRunning, start: onRun, stop: () => run.stop(), show: onShowRun } } : {}),
  });
  const add = (entry: string) => {
    if (controls) controls.desk().run("below");
    else {
      // The card for a new step stands on the canvas.
      const { list } = script.parts.find((one) => one.id === part)!;
      const last = state.chosen.at(-1);
      if (last === undefined) editor.openAdd({ list: list.id, at: list.items.length });
      else runHere(editor, "below");
      onMode("both");
    }
    if (editor.get().adding) editor.pick(entry);
  };
  return (
    <Command
      ctx={editor.ctx()} part={part} commands={commands} addsTo={addsTo(state)} isLocked={lockOf(script) !== undefined}
      onStep={onStep} onAdd={add} onClose={onClose}
      onKey={(key) => {
        if (key === "run" && run) onRun();
        else if (key === "stop" && run && isRunning) run.stop();
        else if (key === "find") find();
        else return false;
        return true;
      }}
    />
  );
}
