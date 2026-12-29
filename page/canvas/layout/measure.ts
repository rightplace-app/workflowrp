/**
 * How wide a text is. The canvas asks the font, not the page: so every height is known before anything
 * is drawn, and nothing has to be moved afterwards.
 */
import type { Measure } from "./types.ts";

/** More texts than this are not remembered. Then it begins again. */
const MOST = 20_000;

function remembered(ask: Measure): Measure {
  const known = [new Map<string, number>(), new Map<string, number>()];
  return (text, bold) => {
    const widths = known[bold ? 1 : 0];
    let width = widths.get(text);
    if (width === undefined) {
      if (widths.size >= MOST) widths.clear();
      width = ask(text, bold);
      widths.set(text, width);
    }
    return width;
  };
}

/** Without a page: about as wide as the letters of the page's font at 13 pixels. */
export const plainMeasure: Measure = remembered((text, bold) => {
  let width = 0;
  for (const letter of text) {
    if (/[ .,:;'|!ijlI()[\]{}`…]/.test(letter)) width += letter === "…" ? 10 : 4;
    else if (/[MWmw@%]/.test(letter)) width += 11;
    else if (letter > "\u2e80") width += 13;
    else width += /[A-Z]/.test(letter) ? 8.5 : 7;
  }
  return bold ? width * 1.05 : width;
});

/** The weight of bold words on the canvas. */
const BOLD = 600;

let last: { font: string; measure: Measure } | null = null;

/**
 * Measures in the font this element is written in. As long as the font stays the same it gives back the
 * same function: everything that was measured with it is kept with it.
 */
export function measureInPage(element: Element = document.body): Measure {
  const { fontStyle, fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(element);
  const font = [fontStyle, fontWeight, fontSize, fontFamily, letterSpacing].join("|");
  if (last?.font === font) return last.measure;
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) return plainMeasure;
  const spaced = letterSpacing !== "normal" && "letterSpacing" in pen;
  let set = "";
  const measure = remembered((text, bold) => {
    const wanted = `${fontStyle} ${bold ? BOLD : fontWeight} ${fontSize} ${fontFamily}`;
    if (wanted !== set) {
      pen.font = set = wanted;
      if (spaced) pen.letterSpacing = letterSpacing;
    }
    return pen.measureText(text).width;
  });
  last = { font, measure };
  return measure;
}

/**
 * Tells when the font of this element has changed: another size was chosen, or a font came later than the
 * page. A hidden word in the element gets another width then. Gives back how to stop it.
 */
export function watchFont(element: Element, changed: (measure: Measure) => void): () => void {
  const word = document.createElement("span");
  word.textContent = "Multiply $order.total by 0.21";
  word.setAttribute("aria-hidden", "true");
  word.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;white-space:pre;pointer-events:none";
  element.append(word);
  let width = word.offsetWidth;
  const watcher = new ResizeObserver(() => {
    if (word.offsetWidth === width) return;
    width = word.offsetWidth;
    // The font can have the same name as before and still be another one now.
    last = null;
    changed(measureInPage(element));
  });
  watcher.observe(word);
  return () => {
    watcher.disconnect();
    word.remove();
  };
}
