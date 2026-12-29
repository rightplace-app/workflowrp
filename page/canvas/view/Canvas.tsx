/**
 * The canvas: the steps of one part as cards on a line, blocks as frames around them.
 *
 * How it stays quick with thousands of steps:
 * - `layoutPart` says where everything stands without drawing anything. Only what is in sight, and some
 *   more above and below, is drawn (`bandOf`).
 * - Moving the canvas changes one style. React draws only when something new comes into sight.
 * - Every piece is drawn again only when what one sees of it has changed (`isSameItem`).
 * - What is typed is asked for by the card it is typed in, and by no other.
 */
import { flushSync } from "react-dom";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, ReactNode, Ref } from "react";
import type { CanvasView } from "../../lib/canvas-views.ts";
import type { RunMarks } from "../../lib/run/marks.ts";
import { boxesIn, fixesOf, layoutPart, measureInPage, watchFont } from "../layout/layout.ts";
import type { Box, Layout, Measure } from "../layout/types.ts";
import { functionOf } from "../model/sentence.ts";
import { blocksIn, findStep } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { CanvasEditor } from "../state/editor.ts";
import type { ValueAt } from "../state/types.ts";
import { useEditorValue } from "../state/use-editor.ts";
import { bandOf, bringIn, firstView, isSeen, keepNear, nextZoom, resized, wholeView, withoutHole, zoomAt } from "./canvas/camera.ts";
import type { Area, Camera, Size } from "./canvas/camera.ts";
import { heightOf } from "./canvas/AddList.tsx";
import { createCameraStore } from "./canvas/camera-store.ts";
import { Card } from "./canvas/Card.tsx";
import { stepsInBox } from "./canvas/choose-box.ts";
import { DeskContext } from "./canvas/context.ts";
import type { Desk } from "./canvas/context.ts";
import { DragOver, DropBar, DropWay } from "./canvas/DragOver.tsx";
import { Folded, Frame, FrameHead } from "./canvas/Frame.tsx";
import { itemId } from "./canvas/item.ts";
import type { Failure } from "./canvas/item.ts";
import { labelOfBox, labelOfStep, readAloud } from "./canvas/item-text.ts";
import { commandOf, isLetter } from "./canvas/keys.ts";
import type { CommandId } from "./canvas/keys.ts";
import { marksOf, NONE } from "./canvas/marks.ts";
import { isSamePlace, marksWhile } from "./canvas/pointed.ts";
import type { Pointed } from "./canvas/pointed.ts";
import { Menu } from "./canvas/Menu.tsx";
import type { MenuState } from "./canvas/Menu.tsx";
import { canvasMenu, nameMenu, putMenu, stepMenu, wayMenu } from "./canvas/menu.ts";
import type { MenuDesk, Offers } from "./canvas/menu.ts";
import { Over, Under } from "./canvas/Over.tsx";
import { areaOf, firstValue, placeBeside } from "./canvas/places.ts";
import { isField, isOwn, stepAt, valueAt, wayAt } from "./canvas/press.ts";
import { SetCard } from "./canvas/SetCard.tsx";
import { SeveralBar, underBar } from "./canvas/SeveralBar.tsx";
import { Add, Gap, LinesBetween, Section } from "./canvas/Small.tsx";
import { useCanvasDrag } from "./canvas/use-canvas-drag.ts";
import { useMoving } from "./canvas/use-moving.ts";
import { FoldedWay, Foot, MoreWays, Way } from "./canvas/Way.tsx";
import { WriteCard } from "./canvas/WriteCard.tsx";
import { ZoomBar } from "./canvas/ZoomBar.tsx";
import { idAtLine } from "./code-lines.ts";
import { lockOf, WrongPlace } from "./Problem.tsx";
import { stepKey } from "./step-keys.ts";
import type { CanvasControls } from "./use-go-about.tsx";
import "./canvas.css";

export interface CanvasProps {
  editor: CanvasEditor;
  ctx: Ctx;
  /** Where this part was looked at the last time. Without it the part is shown from its top. */
  view?: CanvasView | null;
  /** Called a moment after the canvas was moved or zoomed. */
  onView?(view: CanvasView): void;
  /** Stands under the steps, and goes with them: other ways to begin an empty workflow. */
  under?: ReactNode;
  /** Shows this line of the script. */
  onCode?(line: number): void;
  /** Where the last run went wrong. Not the run itself: that changes with every line of its log. */
  runMarks?: RunMarks | null;
  /** Lets the rest of the editor do what needs the canvas. */
  controls?: Ref<CanvasControls>;
  /** What was done here and is no change of the editor, in words for those who do not see it. */
  onTold?(text: string): void;
  /** What the menus offer and is done outside of the canvas. */
  offers?: Offers;
}

/** The canvas of another part takes the place of this one: the keys go on working there. `pointed`: somebody works with the mouse, and no ring is shown. */
let handedOn: { pointed: boolean } | null = null;

const NOTHING: readonly string[] = [];

/** The window of the canvas on the page. */
interface Window extends Size { left: number }

export function Canvas({ editor, ctx: given, view, onView, under, onCode, runMarks = null, controls, onTold, offers }: CanvasProps) {
  const script = useEditorValue(editor, (state) => state.script);
  const partId = useEditorValue(editor, (state) => state.part);
  const chosen = useEditorValue(editor, (state) => state.chosen);
  const cursor = useEditorValue(editor, (state) => state.cursor);
  const folds = useEditorValue(editor, (state) => state.folds);
  const unfinished = useEditorValue(editor, (state) => state.unfinished);
  const finding = useEditorValue(editor, (state) => state.finding);
  const boxed = useEditorValue(editor, (state) => state.boxed);
  const back = useEditorValue(editor, (state) => state.back);
  const adding = useEditorValue(editor, (state) => state.adding?.place ?? null);
  const typingAt = useEditorValue(editor, (state) => (state.typing?.where === "card" ? state.typing.at : null));

  // The editor may be one change ahead of the page around it.
  const ctx = useMemo(() => (given.script === script ? given : { ...editor.ctx(), title: given.title }), [given, script, editor]);
  const part = script.parts.find((one) => one.id === partId) ?? script.parts[0];
  const lock = lockOf(script);
  const locked = lock !== undefined;
  /** The step that is wrong. */
  const wrong = useMemo(() => (lock ? idAtLine(script, lock.line) : null), [script, lock]);

  const root = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const [camera] = useState(createCameraStore);
  const [measure, setMeasure] = useState<Measure | null>(null);
  const [size, setSize] = useState<Window | null>(null);
  const [band, setBand] = useState({ top: 0, bottom: 0 });
  const [menu, setMenu] = useState<MenuState | null>(null);

  const fixes = useMemo(() => fixesOf(ctx), [ctx]);
  const layout = useMemo(
    () => (measure ? layoutPart({ ctx, part: part.id, measure, folds, chosen, unfinished, adding: adding && { place: adding }, fixes }) : null),
    [ctx, part.id, measure, folds, chosen, unfinished, adding, fixes],
  );

  /* ------------------------------------------------- where one looks */

  const now = useRef({ layout, size, chosen });
  now.current = { layout, size, chosen };
  /** These were chosen where one looks already, with the pointer or all at once: the canvas does not go to them. */
  const seen = useRef<readonly string[] | null>(null);
  /** These were chosen by a press on the canvas. */
  const pressed = useRef<readonly string[] | null>(null);
  /** The person has moved the canvas. From then on the kept view does not matter any more. */
  const moved = useRef(false);
  const later = useRef<{ timer: number; tell(): void } | null>(null);
  const tellView = useRef(onView);
  tellView.current = onView;

  /** Everything that moves the canvas goes through here. */
  const look = useCallback((next: Camera, kept = true) => {
    const { layout, size } = now.current;
    if (!layout || !size) return;
    const { x, y, zoom } = keepNear(next, paperOf(layout), size);
    // At its normal size every line and letter stands on whole pixels, or it gets blurred.
    camera.set(zoom === 1 ? { x: Math.round(x), y: Math.round(y), zoom } : { x, y, zoom });
    const wanted = bandOf(camera.get(), size);
    setBand((old) => (old.top === wanted.top && old.bottom === wanted.bottom ? old : wanted));
    if (!kept) return;
    if (later.current) window.clearTimeout(later.current.timer);
    const tell = () => {
      later.current = null;
      const { x, y, zoom } = camera.get();
      tellView.current?.({ x: Math.round(x), y: Math.round(y), zoom });
    };
    later.current = { timer: window.setTimeout(tell, 250), tell };
  }, [camera]);
  useEffect(() => () => {
    if (!later.current) return;
    window.clearTimeout(later.current.timer);
    later.current.tell();
  }, []);

  // The canvas itself is moved without React: one style, and the dots behind it.
  useLayoutEffect(() => {
    const paint = () => {
      const { x, y, zoom } = camera.get();
      const pan = root.current?.querySelector<HTMLElement>(".wf-canvas__pan");
      const dots = root.current?.querySelector<HTMLElement>(".wf-canvas__dots");
      if (pan) pan.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
      if (!dots) return;
      const step = 20 * Math.max(zoom, 0.5);
      dots.style.backgroundSize = `${step}px ${step}px`;
      // 40 further out on every side, so that there are always dots to move in.
      dots.style.transform = `translate(${(((x + 40) % step) + step) % step - step}px, ${(((y + 40) % step) + step) % step - step}px)`;
    };
    paint();
    return camera.subscribe(paint);
  }, [camera]);

  // The font and the size of the window are known once the canvas is on the page.
  useLayoutEffect(() => {
    const element = tree.current!;
    setMeasure(() => measureInPage(element));
    const sizeNow = (): Window => {
      const { left, width, height } = element.getBoundingClientRect();
      return { left, w: width, h: height };
    };
    setSize(sizeNow());
    const stopFont = watchFont(root.current!, (next) => setMeasure(() => next));
    const watcher = new ResizeObserver(() => {
      const { layout, size, chosen } = now.current;
      const next = sizeNow();
      if (!size || (size.w === next.w && size.h === next.h && size.left === next.left)) return;
      const old = camera.get();
      now.current.size = next;
      setSize(next);
      if (!layout || next.w === 0) return;
      const area = chosen.length > 0 ? areaOf(layout, chosen[chosen.length - 1]) : null;
      look(resized(old, size, next, paperOf(layout), area, seen.current === chosen || pressed.current === chosen));
    });
    watcher.observe(element);
    return () => {
      stopFont();
      watcher.disconnect();
    };
  }, [camera, look]);

  useLayoutEffect(() => {
    const [element, whole] = [tree.current!, root.current!];
    if (handedOn && document.activeElement === document.body) {
      if (handedOn.pointed) whole.dataset.pointed = "";
      element.focus({ preventScroll: true });
    }
    handedOn = null;
    return () => {
      handedOn = element.contains(document.activeElement) ? { pointed: whole.dataset.pointed !== undefined } : null;
      // It counts only for the canvas that comes in the same moment.
      queueMicrotask(() => void (handedOn = null));
    };
  }, []);

  /** What must not move while the rest of the canvas changes. */
  const held = useRef<string | null>(null);
  const stay = () => void (seen.current = editor.get().chosen);
  const drawn = useRef<{ layout: Layout; part: string; chosen: readonly string[]; back: readonly string[] | null; adding: unknown; typingAt: unknown; wrong: string | null; view: CanvasView | null | undefined } | null>(null);

  useLayoutEffect(() => {
    if (!layout || !size) return;
    const before = drawn.current;
    drawn.current = { layout, part: part.id, chosen, back, adding, typingAt, wrong, view };
    const target = wrong ?? cursor ?? chosen.at(-1) ?? null;
    if (!before || before.part !== part.id) {
      moved.current = false;
      const area = target === null ? null : areaOf(layout, target);
      const start = view ?? firstView(paperOf(layout), size, layout.boxes.length <= 2);
      look(area ? (wrong === null ? bringIn : bringAllIn)(start, area, size, paperOf(layout)) : start, false);
      return;
    }
    let next = camera.get();
    const isBack = back !== null && back !== before.back;
    // What this canvas told a moment ago comes back as the kept view. One is there already, and must not lose the hold on what one looks at.
    const here = { ...next, x: Math.round(next.x), y: Math.round(next.y) };
    if (view && view !== before.view && !moved.current && !isSameView(view, before.view) && !isSameView(view, here)) next = view;
    else if (before.layout !== layout) {
      // What one pressed stays where it is on the screen, else the chosen step, else what stands highest.
      // After "Undo" the chosen step may stand far away from where it was. There something else keeps its place, and one is brought to it.
      const anchor = (isBack ? [topMost(before.layout, next, size, back)] : [held.current, target, topMost(before.layout, next, size)]).find((id): id is string => id !== null && before.layout.boxOf(id) !== null && layout.boxOf(id) !== null && (id === held.current || isSeen(next, before.layout.boxOf(id)!, size)));
      if (anchor !== undefined) {
        const [a, b] = [before.layout.boxOf(anchor)!, layout.boxOf(anchor)!];
        const row = (areaOf(before.layout, anchor)?.y ?? a.y) - (areaOf(layout, anchor)?.y ?? b.y);
        next = { ...next, x: next.x + (a.x + a.w / 2 - b.x - b.w / 2) * next.zoom, y: next.y + row * next.zoom };
        // A block that was opened, or got another way, is seen in its whole width.
        if (b.w > a.w && (anchor === held.current || anchor === target)) next = bringSideways(next, b, size, paperOf(layout));
      } else next = { ...next, x: next.x + ((before.layout.width - layout.width) / 2) * next.zoom };
    }
    held.current = null;

    const write = adding && adding !== before.adding ? layout.boxes.find((box) => box.kind === "write") : undefined;
    const isWrong = wrong !== null && wrong !== before.wrong ? areaOf(layout, wrong) : null;
    if (isWrong) next = bringAllIn(next, isWrong, size, paperOf(layout));
    else if (write) next = roomBelow(next.zoom < 0.7 ? zoomAt(next, 1, size.w / 2, size.h / 2) : next, write, size, paperOf(layout));
    else if (isBack) {
      const paper = paperOf(layout);
      const area = [...(target !== null && (back.length === 0 || back.includes(target)) ? [target] : []), ...back].map((id) => areaOf(layout, id)).find((one) => one !== null);
      next = withoutHole(next, paper, size);
      if (area) next = bringIn(next, area, size, paper);
    } else if (target !== null && (chosen !== before.chosen || (typingAt && typingAt !== before.typingAt))) {
      const area = areaOf(layout, target);
      if (area && seen.current !== chosen) next = bringIn(next, chosen.length > 1 ? { ...area, h: area.h + underBar(size.w) / next.zoom } : area, size, paperOf(layout));
    }
    look(next, before.layout !== layout || next !== camera.get());
  }, [layout, size, part.id, chosen, cursor, back, adding, typingAt, wrong, view, camera, look]);

  /* ---------------------------------------------------- what is drawn */

  const { drag, dragging, ghosts, grip } = useCanvasDrag({
    editor, view: tree, camera, layout, size, locked,
    look: (next) => {
      moved.current = true;
      look(next);
    },
    hold: (id) => void (held.current = id),
    dropped: () => void (pressed.current = editor.get().chosen),
  });
  // While it is locked nothing is chosen: there is nothing one could do with it. What is dragged leaves its place, and the ring with it.
  const lit = locked || dragging ? NOTHING : chosen;
  const marks = useMemo(() => marksOf(script, lit, finding), [script, lit, finding]);
  /** What the pointer is over. */
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const lights = useMemo(() => marksWhile(ctx, locked ? null : pointed, marks), [ctx, pointed, marks, locked]);
  const point = (event: MouseEvent) => {
    if (event.buttons !== 0) return setPointed(null);
    // The condition of a way belongs to its block.
    const way = wayAt(event.target);
    const owner = way === null ? undefined : layout?.boxes.find((box) => box.kind === "way" && box.id === way);
    const id = stepAt(event.target) ?? (owner?.kind === "way" ? owner.step?.id : undefined);
    const next = id === undefined ? null : { id, word: valueAt(event.target, id) };
    if (!isSamePlace(next, pointed)) setPointed(next);
  };
  const shown = useMemo(() => (layout ? boxesIn(layout, band.top, band.bottom) : null), [layout, band]);

  const hold = useCallback((id: string) => void (held.current = id), []);
  const openMenu = useCallback((id: string, button: Element) => {
    if (!editor.get().chosen.includes(id)) editor.choose(id);
    const { left, bottom } = button.getBoundingClientRect();
    menuAt.current(left, bottom + 4, "step");
  }, [editor]);
  const desk = useMemo<Desk | null>(() => measure && { editor, measure, hold, openMenu, onAll: offers?.onAll }, [editor, measure, hold, openMenu, offers]);

  /* ------------------------------------------------------ what one does */

  const focusCanvas = () => tree.current?.focus({ preventScroll: true });
  const zoomTo = (to: 1 | -1 | "full" | "fit") => {
    const { layout, size } = now.current;
    if (!layout || !size) return;
    moved.current = true;
    const old = camera.get();
    if (to === "fit") return look(wholeView(paperOf(layout), size));
    // The chosen step stays where it is, when it can be seen.
    const id = chosen.at(-1);
    const area = id === undefined ? null : areaOf(layout, id);
    const [x, y] = area && isSeen(old, area, size) ? [(area.x + area.w / 2) * old.zoom + old.x, (area.y + Math.min(area.h, 60) / 2) * old.zoom + old.y] : [size.w / 2, size.h / 2];
    look(zoomAt(old, to === "full" ? 1 : nextZoom(old.zoom, to), x, y));
  };

  const zoomByKey = (to: 1 | -1 | "full" | "fit") => {
    zoomTo(to);
    onTold?.(`${Math.round(camera.get().zoom * 100)}%`);
  };

  const run = (command: CommandId): void => {
    if (!layout || !size) return;
    const [id = null] = chosen;
    const last = chosen.at(-1) ?? null;
    const step = last === null ? null : findStep(script, last);
    const open = (above: boolean) => {
      const place = placeBeside(layout, { script, unfinished }, part, above ? id : last, above);
      if (place) editor.openAdd(place);
    };
    switch (command) {
      case "above": return open(true);
      case "below": return open(false);
      case "edit": {
        if (last !== null && unfinished.some((one) => one.id === last)) return void editor.startGap(last);
        const at = last === null ? null : firstValue(layout.boxOf(last), last);
        if (at) return void editor.startTyping(at, "card");
        return last === null ? undefined : editor.setPanel(true);
      }
      case "title":
        if (last === null) return;
        editor.setPanel(true);
        return void editor.startTyping({ step: last, key: step ? "title" : script.parts.some((one) => one.id === last) ? "name" : "text" }, "panel");
      case "group": return void editor.wrap("group");
      case "open": {
        const own = step?.kind === "call" ? functionOf(script, step.name) : null;
        return void (own && editor.openPart(own.id));
      }
      case "pasteAbove": {
        const place = placeBeside(layout, { script, unfinished }, part, id, true);
        return void (place && editor.paste(place));
      }
      case "foldIn":
      case "openIn":
        if (!step) return;
        hold(step.id);
        for (const id of blocksIn(step)) command === "foldIn" ? editor.fold(id) : editor.unfold(id);
        return onTold?.(command === "foldIn" ? "All inside folded" : "All inside opened");
      case "putInto":
        if (last === null) return editor.say("Choose a step first.");
      // falls through
      case "menu": {
        const area = last === null ? null : areaOf(layout, last);
        const { x, y, zoom } = camera.get();
        return menuAt.current(size.left + (area ? area.x * zoom + x + 40 : 40), tree.current!.getBoundingClientRect().top + (area ? area.y * zoom + y + 30 : 40), !area ? "canvas" : command === "putInto" ? "put" : "step");
      }
      case "chosen": {
        const area = last === null ? null : areaOf(layout, last);
        if (!area) return;
        look(bringIn(zoomAt(camera.get(), 1, 0, 0), area, size, paperOf(layout)));
        return onTold?.("100%");
      }
      case "larger": return zoomByKey(1);
      case "smaller": return zoomByKey(-1);
      case "full": return zoomByKey("full");
      case "fit": return zoomByKey("fit");
      case "undo": return void editor.undo();
      case "redo": return void editor.redo();
    }
  };

  // A menu stays open while the canvas is drawn again: what it does counts for the canvas as it is then.
  const runs = useRef(run);
  runs.current = run;
  const menuDesk = useRef((): MenuDesk => ({ editor, run: () => undefined, hold }));
  menuDesk.current = () => ({ editor, run: (command: CommandId) => runs.current(command), hold, onCode, ...offers });
  useImperativeHandle(controls, () => ({ desk: () => menuDesk.current() }), []);
  const menuAt = useRef((_x: number, _y: number, _of: "step" | "put" | "canvas" | { way: string; of: string } | { name: ValueAt }): void => undefined);
  menuAt.current = (x, y, of) => {
    const desk = menuDesk.current();
    const items = of === "step" ? stepMenu(desk) : of === "put" ? putMenu(desk) : of === "canvas" ? canvasMenu(desk) : "name" in of ? nameMenu(desk, of.name) : wayMenu(desk, of.way, of.of);
    if (items.length > 0) setMenu({ x, y, items });
  };

  const underBox = (layout: Layout, box: Area, more: boolean): string[] => {
    const { x, y, zoom } = camera.get();
    const ids = stepsInBox(layout, { x: (box.x - x) / zoom, y: (box.y - y) / zoom, w: box.w / zoom, h: box.h / zoom });
    return more ? [...chosen, ...ids.filter((id) => !chosen.includes(id))] : ids;
  };
  const moving = useMoving(tree, camera, (next) => {
    moved.current = true;
    look(next);
  }, locked ? null : (box, more) => {
    if (!layout) return;
    editor.choose(underBox(layout, box, more));
    stay();
    focusCanvas();
  });

  // While one draws, the cards under the box are marked already, and the footer counts them.
  const { box } = moving;
  useLayoutEffect(() => {
    if (layout) editor.box(box && underBox(layout, box, box.more));
  }, [box, layout]);
  useEffect(() => () => editor.box(null), [editor]);

  /** A press on a card may become a drag. With Space it is the canvas that moves. */
  const onPointerDown = (event: PointerEvent) => {
    moving.handlers.onPointerDown(event);
    if (!moving.space) drag.down(event.nativeEvent);
  };

  /** The value one was writing in the panel when the press began. */
  const typedAt = useRef<ValueAt | null>(null);

  /**
   * The cursor stays in a field until the press is over, also in one of the panel: leaving it can move the
   * cards, and then one would hit another one.
   */
  const onMouseDown = (event: MouseEvent) => {
    // The ring around the canvas is for those who came with the keys.
    root.current!.dataset.pointed = "";
    if (isField(event.target)) return;
    event.preventDefault();
    const { typing } = editor.get();
    typedAt.current = typing?.where === "panel" ? typing.at : null;
    const { activeElement } = document;
    if (!isField(activeElement) || !(typing || root.current?.contains(activeElement))) focusCanvas();
  };

  const onClick = (event: MouseEvent) => {
    if (moving.wasDrag() || drag.wasDrag() || locked) return;
    if (!isOwn(event.target)) {
      const id = stepAt(event.target);
      const at = id === null ? null : valueAt(event.target, id);
      if (id === null) editor.choose(null);
      else if (event.shiftKey || event.metaKey || event.ctrlKey) {
        editor.choose(id, event.shiftKey ? "range" : "add");
        stay();
      } else if (at && chosen.length === 1 && chosen[0] === id && id !== part.id) editor.startTyping(at, "card");
      else {
        editor.choose(id);
        // An open block can be higher than the window, and on a value one presses again to write there:
        // both stay under the pointer. Any other card is moved until one sees all of it.
        if (at || (event.target instanceof Element && event.target.closest(".wf-frame, .wf-frame__head"))) stay();
      }
      pressed.current = editor.get().chosen;
    }
    const { typing, adding: isAdding } = editor.get();
    // A press beside the field of the panel ends it, also when the press itself has nothing to do with it.
    if (!isField(event.target) && !isAdding && (!typing || typing.at === typedAt.current)) focusCanvas();
  };

  const onContextMenu = (event: MouseEvent) => {
    if (isField(event.target)) return;
    event.preventDefault();
    // A second button in the middle of a drag puts the step back, and asks for no menu.
    if (locked || drag.wasDrag()) return;
    const way = wayAt(event.target);
    const owner = way === null ? undefined : layout?.boxes.find((box) => box.kind === "way" && box.id === way);
    if (way !== null && owner?.kind === "way" && owner.step) return menuAt.current(event.clientX, event.clientY, { way, of: owner.step.id });
    const id = stepAt(event.target);
    if (id !== null && !editor.get().chosen.includes(id)) {
      editor.choose(id);
      stay();
    }
    const name = id === null ? null : valueAt(event.target, id);
    menuAt.current(event.clientX, event.clientY, id === null ? "canvas" : name && nameMenu({ editor }, name).length > 0 ? { name } : "step");
  };

  const onKeyDown = (event: KeyboardEvent) => {
    delete root.current!.dataset.pointed;
    // Only when the canvas itself has the focus: in a field all of these keys mean something else.
    if (event.target !== tree.current || event.nativeEvent.isComposing) return;
    if (event.code === "Space") {
      moving.setSpace(true);
      event.preventDefault();
      return;
    }
    const command = commandOf(event);
    if (locked && !(command && ["larger", "smaller", "full", "fit", "chosen"].includes(command))) return;
    if (command) {
      event.preventDefault();
      return run(command);
    }
    const does = stepKey(editor, event);
    if (does) {
      event.preventDefault();
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") held.current = cursor;
      does();
      if (event.code === "KeyA") stay();
      return;
    }
    // The letter itself goes into the field that opens: the browser writes it where the cursor is by then.
    if (isLetter(event)) flushSync(() => run("below"));
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code === "Space") moving.setSpace(false);
  };

  const onBlur = (event: FocusEvent) => {
    moving.setSpace(false);
    // Who comes back with the keys sees where one is. Another window in front is no going away.
    if (event.relatedTarget) delete root.current!.dataset.pointed;
  };

  // A field that closes takes the focus with it. The canvas gets it back, so that the next key counts. But a
  // field that closes because another one was pressed is still on its way there: that one gets the cursor.
  const isWriting = typingAt !== null || adding !== null;
  const wasWriting = useRef(false);
  const goesTo = useRef<EventTarget | null>(null);
  useEffect(() => {
    const isNowhere = document.activeElement === null || document.activeElement === document.body;
    if (wasWriting.current && !isWriting && isNowhere && goesTo.current === null) focusCanvas();
    wasWriting.current = isWriting;
  }, [isWriting]);

  const several = lit.length > 1 && boxed === null;
  const canAdd = !locked && !several && boxed === null;
  const isLit = (id: string) => (boxed ?? lit).includes(id);
  const isOnly = (id: string) => !several && !locked && !dragging && chosen[0] === id;
  const lineOf = useMemo(() => new Map(shown?.lines.flatMap((line) => (line.gap === null ? [] : [[layout!.gaps[line.gap], line.arrow] as const]))), [shown, layout]);
  const active = cursor !== null && shown?.boxes.some((box) => box.id === cursor || (box.kind === "set" && box.rows.some((row) => row.id === cursor))) ? itemId(cursor) : undefined;

  const failure = (id: string): Failure => ({ failed: runMarks?.step === id ? runMarks.words : "", inside: runMarks?.around.has(id) ?? false });
  const piece = (box: Box) => {
    const key = `${box.kind} ${box.id}`;
    const common = () => {
      const fail = failure(box.id);
      return { chosen: isLit(box.id), alone: isOnly(box.id), marked: lights(box.id), ghost: ghosts.has(box.id), label: labelOfBox(box, ctx, part), aloud: readAloud(box, ctx, part, marks(box.id), undefined, fail), ...fail };
    };
    switch (box.kind) {
      case "card": return <Card key={key} box={box} {...common()} />;
      case "frame": return <FrameHead key={key} box={box} {...common()} />;
      case "folded": return box.way ? <FoldedWay key={key} box={box} inside={failure(box.id).inside} /> : <Folded key={key} box={box} {...common()} />;
      case "set": return (
        <SetCard key={key} box={box} rows={box.rows.map((row) => {
          const fail = failure(row.id);
          return { chosen: isLit(row.id), alone: isOnly(row.id), marked: lights(row.id), ghost: ghosts.has(row.id), label: labelOfStep(row.step, ctx), aloud: readAloud(box, ctx, part, marks(row.id), row, fail), ...fail };
        })} />
      );
      case "way": return <Way key={key} box={box} alone={box.step !== null && isOnly(box.step.id)} marked={box.step ? lights(box.step.id) : NONE} />;
      case "foot": return <Foot key={key} box={box} />;
      case "section": return <Section key={key} box={box} chosen={isLit(box.id)} aloud={readAloud(box, ctx, part, NONE)} />;
      case "add": return <Add key={key} box={box} />;
      case "write": return <WriteCard key={key} box={box} />;
      case "more": return <MoreWays key={key} box={box} />;
    }
  };

  const wrongArea = layout && wrong !== null ? areaOf(layout, wrong) : null;
  const name = part.kind === "main" ? given.title || "Workflow" : part.name;
  return (
    <div
      ref={root} onFocusCapture={() => void (goesTo.current = null)} onBlurCapture={(event) => void (goesTo.current = event.relatedTarget)}
      className={["wf-canvas", locked && "wf-canvas--locked", moving.space && "wf-canvas--space", moving.moving && "wf-canvas--moving", dragging && "wf-canvas--dragging"].filter(Boolean).join(" ")}
    >
      <div className="wf-canvas__dots" aria-hidden="true" />
      <div
        ref={tree} className="wf-canvas__view" tabIndex={0} role="tree" aria-label={`Steps of ${name}`} aria-multiselectable="true" aria-activedescendant={active}
        onMouseDown={onMouseDown} onClick={onClick} onContextMenu={onContextMenu} onKeyDown={onKeyDown} onKeyUp={onKeyUp} onBlur={onBlur} onMouseOver={point} onMouseLeave={() => setPointed(null)} {...moving.handlers} onPointerDown={onPointerDown}
      >
        <div className="wf-canvas__pan">
          {desk && layout && shown && (
            <DeskContext value={desk}>
              {shown.boxes.map((box) => box.kind === "frame" && <Frame key={box.id} box={box} chosen={isLit(box.id)} failed={failure(box.id).failed} ghost={ghosts.has(box.id)} />)}
              {dragging && <DropWay drag={drag} layout={layout} ctx={ctx} />}
              <LinesBetween lines={shown.lines} />
              {shown.gaps.map((gap) => !gap.row && (
                <Gap key={`${gap.list} ${gap.at} ${gap.before ?? ""}`} gap={gap} arrow={lineOf.get(gap) ?? null} open={canAdd} near={!several && chosen.length === 1 && (gap.above === chosen[0] || gap.below === chosen[0]) && !adding && !typingAt} />
              ))}
              {shown.boxes.map(piece)}
              {dragging && <DropBar drag={drag} ctx={ctx} camera={camera} />}
              {wrongArea && <WrongPlace area={wrongArea} isBlock={layout.boxOf(wrong!)?.kind === "frame"} seen={size!.w - 20} problem={lock!} />}
            </DeskContext>
          )}
        </div>
        {moving.box && <div className="wf-canvas__box" style={{ left: moving.box.x, top: moving.box.y, width: moving.box.w, height: moving.box.h }} />}
      </div>
      {desk && layout && size && (
        <DeskContext value={desk}>
          <div className="wf-canvas__over">
            {under && <Under layout={layout} camera={camera}>{under}</Under>}
            <Over layout={layout} ctx={ctx} camera={camera} window={size} />
          </div>
        </DeskContext>
      )}
      {desk && layout && dragging && <DeskContext value={desk}><DragOver drag={drag} grip={grip.current} layout={layout} ctx={ctx} unfinished={unfinished} camera={camera} /></DeskContext>}
      <ZoomBar camera={camera} onZoom={zoomTo} />
      {several && !adding && <SeveralBar desk={menuDesk.current()} canvas={() => tree.current} />}
      <Menu state={menu} onClose={() => setMenu(null)} returnFocusTo={tree.current} />
    </div>
  );
}

const paperOf = ({ width, height }: Layout): Size => ({ w: width, h: height });

const isSameView = (a: CanvasView, b: CanvasView | null | undefined): boolean => Boolean(b && a.x === b.x && a.y === b.y && a.zoom === b.zoom);

/** The step or heading that stands highest in the window, but none of these. */
function topMost(layout: Layout, camera: Camera, size: Size, but: readonly string[] = NOTHING): string | null {
  const top = -camera.y / camera.zoom;
  const { boxes } = boxesIn(layout, top, top + size.h / camera.zoom);
  const first = boxes.find((box) => box.y >= top && ["card", "set", "section", "folded", "frame"].includes(box.kind) && !(box.kind === "section" && box.quiet) && !but.includes(box.kind === "set" ? box.rows[0].id : box.id));
  return first ? (first.kind === "set" ? first.rows[0].id : first.id) : null;
}

/** For the step that cannot be read: its end, too, when there is room for all, the word that stands below a card, and the note above, which must not cover its head. */
function bringAllIn(camera: Camera, of: { x: number; y: number; w: number; h: number }, size: Size, paper: Size): Camera {
  const note = 36 / camera.zoom;
  const area = { ...of, y: of.y - note, h: of.h + note + 44 };
  const end = Math.min(area.h, 60);
  return bringIn(bringIn(camera, { ...area, y: area.y + area.h - end, h: end }, size, paper), area, size, paper);
}

/** Only as far to the side as needed. Up and down nothing changed. */
function bringSideways(camera: Camera, area: { x: number; y: number; w: number; h: number }, size: Size, paper: Size): Camera {
  return { ...camera, x: bringIn(camera, area, size, paper).x };
}

const ROOM = heightOf(Infinity, false) + 12;

/** From the top of the card for a new step there has to be room for the list beside it. */
function roomBelow(camera: Camera, box: Box, size: Size, paper: Size): Camera {
  const y = box.y * camera.zoom + camera.y;
  const side = bringSideways(camera, box, size, paper);
  return y > size.h - ROOM || y < 20 ? { ...side, y: Math.round(size.h * 0.25 - box.y * camera.zoom) } : side;
}
