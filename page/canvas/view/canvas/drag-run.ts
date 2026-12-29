/**
 * One drag, from the press to the drop. It knows nothing of React and of what is drawn: the canvas and the
 * step list tell it what was taken up and which place lies where, and hear of every change.
 *
 * Nothing is written before the drop. Until then all can go back to what it was: the blocks that were opened on
 * the way fold again, and one looks at the same place as before. None of it waits for a picture of the
 * page (`requestAnimationFrame`), only the moving along near an edge does.
 */
import type { Place, Script } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { Unfinished } from "../../state/types.ts";
import { aroundList, askModel, besideIt, loadOf, noticeOf, quickVerdict, REST, STILL, STILL_TOUCH } from "./drag.ts";
import type { Load, Verdict } from "./drag.ts";
import { isMac } from "./keys.ts";
import { placeOf } from "./places.ts";

/** What the canvas and the step list know, each in its own way. */
export interface Ground<P extends Place> {
  editor: CanvasEditor;
  /** The element that hears the pointer. */
  element(): HTMLElement | null;
  /** What this press would take up; nothing for a field, a button, a heading. */
  pick(event: PointerEvent): readonly string[] | null;
  /** The place that is meant, also when nothing can be put there. */
  find(load: Load, at: Point, began: Point): P | null;
  /** The folded block or way under the pointer. */
  folded(load: Load, at: Point): string | null;
  /** This stays where it is on the screen when a block opens. */
  hold(id: string): void;
  /** How fast to move along near an edge, in pixels a second. */
  speed(at: Point, began: Point): { x: number; y: number };
  /** Moves what one sees by so many pixels. */
  along(dx: number, dy: number): void;
  /** Where one looks now, as something that brings one back there. */
  look(): () => void;
  /** It stands at its new place. The first of these that is in sight should stay where it is on the screen. */
  dropped(beside: readonly string[]): void;
}

/** A place on the screen. */
export interface Point { x: number; y: number }

export interface Dragged<P extends Place> {
  load: Load;
  /** Where it would go. `null` while there is no place near, or none that would take it. */
  place: P | null;
  /** With Option the steps stay, and a copy goes. */
  copies: boolean;
}

export interface Drag<P extends Place> {
  get(): Dragged<P> | null;
  subscribe(listener: () => void): () => void;
  /** Hears every move of the pointer. What follows it changes one style, and nothing is drawn again. */
  onMove(listener: () => void): () => void;
  /** Where the pointer is. */
  pointer(): Point | null;
  down(event: PointerEvent): void;
  /** The press that ends now was a drag, so it is no press. */
  wasDrag(): boolean;
  /** What lies under the pointer has changed: the place is looked for again. */
  again(): void;
  /** The canvas goes away. */
  stop(): void;
}

/** So long a script is that the model takes more than a moment to answer. Then it is only asked when the pointer rests at a place. */
const LONG = 24_000;
const PAUSE = 200;

interface Press { id: number; began: Point; at: Point; picked: readonly string[]; limit: number }
interface Now<P extends Place> {
  shown: Dragged<P>;
  /** What is meant, also when it is not shown because nothing can be put there. */
  meant: P | null;
  /** The script the drag knows. */
  script: Script;
  unfinished: readonly Unfinished[];
  /** Blocks that were opened on the way. */
  opened: string[];
  said: string;
  back(): void;
}

export function createDrag<P extends Place>(ground: () => Ground<P>): Drag<P> {
  const listeners = new Set<() => void>();
  const followers = new Set<() => void>();
  let press: Press | null = null;
  let now: Now<P> | null = null;
  let dragged = false;

  const tell = (all: ReadonlySet<() => void>): void => {
    for (const one of [...all]) one();
  };

  /* ---------------------------------------------- whether it may go there */

  let known = new Map<string, Verdict>();
  let asking: { key: string; timer: number } | null = null;
  const stopAsking = (): void => {
    if (asking) window.clearTimeout(asking.timer);
    asking = null;
  };

  /** What is known of this place by now. In a long script the model is asked a moment later, and until then it counts as good. */
  const verdictOf = ({ script, unfinished, shown: { load } }: Now<P>, place: P, copies: boolean): Verdict => {
    const key = keyOf(place, copies);
    if (asking?.key !== key) stopAsking();
    const before = known.get(key);
    if (before) return before;
    const quick = quickVerdict(script, unfinished, load, place, copies);
    const ask = (): Verdict => {
      const said = askModel(script, unfinished, load, place, copies);
      known.set(key, said);
      return said;
    };
    if (quick !== null) {
      known.set(key, quick);
      return quick;
    }
    if (script.text.length < LONG) return ask();
    asking ??= {
      key, timer: window.setTimeout(() => {
        asking = null;
        if (ask() !== "ok") find();
      }, PAUSE),
    };
    return "ok";
  };

  /* --------------------------------------------------------- the pointer */

  let resting: { id: string; timer: number } | null = null;
  const stopResting = (): void => {
    if (resting) window.clearTimeout(resting.timer);
    resting = null;
  };
  /** A folded block under the pointer opens, when one stays there for a moment. */
  const rest = (load: Load, at: Point): void => {
    const id = ground().folded(load, at);
    if (id === (resting?.id ?? null)) return;
    stopResting();
    if (id === null) return;
    resting = {
      id, timer: window.setTimeout(() => {
        resting = null;
        if (!now) return;
        now.opened.push(id);
        ground().hold(id);
        ground().editor.unfold(id);
      }, REST),
    };
  };

  const find = (copies = now?.shown.copies ?? false): void => {
    if (!now || !press) return;
    const { load } = now.shown;
    const meant = ground().find(load, press.at, press.began);
    now.meant = meant;
    const place = meant && verdictOf(now, meant, copies) === "ok" ? meant : null;
    const old = now.shown;
    if (old.copies === copies && isSame(old.place, place)) return;
    now.shown = { load, place, copies };
    tell(listeners);
  };

  let frame = 0;
  let last = 0;
  /** Near an edge the canvas moves along, as long as the pointer stays there. */
  const along = (): void => {
    if (frame !== 0 || !now) return;
    const step = (time: number): void => {
      frame = 0;
      if (!now || !press) return;
      const { x, y } = ground().speed(press.at, press.began);
      if (x === 0 && y === 0) return void (last = 0);
      const passed = last === 0 ? 0 : Math.min(time - last, 50) / 1000;
      last = time;
      if (passed > 0) ground().along(x * passed, y * passed);
      frame = requestAnimationFrame(step);
    };
    const { x, y } = press ? ground().speed(press.at, press.began) : { x: 0, y: 0 };
    if (x !== 0 || y !== 0) frame = requestAnimationFrame(step);
  };

  const start = (event: PointerEvent): void => {
    const { editor, element, look } = ground();
    if (!press) return;
    dragged = true;
    // The click that ends it comes together with the end of the press. A later one, from a key on a button, is a click again.
    window.addEventListener("pointerup", () => window.setTimeout(() => (dragged = false)), { once: true, capture: true });
    const wasChosen = press.picked.every((id) => editor.get().chosen.includes(id));
    // What is typed is written first, as with every press elsewhere. An unfinished step can become a step by that.
    editor.leave();
    const { script, unfinished, chosen } = editor.get();
    const load = isLocked(script) ? null : loadOf(script, unfinished, wasChosen ? chosen : press.picked);
    if (!load) return done();
    try {
      element()?.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is gone already. The window hears of it all the same.
    }
    known = new Map();
    const said = noticeOf(editor.ctx(), unfinished, load);
    now = { shown: { load, place: null, copies: false }, meant: null, script, unfinished, opened: [], said, back: look() };
    editor.say(said);
    stopWatching = editor.subscribe(watch);
    tell(listeners);
  };

  const move = (event: PointerEvent): void => {
    if (!press || event.pointerId !== press.id) return;
    // Another button is pressed as well, or the button was let go outside of the window.
    if (event.buttons !== 1) return cancel();
    press.at = { x: event.clientX, y: event.clientY };
    if (!now) {
      if (Math.hypot(press.at.x - press.began.x, press.at.y - press.began.y) < press.limit) return;
      start(event);
      if (!now) return;
    }
    tell(followers);
    find(event.altKey);
    rest(now!.shown.load, press.at);
    along();
  };

  const up = (event: PointerEvent): void => {
    if (!press || event.pointerId !== press.id) return;
    if (!now) return done();
    press.at = { x: event.clientX, y: event.clientY };
    find(event.altKey);
    drop();
  };

  /* --------------------------------------------------------------- the end */

  let stopWatching: (() => void) | null = null;
  const done = (): void => {
    listen(false);
    stopAsking();
    stopResting();
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = last = 0;
    stopWatching?.();
    stopWatching = null;
    const id = press?.id;
    const element = ground().element();
    press = null;
    if (id !== undefined && element?.hasPointerCapture(id)) element.releasePointerCapture(id);
    if (!now) return;
    now = null;
    tell(listeners);
  };

  /** Folds what was opened on the way, but not what is around the place it went to. */
  const foldAgain = (opened: readonly string[], stays: readonly string[] = []): void => {
    const { editor } = ground();
    for (const id of [...opened].reverse()) if (!stays.includes(id)) editor.fold(id);
  };
  const hush = (said: string): void => {
    const { editor } = ground();
    if (editor.get().notice?.text === said) editor.hush();
  };

  /** All is as before. */
  const cancel = (): void => {
    const was = now;
    done();
    if (!was) return;
    foldAgain(was.opened);
    hush(was.said);
    was.back();
  };

  const drop = (): void => {
    const { meant, shown: { load, copies }, opened, said, back, script } = now!;
    const verdict = meant && verdictNow(meant, copies);
    // Nothing was shown there, so nothing happens. Only of steps that were to be moved the editor says why they can not be.
    if (!meant || verdict === "same" || (verdict === "no" && copies)) return cancel();
    const { editor, dropped } = ground();
    const place = placeOf(meant);
    const [stays, beside] = [aroundList(script, place.list), besideIt(script, load, place)];
    done();
    const isDone = copies ? editor.duplicate(load.ids, place) : editor.move(load.ids, place);
    foldAgain(opened, isDone ? stays : []);
    // When it was refused, the reason stands there now.
    hush(said);
    if (isDone) dropped(beside);
    else back();
  };
  const verdictNow = (place: P, copies: boolean): Verdict | null => now && (known.get(keyOf(place, copies)) ?? quickVerdict(now.script, now.unfinished, now.shown.load, place, copies));

  /** Somebody else changed the script. It goes on while the steps are still there, else it ends without a word. */
  const watch = (): void => {
    if (!now) return;
    const { script, unfinished } = ground().editor.get();
    if (script === now.script && unfinished === now.unfinished) return;
    const load = isLocked(script) ? null : loadOf(script, unfinished, now.shown.load.ids);
    if (!load) {
      const { opened, said } = now;
      done();
      foldAgain(opened);
      hush(said);
      return;
    }
    known = new Map();
    stopAsking();
    const said = noticeOf(ground().editor.ctx(), unfinished, load);
    now = { ...now, script, unfinished, said, shown: { ...now.shown, load, place: null } };
    // A change from elsewhere takes away what the footer said, and the step may have another number now.
    if (ground().editor.get().notice === null) ground().editor.say(said);
    tell(listeners);
  };

  /* -------------------------------------------------------- keys and window */

  const key = (event: KeyboardEvent): void => {
    if (!now || event.isComposing) return;
    // While something is held, a key means nothing else. It would do something to the chosen steps.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "Escape" && event.type === "keydown") return cancel();
    if (event.key === "Alt") find(event.type === "keydown");
  };
  const second = (event: PointerEvent): void => {
    if (press && event.pointerId !== press.id) cancel();
  };
  const still = (event: Event): void => {
    if (now) event.preventDefault();
  };
  const hidden = (): void => {
    if (document.hidden) cancel();
  };

  let isListening = false;
  /** The window hears it, not the card: the card may be drawn anew, or be out of sight by the time of the drop. */
  const listen = (on: boolean): void => {
    if (on === isListening) return;
    isListening = on;
    const set = on ? "addEventListener" : "removeEventListener";
    window[set]("pointermove", move as EventListener);
    window[set]("pointerup", up as EventListener);
    window[set]("pointercancel", cancel);
    window[set]("pointerdown", second as EventListener, true);
    window[set]("keydown", key as EventListener, true);
    window[set]("keyup", key as EventListener, true);
    window[set]("blur", cancel);
    // The page could begin to mark text or to drag a picture of its own.
    window[set]("dragstart", still, true);
    window[set]("selectstart", still, true);
    window[set]("contextmenu", still, true);
    document[set]("visibilitychange", hidden);
  };

  return {
    get: () => now?.shown ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onMove(listener) {
      followers.add(listener);
      return () => void followers.delete(listener);
    },
    pointer: () => press?.at ?? null,
    down(event) {
      dragged = false;
      // On a Mac Ctrl and a press is the right button.
      if (press || event.button !== 0 || !event.isPrimary || (isMac && event.ctrlKey)) return;
      const picked = ground().pick(event);
      if (!picked) return;
      const began = { x: event.clientX, y: event.clientY };
      press = { id: event.pointerId, began, at: began, picked, limit: event.pointerType === "touch" ? STILL_TOUCH : STILL };
      listen(true);
    },
    wasDrag: () => dragged,
    again() {
      if (!now) return;
      find();
      tell(followers);
    },
    stop() {
      const was = now;
      done();
      if (!was) return;
      foldAgain(was.opened);
      hush(was.said);
    },
  };
}

const keyOf = ({ list, at, before = "" }: Place, copies: boolean): string => `${list} ${at} ${before} ${copies}`;

const isLocked = (script: Script): boolean => script.problems.some((problem) => problem.locks);

const isSame = <P extends Place>(a: P | null, b: P | null): boolean => {
  if (a === null || b === null) return a === b;
  // It can be the same place and be drawn elsewhere, after a block was opened above it.
  return (Object.keys(b) as (keyof P)[]).every((name) => typeof b[name] === "object" || a[name] === b[name]);
};
