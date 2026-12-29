/** Which field is which. The one with the cursor, the one behind it, and the one a press was in. */
import type { CanvasEditor } from "../../state/editor.ts";
import type { EditorState, Typing, Unsaved, ValueAt } from "../../state/types.ts";
import { isSame } from "../../state/values.ts";

/**
 * A place for a value, or for the name of an entry of an object. The script has no place of its own for
 * such a name: what is typed is the object with the new name in it, and the field shows only the name.
 */
export interface Spot extends ValueAt { entry?: number }

export const entryOfSpot = (at: ValueAt): number | undefined => (at as Spot).entry;
export const isSpot = (a: ValueAt, b: ValueAt): boolean => isSame(a, b) && entryOfSpot(a) === entryOfSpot(b);

export const spotName = (at: ValueAt): string => JSON.stringify([at.step, at.key, at.path ?? [], entryOfSpot(at) ?? null]);
function spotFrom(name: string): Spot {
  const [step, key, path, entry] = JSON.parse(name) as [string, string, number[], number | null];
  return { step, key, ...(path.length > 0 ? { path } : {}), ...(entry === null ? {} : { entry }) };
}

export const typingAt = ({ typing }: Pick<EditorState, "typing">, at: ValueAt): Typing | null => (typing && isSpot(typing.at, at) ? typing : null);
export const unsavedAt = ({ unsaved }: Pick<EditorState, "unsaved">, at: ValueAt): Unsaved | null => unsaved.find((one) => isSpot(one.at, at)) ?? null;

/** What does not take the cursor out of a field when it is pressed or opened. */
export const KEEP = { "data-wf-keep": "" } as const;
export const isKept = (to: EventTarget | null): boolean => to instanceof Element && to.closest("[data-wf-keep]") !== null;

const PANEL = "[data-wf-spot][data-wf-in='panel']";
const editorOf = (element: Element): ParentNode => element.closest(".wf-editor") ?? (element.getRootNode() as ParentNode);
const spotsIn = (element: Element): HTMLElement[] => [...editorOf(element).querySelectorAll<HTMLElement>(PANEL)];

/** The field of the panel before or behind this one, as one sees them; `null` at the end. */
export function besideIn(element: Element, by: 1 | -1): Spot | null {
  const all = spotsIn(element);
  const name = all[all.indexOf(element as HTMLElement) + by]?.dataset.wfSpot;
  return all.includes(element as HTMLElement) && name ? spotFrom(name) : null;
}

/** The element that has the focus, also when the page stands in a shadow root. */
export const focusedIn = (element: Element): Element | null => (element.getRootNode() as Document | ShadowRoot).activeElement ?? null;

/** The first field that shows something of the value at this place. */
const firstOf = (root: ParentNode, at: ValueAt): HTMLElement | undefined => [...root.querySelectorAll<HTMLElement>(PANEL)].find((one) => {
  const spot = spotFrom(one.dataset.wfSpot!);
  return spot.step === at.step && spot.key === at.key && (at.path ?? []).every((index, place) => spot.path?.[place] === index);
});

/** The last one of the step. A field that was only there to ask for something ("Otherwise if") has its value there then. */
const lastOf = (root: ParentNode, step: string): HTMLElement | undefined => [...root.querySelectorAll<HTMLElement>(PANEL)].filter((one) => spotFrom(one.dataset.wfSpot!).step === step).at(-1);

/** The same value under another step: an unfinished one gets a new id when its last value stands in the script. */
const sameKey = (root: ParentNode, key: string): HTMLElement | undefined => [...root.querySelectorAll<HTMLElement>(PANEL)].find((one) => spotFrom(one.dataset.wfSpot!).key === key);

const isLost = (root: ParentNode): boolean => {
  const now = ((root as Node).getRootNode() as Document | ShadowRoot).activeElement;
  return !now || now === document.body;
};

/** After a field was closed with a key: the focus goes to what stands there now, so that the keys go on working. */
export function focusAfter(editor: CanvasEditor, element: Element, where: "card" | "panel"): void {
  const root = editorOf(element);
  const at = spotFrom((element as HTMLElement).dataset.wfSpot!);
  const home = element.parentElement?.closest<HTMLElement>("[tabindex]") ?? null;
  setTimeout(() => {
    if (editor.get().typing || !isLost(root)) return;
    const rest = [...root.querySelectorAll<HTMLElement>(PANEL)].find((one) => one.dataset.wfSpot === spotName(at)) ?? firstOf(root, at) ?? lastOf(root, at.step) ?? sameKey(root, at.key);
    ((where === "panel" && rest) || home)?.focus({ preventScroll: true });
  }, 0);
}

/** After a press took away what had the focus, or made rows of a value: it goes to the first field of the value, or of the whole one when that row is gone. */
export function focusRows(element: Element | null, at: ValueAt): void {
  const root = element && editorOf(element);
  setTimeout(() => {
    if (root && isLost(root)) (firstOf(root, at) ?? firstOf(root, { step: at.step, key: at.key }))?.focus({ preventScroll: true });
  }, 0);
}

/** The field with the cursor. */
export const inputIn = (element: Element | null): HTMLTextAreaElement | null => (element ? editorOf(element).querySelector<HTMLTextAreaElement>("textarea[data-wf-typing]") : null);

/** When a menu closes: the cursor goes back into the field that is open, and not to the button of the menu. */
export function keepCursor(editor: CanvasEditor, button: Element | null, event: Event): void {
  const input = inputIn(button);
  if (!input) return;
  event.preventDefault();
  if (focusedIn(input) !== input) input.focus();
  if (editor.get().typing?.fresh) input.select();
}

/** Which letter of what stands in `root` was pressed; `null` when that can not be said. */
export function letterAt(root: Element, x: number, y: number): number | null {
  const page = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null; caretRangeFromPoint?(x: number, y: number): Range | null };
  const at = page.caretPositionFromPoint?.(x, y);
  const range = at ? null : page.caretRangeFromPoint?.(x, y);
  const [node, offset] = at ? [at.offsetNode, at.offset] : range ? [range.startContainer, range.startOffset] : [null, 0];
  if (!node || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return null;
  let count = offset;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() && walker.currentNode !== node) count += walker.currentNode.textContent?.length ?? 0;
  return count;
}
