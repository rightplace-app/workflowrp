/**
 * The canvas: the steps of one part as cards on a line, blocks as frames around them.
 *
 * How it stays quick with thousands of steps:
 * - `layoutPart` says where everything stands without drawing anything. Only what is in sight, and some
 *   more above and below, is drawn (`bandOf`).
 * - Moving the canvas changes one style. React draws only when something new comes into sight.
 * - Every piece is drawn again only when what one sees of it has changed (`isSameItem`).
 * - What is typed is asked for by the card it is typed in, and by no other.
 *
 * There are three pictures of the same steps: the cards, short cards below 70% (`Short.tsx`), and the whole
 * part at once (`Far.tsx`). They share what is chosen, the keys and the menus.
 */
import { flushSync } from "react-dom";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, ReactNode, Ref, RefObject } from "react";
import type { CanvasView } from "../../lib/canvas-views.ts";
import type { RunDesk } from "../../lib/run/desk.ts";
import type { RunMarks } from "../../lib/run/marks.ts";
import { boxesIn, fixesOf, layoutPart, measureInPage, watchFont } from "../layout/layout.ts";
import { shortArea, shortWords } from "../layout/far-short.ts";
import type { FarBox } from "../layout/far.ts";
import { hasMap, MAP, MAP_ZOOM, mapToDo } from "../layout/map.ts";
import type { Box, Layout, Measure, SetBox } from "../layout/types.ts";
import { functionOf } from "../model/sentence.ts";
import { blocksIn, countSteps, findStep } from "../model/read.ts";
import type { Ctx } from "../model/sentence.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { aroundIt } from "../state/places.ts";
import type { ValueAt } from "../state/types.ts";
import { useEditorValue } from "../state/use-editor.ts";
import { bandOf, bringIn, firstView, goTo, isSeen, keepNear, keptView, nextZoom, noFurther, READABLE, resized, stillReadable, wholeView, withoutHole, zoomAt } from "./canvas/camera.ts";
import type { Area, Camera, Size } from "./canvas/camera.ts";
import { heightOf } from "./canvas/AddList.tsx";
import { createCameraStore } from "./canvas/camera-store.ts";
import { Card } from "./canvas/Card.tsx";
import { stepsInBox } from "./canvas/choose-box.ts";
import { DeskContext } from "./canvas/context.ts";
import type { Desk } from "./canvas/context.ts";
import { DragOver, DropBar, DropWay } from "./canvas/DragOver.tsx";
import { Far } from "./canvas/Far.tsx";
import { Folded, Frame, FrameHead } from "./canvas/Frame.tsx";
import { HitMarks } from "./canvas/HitMarks.tsx";
import { itemId } from "./canvas/item.ts";
import type { Failure } from "./canvas/item.ts";
import { labelOfBox, labelOfStep, readAloud } from "./canvas/item-text.ts";
import { commandOf, isLetter, stepKeyOf } from "./canvas/keys.ts";
import type { CommandId } from "./canvas/keys.ts";
import { foldLong, opensFolded } from "./canvas/first-opening.ts";
import { MapStrip } from "./canvas/MapStrip.tsx";
import { marksOf, NONE } from "./canvas/marks.ts";
import { isSamePlace, marksWhile } from "./canvas/pointed.ts";
import type { Pointed } from "./canvas/pointed.ts";
import { Menu } from "./canvas/Menu.tsx";
import type { MenuState } from "./canvas/Menu.tsx";
import { canvasMenu, nameMenu, putMenu, stepMenu, wayMenu } from "./canvas/menu.ts";
import type { MenuDesk, Offers } from "./canvas/menu.ts";
import { Over, Under } from "./canvas/Over.tsx";
import type { Walk } from "./canvas/Running.tsx";
import { Running } from "./canvas/Running.tsx";
import { areaOf, firstValue, placeBeside } from "./canvas/places.ts";
import { isField, isOwn, stepAt, valueAt, wayAt } from "./canvas/press.ts";
import { SetCard } from "./canvas/SetCard.tsx";
import { SeveralBar, underBar } from "./canvas/SeveralBar.tsx";
import { Short, ShortFrames, ShortWrong } from "./canvas/Short.tsx";
import type { ShortState } from "./canvas/Short.tsx";
import { useSigns } from "./canvas/signs.ts";
import { Add, Gap, LinesBetween, Section } from "./canvas/Small.tsx";
import { useCanvasDrag } from "./canvas/use-canvas-drag.ts";
import { useMoving } from "./canvas/use-moving.ts";
import { FoldedWay, Foot, MoreWays, Way } from "./canvas/Way.tsx";
import { WriteCard } from "./canvas/WriteCard.tsx";
import { ZoomBar } from "./canvas/ZoomBar.tsx";
import { idAtLine } from "./code-lines.ts";
import { useHits } from "./hits.ts";
import type { HitStore } from "./hits.ts";
import { lockOf, WrongPlace, type WrongPlaceProps } from "./Problem.tsx";
import { stepKey } from "./step-keys.ts";
import { goToPart, partLabel } from "./trail.ts";
import type { CanvasControls } from "./use-go-about.tsx";
import "./canvas.css";
import "./canvas/far.css";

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
  /** The runs of this workflow: the canvas shows where one is. */
  run?: RunDesk;
  /** How the person and the runs went over this canvas, kept while another part is shown. */
  walk?: RefObject<Walk>;
  /** Lets the rest of the editor do what needs the canvas. */
  controls?: Ref<CanvasControls>;
  /** What was done here and is no change of the editor, in words for those who do not see it. */
  onTold?(text: string): void;
  /** What the menus offer and is done outside of the canvas. */
  offers?: Offers;
  /** What the search of the step list has found. */
  hits?: HitStore;
}

/** The canvas of another part takes the place of this one: the keys go on working there. `pointed`: somebody works with the mouse, and no ring is shown. */
let handedOn: { pointed: boolean } | null = null;

const NOTHING: readonly string[] = [];
/** The note over a script that cannot be read, with its distance from the top. */
const NOTE = 64;

/** The window of the canvas on the page. */
interface Window extends Size { left: number }

export function Canvas({ editor, ctx: given, view, onView, under, onCode, runMarks = null, run: runDesk, walk: givenWalk, controls, onTold, offers, hits: found }: CanvasProps) {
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

  /** So much at the top is covered by the note that says that the script cannot be read. */
  const note = locked ? NOTE : 0;

  const root = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const [camera] = useState(createCameraStore);
  const [measure, setMeasure] = useState<Measure | null>(null);
  /** The canvas with its map, and what is left of it for the steps. */
  const [whole, setWhole] = useState<Window | null>(null);
  const [band, setBand] = useState({ top: 0, bottom: 0 });
  const [menu, setMenu] = useState<MenuState | null>(null);

  const fixes = useMemo(() => fixesOf(ctx), [ctx]);
  const layout = useMemo(
    () => (measure ? layoutPart({ ctx, part: part.id, measure, folds, chosen, unfinished, adding: adding && { place: adding }, fixes }) : null),
    [ctx, part.id, measure, folds, chosen, unfinished, adding, fixes],
  );

  /* ------------------------------------------------- where one looks */

  const isShort = useSyncExternalStore(camera.subscribe, () => camera.get().zoom < READABLE - 0.001);
  const isFarAway = useSyncExternalStore(camera.subscribe, () => camera.get().zoom <= MAP_ZOOM + 0.001);
  const hadMap = useRef(false);
  const isMapped = layout !== null && whole !== null && hasMap({ h: layout.height }, whole, isFarAway ? MAP_ZOOM : 1, hadMap.current);
  hadMap.current = isMapped;
  const size = useMemo(() => whole && { ...whole, w: whole.w - (isMapped ? MAP : 0) }, [whole, isMapped]);
  /** The picture of the whole part is there instead of the canvas. `from`: where one was before. */
  const [far, setFar] = useState<Back | null>(null);
  /** The same for a part that can be seen as a whole on the canvas: where one was, and where one was brought. */
  const seenWhole = useRef<(Back & { at: Camera; chosen: readonly string[] }) | null>(null);
  /** Where one wants to be when the canvas comes back: a step or a heading, and how far down in the window. */
  const wanted = useRef<{ id: string | null; at: number } | null>(null);

  /** One writes on a card. That card stays there, and large enough to write on it. */
  const isWriting = typingAt !== null || adding !== null;
  const now = useRef({ layout, size, chosen, wrong, isWriting });
  now.current = { layout, size, chosen, wrong, isWriting };
  /** These were chosen where one looks already, with the pointer or all at once: the canvas does not go to them. */
  const seen = useRef<readonly string[] | null>(null);
  /** These were chosen by a press on the canvas. */
  const pressed = useRef<readonly string[] | null>(null);
  /** The person has moved the canvas. From then on the kept view does not matter any more. */
  const moved = useRef(false);
  // The canvas goes along with a run only until somebody looks elsewhere.
  const ownWalk = useRef<Walk>({ went: 0, run: "", began: 0 });
  const walk = givenWalk ?? ownWalk;
  const wentOn = () => {
    moved.current = true;
    walk.current.went++;
  };
  const later = useRef<{ timer: number; tell(): void } | null>(null);
  const tellView = useRef(onView);
  tellView.current = onView;

  /** Everything that moves the canvas goes through here. */
  const look = useCallback((next: Camera, kept = true) => {
    const { layout, size, isWriting } = now.current;
    if (!layout || !size) return;
    const { x, y, zoom } = keepNear(isWriting ? stillReadable(camera.get(), next) : next, paperOf(layout), size);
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
      const dots = root.current?.querySelector<HTMLElement>(".wf-canvas__dots");
      const isFlat = zoom < READABLE - 0.001;
      // The text of the short cards is not made smaller, so it has to stand on whole pixels.
      const to = isFlat ? `translate(${Math.round(x)}px, ${Math.round(y)}px)` : `translate(${x}px, ${y}px)`;
      root.current?.querySelectorAll<HTMLElement>(".wf-canvas__pan").forEach((pan) => void (pan.style.transform = `${to} scale(${zoom})`));
      root.current?.querySelectorAll<HTMLElement>(".wf-canvas__flat").forEach((flat) => void (flat.style.transform = to));
      if (!dots) return;
      const step = 20 * Math.max(zoom, 0.5);
      dots.style.backgroundSize = `${step}px ${step}px`;
      // 40 further out on every side, so that there are always dots to move in.
      dots.style.transform = `translate(${(((x + 40) % step) + step) % step - step}px, ${(((y + 40) % step) + step) % step - step}px)`;
    };
    paint();
    return camera.subscribe(paint);
  }, [camera, isShort, far]);

  // The font and the size of the window are known once the canvas is on the page.
  useLayoutEffect(() => {
    const element = tree.current!;
    setMeasure(() => measureInPage(element));
    const sizeNow = (): Window => {
      const { left, width, height } = root.current!.getBoundingClientRect();
      return { left, w: width, h: height };
    };
    setWhole(sizeNow());
    const stopFont = watchFont(root.current!, (next) => setMeasure(() => next));
    const watcher = new ResizeObserver(() => {
      const { layout, size, chosen, wrong } = now.current;
      const all = sizeNow();
      const next = { ...all, w: all.w - (hadMap.current ? MAP : 0) };
      if (!size || (size.w === next.w && size.h === next.h && size.left === next.left)) return;
      const old = camera.get();
      now.current.size = next;
      setWhole(all);
      if (!layout || all.w === 0) return;
      // The panel that explains the fault comes in a narrow page after the canvas has gone to it.
      const inSight = wrong ?? chosen.at(-1);
      const area = inSight === undefined ? null : areaOf(layout, inSight);
      look(resized(old, size, next, paperOf(layout), area, seen.current === chosen || pressed.current === chosen));
    });
    watcher.observe(root.current!);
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

  const hasFolded = useRef(false);
  /** What must not move while the rest of the canvas changes. */
  const held = useRef<string | null>(null);
  const stay = () => void (seen.current = editor.get().chosen);
  const drawn = useRef<{ layout: Layout; part: string; chosen: readonly string[]; back: readonly string[] | null; adding: unknown; typingAt: unknown; wrong: string | null; view: CanvasView | null | undefined; size: Size; isFarAway: boolean; far: Back | null } | null>(null);

  useLayoutEffect(() => {
    if (!layout || !size) return;
    const before = drawn.current;
    // A long part is seen for the first time: its blocks are folded, and this effect comes again with them.
    const isNew = !before && !view && !locked && !hasFolded.current && opensFolded(part, folds);
    if (isNew) {
      hasFolded.current = true;
      if (foldLong(editor)) return;
    }
    drawn.current = { layout, part: part.id, chosen, back, adding, typingAt, wrong, view, size, isFarAway, far };
    // The next value of a step can be written while the script cannot be read, too. One goes to that, not to the fault.
    const target = (wrong !== null && typingAt ? typingAt.step : wrong) ?? cursor ?? chosen.at(-1) ?? null;
    if (!before || before.part !== part.id) {
      moved.current = false;
      const area = target === null ? null : areaOf(layout, target);
      const start = view ? keptView(view, paperOf(layout), size) : firstView(paperOf(layout), size, layout.boxes.length <= 2);
      // The place is kept of a part that was folded for the person: so it is not folded again after somebody opened its blocks.
      look(area ? (wrong === null ? bringIn : bringAllIn)(start, area, size, paperOf(layout)) : start, hasFolded.current);
      return;
    }
    const to = wanted.current;
    if (to && !far) {
      wanted.current = null;
      const area = to.id === null ? { x: 0, y: 0, w: layout.width, h: 1 } : areaOf(layout, [to.id, ...aroundIt(script, unfinished, to.id)].find((id) => layout.boxOf(id)) ?? to.id);
      if (area) return look(goTo(area, to.at, size, paperOf(layout)));
    }
    // Everything was taken out of it. There is nothing to see from far away, and the first card may be anywhere.
    if (layout.boxes.length <= 2 && before.layout.boxes.length > 2 && (far || !isSeen(camera.get(), layout.boxes[0], size))) {
      setFar(null);
      seenWhole.current = null;
      return look(firstView(paperOf(layout), size, true));
    }
    let next = camera.get();
    // The map came or went. With the zoom the steps go to the middle of what is left; else they stay under the pointer.
    if (before.size !== size && before.size.h === size.h && Math.abs(before.size.w - size.w) === MAP && before.isFarAway !== isFarAway) next = resized(next, { ...before.size, left: 0 }, { ...size, left: 0 }, paperOf(layout), null, false);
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
    // Whoever is writing on a card still sees it. The note at the top says what has happened.
    const isWrong = wrong !== null && wrong !== before.wrong && !isWriting ? areaOf(layout, wrong) : null;
    if (isWrong) next = bringAllIn(next, isWrong, size, paperOf(layout));
    else if (write) next = roomBelow(readable(next, size), write, size, paperOf(layout));
    else if (isBack) {
      const paper = paperOf(layout);
      const area = [...(target !== null && (back.length === 0 || back.includes(target)) ? [target] : []), ...back].map((id) => areaOf(layout, id)).find((one) => one !== null);
      next = withoutHole(next, paper, size);
      if (area) next = bringIn(next, area, size, paper);
    } else if (target !== null && (chosen !== before.chosen || (typingAt && typingAt !== before.typingAt))) {
      const area = areaOf(layout, target);
      // On a short card nobody can type.
      if (typingAt && typingAt !== before.typingAt) next = readable(next, size, area);
      if (area && (seen.current !== chosen || next.zoom !== camera.get().zoom)) next = bringIn(next, chosen.length > 1 ? { ...area, h: area.h + underBar(size.w) / next.zoom } : area, size, paperOf(layout));
      // Whoever chooses a step that is elsewhere looks there from now on.
      if (chosen !== before.chosen && !isSameView(next, camera.get())) walk.current.went++;
    }
    look(next, before.layout !== layout || next !== camera.get());
  }, [layout, size, part.id, chosen, cursor, back, adding, typingAt, wrong, view, camera, look, far]);
  // One writes on the canvas, so it comes back for that.
  useLayoutEffect(() => {
    if (adding || typingAt) setFar(null);
  }, [adding, typingAt]);

  /* ---------------------------------------------------- what is drawn */

  const { drag, dragging, ghosts, grip } = useCanvasDrag({
    editor, view: tree, camera, layout, size, locked,
    look: (next) => {
      wentOn();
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
    if (event.buttons !== 0 || far) return setPointed(null);
    // The condition of a way belongs to its block.
    const way = wayAt(event.target);
    const owner = way === null ? undefined : layout?.boxes.find((box) => box.kind === "way" && box.id === way);
    const id = stepAt(event.target) ?? (owner?.kind === "way" ? owner.step?.id : undefined);
    const next = id === undefined ? null : { id, word: valueAt(event.target, id) };
    if (!isSamePlace(next, pointed)) setPointed(next);
  };
  const shown = useMemo(() => {
    if (!layout) return null;
    const near = boxesIn(layout, band.top, band.bottom);
    if (!isWriting) return near;
    // The card one writes on stays, however far one looks away: else its field is gone, and the keys with it.
    const nearby = new Set(near.boxes);
    return { ...near, boxes: layout.boxes.filter((box) => nearby.has(box) || isWritten(box, typingAt?.step ?? null)) };
  }, [layout, band, isWriting, typingAt]);
  /** Somebody looked away from the card, and types on. */
  const onInput = () => {
    const box = layout?.boxes.find((one) => isWritten(one, typingAt?.step ?? null));
    const area = box && layout && (box.kind === "write" || !typingAt ? box : areaOf(layout, typingAt.step));
    if (area && layout && size && !isSeen(camera.get(), area, size)) look(bringIn(camera.get(), area, size, paperOf(layout)));
  };

  const hold = useCallback((id: string) => void (held.current = id), []);
  const openMenu = useCallback((id: string, button: Element) => {
    if (!editor.get().chosen.includes(id)) editor.choose(id);
    const { left, bottom } = button.getBoundingClientRect();
    menuAt.current(left, bottom + 4, "step");
  }, [editor]);
  const desk = useMemo<Desk | null>(() => measure && { editor, measure, hold, openMenu, onAll: offers?.onAll }, [editor, measure, hold, openMenu, offers]);

  /* ------------------------------------------------------ what one does */

  const focusCanvas = () => tree.current?.focus({ preventScroll: true });
  /** Back from the picture of the whole part to where one was. */
  const goBack = ({ camera, paper, top, size: window }: Back) => {
    const { layout, size } = now.current;
    setFar(null);
    seenWhole.current = null;
    const area = layout && top && areaOf(layout, top.id);
    // The step list may have come meanwhile, or gone.
    const was = size ? resized(camera, window, size, paper, null, false) : camera;
    if (layout && layout.width === paper.w && layout.height === paper.h) look(was);
    // A block was opened there, or a step deleted: then what stood highest stands there again.
    else if (layout && area) look({ ...was, x: was.x + ((paper.w - layout.width) / 2) * was.zoom, y: top.at - area.y * was.zoom });
    // A section that was pressed with the keys had them, and is gone.
    focusCanvas();
  };
  const isSeenWhole = () => seenWhole.current !== null && isSameView(camera.get(), seenWhole.current.at);
  /** True when it needs its own picture. Pressed again it leads back. */
  const seeAll = (): boolean => {
    const { layout } = now.current;
    if (!layout || !size) return false;
    const back = far ?? (isSeenWhole() ? seenWhole.current : null);
    if (back) {
      goBack(back);
      return false;
    }
    // What one was writing has no place in the picture. It is taken, or kept for when one comes back to it.
    editor.putAside();
    // A press on the button has the keys now, and Escape is one of the canvas.
    focusCanvas();
    const paper = paperOf(layout);
    const was = camera.get();
    const top = topMost(layout, was, size);
    const from: Back = { camera: was, paper, size, top: top === null ? null : { id: top, at: areaOf(layout, top)!.y * was.zoom + was.y } };
    const all = wholeView(paper, size);
    if (!all) {
      setFar(from);
      return true;
    }
    look(all);
    seenWhole.current = { ...from, at: camera.get(), chosen: editor.get().chosen };
    return false;
  };
  const zoomTo = (to: 1 | -1 | "full" | "fit"): boolean => {
    const { layout, size } = now.current;
    if (!layout || !size) return false;
    wentOn();
    if (to === "fit") return seeAll();
    if (far) {
      goBack(far);
      if (to !== "full") return false;
    }
    const old = camera.get();
    if (to === -1 && isWriting && old.zoom <= READABLE + 0.001) editor.say("Smaller than 70% nobody can write on a card. Finish the value first.");
    // The chosen step stays where it is, when it can be seen.
    const id = chosen.at(-1);
    const area = id === undefined ? null : areaOf(layout, id);
    const [x, y] = area && isSeen(old, area, size) ? [(area.x + area.w / 2) * old.zoom + old.x, (area.y + Math.min(area.h, 60) / 2) * old.zoom + old.y] : [size.w / 2, size.h / 2];
    const next = zoomAt(old, to === "full" ? 1 : nextZoom(old.zoom, to), x, y);
    // Who stands at the top of the steps still stands there, without half a window of nothing above them.
    const paper = paperOf(layout);
    look(isSameView(old, withoutHole(old, paper, size, note)) ? withoutHole(next, paper, size, note) : next);
    return false;
  };

  const zoomByKey = (to: 1 | -1 | "full" | "fit") => {
    onTold?.(zoomTo(to) ? `All ${countSteps(part)} steps. Escape leads back` : `${Math.round(camera.get().zoom * 100)}%`);
  };
  /** From the picture of the whole part to a place on the canvas. */
  const goFrom = (id: string | null, at: number) => {
    wanted.current = { id, at };
    wentOn();
    seenWhole.current = null;
    setFar(null);
    focusCanvas();
  };

  const run = (command: CommandId): void => {
    if (!layout || !size) return;
    const [id = null] = chosen;
    const last = chosen.at(-1) ?? null;
    const step = last === null ? null : findStep(script, last);
    // From far away one goes to the step first. Only then there is something to write in, and something to see.
    if (far && last !== null && (command === "edit" || command === "chosen")) return goFrom(last, 0.3);
    const open = (above: boolean) => {
      const place = placeBeside(layout, { script, unfinished, folds }, part, above ? id : last, above);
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
        return void (own && goToPart(editor, own.id));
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
        const chosenThere = far ? root.current?.querySelector(`.wf-far #${CSS.escape(itemId(last ?? ""))}`)?.getBoundingClientRect() : null;
        if (chosenThere) return menuAt.current(chosenThere.left + 20, chosenThere.bottom + 4, command === "putInto" ? "put" : "step");
        return menuAt.current(size.left + (area ? area.x * zoom + x + 40 : 40), tree.current!.getBoundingClientRect().top + (area ? area.y * zoom + y + 30 : 40), !area ? "canvas" : command === "putInto" ? "put" : "step");
      }
      case "chosen": {
        const area = last === null ? null : areaOf(layout, last);
        if (!area) return;
        wentOn();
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
  const leads = useRef({ back: (): boolean => false, show: (_id: string): void => undefined });
  leads.current = {
    back() {
      const from = far ?? (isSeenWhole() && seenWhole.current!.chosen === chosen ? seenWhole.current : null);
      if (from) goBack(from);
      return from !== null;
    },
    show(id) {
      if (far) goFrom(id, 0.3);
    },
  };
  useImperativeHandle(controls, () => ({ desk: () => menuDesk.current(), back: () => leads.current.back(), show: (id) => leads.current.show(id) }), []);
  const menuAt = useRef((_x: number, _y: number, _of: "step" | "put" | "canvas" | { way: string; of: string } | { name: ValueAt }): void => undefined);
  menuAt.current = (x, y, of) => {
    const desk = menuDesk.current();
    const items = of === "step" ? stepMenu(desk) : of === "put" ? putMenu(desk) : of === "canvas" ? canvasMenu(desk) : "name" in of ? nameMenu(desk, of.name) : wayMenu(desk, of.way, of.of);
    if (items.length > 0) setMenu({ x, y, items });
  };

  const underBox = (layout: Layout, box: Area, more: boolean): string[] => {
    const { x, y, zoom } = camera.get();
    const seenAs = (one: Box): Area => ((one.kind === "card" || one.kind === "folded") && one.step && measure ? shortArea(layout, one, shortWords(one.step, ctx).text, zoom, measure) : one);
    const ids = stepsInBox(layout, { x: (box.x - x) / zoom, y: (box.y - y) / zoom, w: box.w / zoom, h: box.h / zoom }, isShort ? seenAs : undefined);
    return more ? [...chosen, ...ids.filter((id) => !chosen.includes(id))] : ids;
  };
  const moving = useMoving(tree, camera, (next) => {
    wentOn();
    look(layout && size ? noFurther(camera.get(), next, paperOf(layout), size, note) : next);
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
    if (far) return;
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
    if (far || moving.wasDrag() || drag.wasDrag() || locked) return;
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
    if (event.nativeEvent.isComposing) return;
    // The way back comes before everything else that Escape does. In the picture of the whole part a section may have the keys.
    const isBack = stepKeyOf(event) === "none" && (far !== null || !isWriting);
    const from = !isBack ? null : far ?? (event.target === tree.current && isSeenWhole() && seenWhole.current!.chosen === chosen ? seenWhole.current : null);
    if (from) {
      event.preventDefault();
      goBack(from);
      return onTold?.(`${Math.round(camera.get().zoom * 100)}%`);
    }
    if (event.target !== tree.current) return;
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
  const wasWriting = useRef(false);
  const goesTo = useRef<EventTarget | null>(null);
  useEffect(() => {
    const isNowhere = document.activeElement === null || document.activeElement === document.body;
    if (wasWriting.current && !isWriting && isNowhere && goesTo.current === null) focusCanvas();
    wasWriting.current = isWriting;
  }, [isWriting]);

  const several = lit.length > 1 && boxed === null;
  const isRunning = useEditorValue(editor, (state) => state.running);
  const canAdd = !locked && !isRunning && !several && boxed === null;
  const isLit = (id: string) => (boxed ?? lit).includes(id);
  const isOnly = (id: string) => !several && !locked && !isRunning && !dragging && chosen[0] === id;
  const signs = useSigns(editor);
  const lineOf = useMemo(() => new Map(shown?.lines.flatMap((line) => (line.gap === null ? [] : [[layout!.gaps[line.gap], line.arrow] as const]))), [shown, layout]);
  const active = far ? (cursor === null ? undefined : itemId(cursor)) : cursor !== null && shown?.boxes.some((box) => box.id === cursor || (box.kind === "set" && box.rows.some((row) => row.id === cursor))) ? itemId(cursor) : undefined;

  const failure = (id: string, isFolded = false): Failure => ({ failed: runMarks?.step === id ? runMarks.words : "", inside: runMarks?.around.has(id) ?? false, ...signs(id, isFolded) });
  /** What is to be seen of a step besides its box: the same on a card and on a short one. */
  const stateOf = (box: Box, row?: SetBox["rows"][number]): ShortState => {
    const { id } = row ?? box;
    const fail = failure(id, box.kind === "folded");
    return { chosen: isLit(id), alone: isOnly(id), marked: lights(id), ghost: ghosts.has(id), label: row ? labelOfStep(row.step, ctx) : labelOfBox(box, ctx, part), aloud: readAloud(box, ctx, part, marks(id), row, fail), ...fail };
  };
  const piece = (box: Box) => {
    const key = `${box.kind} ${box.id}`;
    const common = () => stateOf(box);
    switch (box.kind) {
      case "card": return <Card key={key} box={box} {...common()} />;
      case "frame": return <FrameHead key={key} box={box} {...common()} />;
      case "folded": return box.way ? <FoldedWay key={key} box={box} {...failure(box.id, true)} /> : <Folded key={key} box={box} {...common()} />;
      case "set": return (
        <SetCard key={key} box={box} rows={box.rows.map((row) => stateOf(box, row))} />
      );
      case "way": return <Way key={key} box={box} alone={box.step !== null && isOnly(box.step.id)} marked={box.step ? lights(box.step.id) : NONE} />;
      case "foot": return <Foot key={key} box={box} />;
      case "section": return <Section key={key} box={box} chosen={isLit(box.id)} aloud={readAloud(box, ctx, part, NONE)} />;
      case "add": return <Add key={key} box={box} />;
      case "write": return <WriteCard key={key} box={box} />;
      case "more": return <MoreWays key={key} box={box} />;
    }
  };

  const search = useHits(found);
  const farWindow = useMemo(() => whole && { ...whole, h: whole.h - note }, [whole, note]);
  const toDo = useMemo(() => (isMapped ? mapToDo(layout!) : NOTHING), [isMapped, layout]);
  /** Where a step can be seen on the canvas: itself, or the folded block it is in. */
  const seenAt = (id: string): string[] => (layout?.boxOf(id) ? [id] : aroundIt(script, unfinished, id).filter((up) => layout?.boxOf(up)).slice(0, 1));
  const foundAt = useMemo(() => (isMapped && search ? [...new Set([...search.uses.keys()].flatMap(seenAt))] : NOTHING), [isMapped, search, layout]);
  const farBoxMeant = ({ section, goesOn, first }: FarBox) => goFrom(section.id !== null && !goesOn ? section.id : goesOn ? first : null, 0.04);

  const wrongArea = layout && wrong !== null ? areaOf(layout, wrong) : null;
  const wrongPlace: WrongPlaceProps | null = !wrongArea || !lock ? null : {
    area: wrongArea, isBlock: layout!.boxOf(wrong!)?.kind === "frame", hasFoot: layout!.boxes.some((box) => box.kind === "foot" && box.id === wrong), seen: size!.w - 20, problem: lock,
  };
  const name = part.kind === "main" ? given.title || "Workflow" : partLabel(part);
  /** The steps for which the map has a sign. */
  const signed = useMemo(() => {
    const ids = isMapped ? layout!.boxes.flatMap((box) => (box.kind === "set" ? box.rows.map((row) => row.id) : box.kind === "card" || box.kind === "frame" || box.kind === "folded" ? [box.id] : [])) : NOTHING;
    const isFolded = (id: string) => layout!.boxOf(id)?.kind === "folded";
    const all = ids.map((id) => ({ id, ...signs(id, isFolded(id)) }));
    return { news: all.filter((one) => one.news).map((one) => one.id), unsaved: all.filter((one) => one.unsaved !== "").map((one) => one.id) };
  }, [isMapped, layout, signs]);
  return (
    <div
      ref={root} onInput={onInput} onFocusCapture={() => void (goesTo.current = null)} onBlurCapture={(event) => void (goesTo.current = event.relatedTarget)}
      className={["wf-canvas", locked && "wf-canvas--locked", moving.space && "wf-canvas--space", moving.moving && "wf-canvas--moving", dragging && "wf-canvas--dragging", far ? "wf-canvas--far" : isShort && "wf-canvas--short", isMapped && !far && "wf-canvas--map"].filter(Boolean).join(" ")}
    >
      <div className="wf-canvas__dots" aria-hidden="true" />
      <div
        ref={tree} className="wf-canvas__view" tabIndex={0} role="tree" aria-label={`Steps of ${name}`} aria-multiselectable="true" aria-activedescendant={active}
        onMouseDown={onMouseDown} onClick={onClick} onContextMenu={onContextMenu} onKeyDown={onKeyDown} onKeyUp={onKeyUp} onBlur={onBlur} onMouseOver={point} onMouseLeave={() => setPointed(null)} {...moving.handlers} onPointerDown={onPointerDown}
      >
        {desk && far && whole && (
          <DeskContext value={desk}>
            <Far
              ctx={ctx} part={part} name={name} unfinished={unfinished} window={farWindow!} chosen={lit} hits={search} fixes={fixes} failed={runMarks?.step ?? null} signs={signs} locked={locked} wrong={wrong}
              onStep={(id) => {
                if (!locked) editor.choose(id);
                goFrom(id, 0.3);
              }}
              onSection={farBoxMeant} onChoose={(id, how) => editor.choose(id, how)} onLarger={() => goBack(far)}
              onMenu={(event, id) => {
                if (locked) return;
                if (id !== null && !chosen.includes(id)) editor.choose(id);
                menuAt.current(event.clientX, event.clientY, id === null ? "canvas" : "step");
              }}
            />
          </DeskContext>
        )}
        {desk && !far && layout && shown && (
          <DeskContext value={desk}>
            {isShort && <div className="wf-canvas__flat"><ShortFrames boxes={shown.boxes} camera={camera} isLit={isLit} /></div>}
            <div className="wf-canvas__pan">
              {!isShort && shown.boxes.map((box) => box.kind === "frame" && <Frame key={box.id} box={box} chosen={isLit(box.id)} failed={failure(box.id).failed} ghost={ghosts.has(box.id)} />)}
              {dragging && <DropWay drag={drag} layout={layout} ctx={ctx} />}
              <LinesBetween lines={shown.lines} />
              {shown.gaps.map((gap) => !gap.row && (
                <Gap key={`${gap.list} ${gap.at} ${gap.before ?? ""}`} gap={gap} arrow={lineOf.get(gap) ?? null} open={canAdd} near={!isShort && !several && chosen.length === 1 && (gap.above === chosen[0] || gap.below === chosen[0]) && !adding && !typingAt} />
              ))}
              {!isShort && shown.boxes.map(piece)}
              {!isShort && search && <HitMarks boxes={shown.boxes} hits={search} />}
              {/* Among the steps, so that the mark of a change on the edge of a card stays above the red line. */}
              {!isShort && wrongPlace && <WrongPlace {...wrongPlace} />}
            </div>
            {isShort && <div className="wf-canvas__flat"><Short boxes={shown.boxes} layout={layout} ctx={ctx} part={part} unfinished={unfinished} camera={camera} hits={search} stateOf={stateOf} failureOf={failure} /></div>}
            <div className="wf-canvas__pan">
              {dragging && <DropBar drag={drag} ctx={ctx} camera={camera} />}
            </div>
            {runDesk && (
              <div className="wf-canvas__pan">
                <Running run={runDesk} layout={layout} script={script} walk={walk} seenAt={seenAt} onSight={(area) => !isWriting && !dragging && size && look(bringIn(camera.get(), area, size, paperOf(layout)))} />
              </div>
            )}
            {isShort && wrongPlace && <div className="wf-canvas__flat"><ShortWrong {...wrongPlace} camera={camera} /></div>}
          </DeskContext>
        )}
        {moving.box && <div className="wf-canvas__box" style={{ left: moving.box.x, top: moving.box.y, width: moving.box.w, height: moving.box.h }} />}
      </div>
      {desk && !far && layout && size && (
        <DeskContext value={desk}>
          <div className="wf-canvas__over">
            {under && <Under layout={layout} camera={camera}>{under}</Under>}
            <Over layout={layout} ctx={ctx} camera={camera} window={size} />
          </div>
        </DeskContext>
      )}
      {desk && layout && dragging && <DeskContext value={desk}><DragOver drag={drag} grip={grip.current} layout={layout} ctx={ctx} unfinished={unfinished} camera={camera} /></DeskContext>}
      {isMapped && !far && size && (
        <MapStrip
          layout={layout!} camera={camera} window={size} chosen={lit.flatMap(seenAt)} hits={foundAt} toDo={toDo}
          bad={[...signed.unsaved, ...[runMarks?.step, wrong].flatMap((id) => (id ? seenAt(id) : []))]} news={signed.news}
          onGo={(next) => {
            wentOn();
            // The first and the last step are the ends of the map, and it leads no further.
            look(withoutHole(next, paperOf(layout!), size, note));
          }}
        />
      )}
      <ZoomBar camera={camera} far={far !== null} beside={isMapped && !far} onZoom={(to) => {
          zoomTo(to);
          // Pressed before anything else was: then nothing has the keys yet.
          if (document.activeElement === null || document.activeElement === document.body) focusCanvas();
        }}
      />
      {several && !adding && <SeveralBar desk={menuDesk.current()} canvas={() => tree.current} />}
      <Menu state={menu} onClose={() => setMenu(null)} returnFocusTo={tree.current} />
    </div>
  );
}

/** Where one was before one looked at all of it. `paper`: how large the canvas was then. */
interface Back {
  camera: Camera;
  paper: Size;
  size: Window;
  /** What stood highest in the window, and how far down. */
  top: { id: string; at: number } | null;
}

/** Larger, when the words of a card can not be read, with this area staying where it is. */
function readable(camera: Camera, size: Size, area?: Area | null): Camera {
  if (camera.zoom >= READABLE - 0.001) return camera;
  const at = area && isSeen(camera, area, size) ? { x: (area.x + area.w / 2) * camera.zoom + camera.x, y: area.y * camera.zoom + camera.y } : { x: size.w / 2, y: size.h / 2 };
  return zoomAt(camera, 1, at.x, at.y);
}

/** Whether it holds a field: the card for a new step, or what belongs to the step with this id. */
const isWritten = (box: Box, step: string | null): boolean =>
  box.kind === "write" || (step !== null && (box.id === step || (box.kind === "set" && box.rows.some((row) => row.id === step)) || (box.kind === "way" && box.step?.id === step)));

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
