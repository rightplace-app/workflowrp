/**
 * Where one looks: how far the canvas is moved and how large it is drawn. Only numbers, so that every
 * rule about it can be tested without a page.
 *
 * A point of the canvas is on the screen at `point * zoom + x`, counted from the canvas's corner.
 */
export interface Camera { x: number; y: number; zoom: number }
export interface Size { w: number; h: number }
export interface Area { x: number; y: number; w: number; h: number }

export const SMALLEST = 0.4;
export const LARGEST = 1.5;
/** Below this the words of a card can not be read. There the canvas draws short cards, with the text at its normal size. */
export const READABLE = 0.7;
/** The steps of the buttons "-" and "+". */
const STEPS = [0.4, 0.5, 0.6, 0.7, 0.85, 1, 1.25, 1.5];

/** Free around what is brought into sight. Below there is the zoom row. */
const EDGE = { top: 40, bottom: 50, side: 10 };

const between = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** Larger or smaller, with the point under the pointer staying where it is. */
export function zoomAt(camera: Camera, zoom: number, x: number, y: number): Camera {
  const next = between(zoom, SMALLEST, LARGEST);
  const by = next / camera.zoom;
  return { zoom: next, x: x - (x - camera.x) * by, y: y - (y - camera.y) * by };
}

export const nextZoom = (zoom: number, by: 1 | -1): number =>
  by > 0 ? (STEPS.find((step) => step > zoom + 0.01) ?? LARGEST) : (STEPS.findLast((step) => step < zoom - 0.01) ?? SMALLEST);

/** How a part is seen first: at its normal size, its first card 40 below the edge, its column in the middle. A workflow with nothing in it begins lower: there is only this to see. */
export const firstView = (paper: Size, window: Size, isBlank = false): Camera => ({ zoom: 1, x: Math.round((window.w - paper.w) / 2), y: isBlank ? Math.max(40, Math.round(window.h * 0.1)) : 40 });

/** All of it, as large as it fits. `null` when nobody could read it any more: then the canvas shows another picture of it. */
export function wholeView(paper: Size, window: Size): Camera | null {
  const zoom = Math.min((window.h - 60) / paper.h, (window.w - 40) / paper.w, 1);
  if (zoom < READABLE) return null;
  const y = (window.h - paper.h * zoom) / 2;
  return { zoom, x: Math.round((window.w - paper.w * zoom) / 2), y: Math.round(Math.max(24, y)) };
}

/**
 * Where one looked the last time, in a window that may have another width now. Steps that would have room
 * and still be cut off at a side go to the middle.
 */
export function keptView(kept: Camera, paper: Size, window: Size): Camera {
  const width = paper.w * kept.zoom;
  const isCut = width <= window.w && (kept.x < 0 || kept.x + width > window.w);
  return isCut ? { ...kept, x: Math.round((window.w - width) / 2) } : kept;
}

/** One goes to a place: at the normal size, so far from the top of the window (0 to 1), its column in the middle where it can be seen there. */
export function goTo(area: Area, at: number, window: Size, paper: Size): Camera {
  const middle = { zoom: 1, x: Math.round((window.w - paper.w) / 2), y: Math.round(window.h * at - area.y) };
  return { ...middle, x: bringIn(middle, area, window, paper).x };
}

/**
 * Moves only as far as needed until this is in sight. Something very high, such as an open block, is in
 * sight with its head and half a window of what follows. When it has to move sideways, the steps go back to
 * the middle of the window, if this is in sight there.
 */
export function bringIn(camera: Camera, { x, y, w, h }: Area, window: Size, paper: Size): Camera {
  const { zoom } = camera;
  const [left, top] = [x * zoom + camera.x, y * zoom + camera.y];
  const high = Math.min(h * zoom, window.h / 2);
  const low = Math.max(EDGE.top, window.h - EDGE.bottom - high);
  const far = Math.max(EDGE.side, window.w - EDGE.side - w * zoom);
  const isIn = (at: number): boolean => at === between(at, EDGE.side, far);
  const middle = Math.round((window.w - paper.w * zoom) / 2);
  return { zoom, x: isIn(left) ? camera.x : isIn(x * zoom + middle) ? middle : camera.x + between(left, EDGE.side, far) - left, y: camera.y + between(top, EDGE.top, low) - top };
}

/**
 * The step list or the panel came or went, and the window is another one. Steps that stood in the middle
 * stand in the middle of the new window. Only what was just pressed (`pressed`) does not move away under
 * the pointer, and what somebody has moved to the side stays where it is on the screen. `chosen`: what has
 * to be in sight afterwards, as it was before.
 */
export function resized(camera: Camera, from: Size & { left: number }, to: Size & { left: number }, paper: Size, chosen: Area | null, pressed: boolean): Camera {
  const { zoom } = camera;
  const middleOf = (window: Size): number => (window.w - paper.w * zoom) / 2;
  const isSeenNow = chosen !== null && isSeen(camera, chosen, from);
  const wasMiddle = Math.abs(camera.x - middleOf(from)) <= 2;
  const next = { ...camera, x: wasMiddle && !(isSeenNow && pressed) ? middleOf(to) : camera.x + from.left - to.left };
  return isSeenNow ? { ...next, x: bringIn(next, chosen, to, paper).x } : next;
}

/** Whether any of it can be seen. */
export function isSeen({ x, y, zoom }: Camera, area: Area, window: Size): boolean {
  return area.x * zoom + x < window.w && (area.x + area.w) * zoom + x > 0 && area.y * zoom + y < window.h && (area.y + area.h) * zoom + y > 0;
}

/** The canvas can not be lost: a piece of it always stays in the window. */
export function keepNear(camera: Camera, paper: Size, window: Size): Camera {
  const { zoom } = camera;
  const piece = 60;
  return { zoom, x: between(camera.x, piece - paper.w * zoom, window.w - piece), y: between(camera.y, piece - paper.h * zoom, window.h - piece) };
}

/** No more empty canvas above the first card and below the last step than one has at the beginning. `note`: so much is covered at the top. */
export function withoutHole(camera: Camera, paper: Size, window: Size, note = 0): Camera {
  const top = EDGE.top + note;
  const end = window.h - EDGE.bottom - paper.h * camera.zoom;
  return { ...camera, y: between(camera.y, Math.min(top, end), Math.max(top, end)) };
}

/** The wheel and the hand lead no further than that either. What stood in the empty canvas before, because one had gone there, does not jump back: it only gets no worse. */
export function noFurther(from: Camera, to: Camera, paper: Size, window: Size, note = 0): Camera {
  const { y } = withoutHole(to, paper, window, note);
  return { ...to, y: to.zoom !== from.zoom ? to.y : y > to.y ? Math.max(to.y, Math.min(from.y, y)) : Math.min(to.y, Math.max(from.y, y)) };
}

/** While one writes on a card, the cards can be read: the canvas gets smaller only as far as that, with the same point staying where it is. */
export function stillReadable(from: Camera, to: Camera): Camera {
  if (to.zoom >= READABLE - 0.001) return to;
  if (from.zoom <= READABLE + 0.001) return { ...from, zoom: READABLE };
  const by = to.zoom / from.zoom;
  return zoomAt(from, READABLE, (to.x - from.x * by) / (1 - by), (to.y - from.y * by) / (1 - by));
}

/**
 * The heights between which things are drawn: what is in sight and some more, in large steps. So moving
 * the canvas draws something new only now and then, and never something that is drawn already.
 */
export function bandOf({ y, zoom }: Camera, window: Size): { top: number; bottom: number } {
  const step = 400;
  const more = 300;
  return { top: Math.floor((-y / zoom - more) / step) * step, bottom: Math.ceil(((window.h - y) / zoom + more) / step) * step };
}
