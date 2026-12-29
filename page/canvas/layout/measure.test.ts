import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { measureInPage, plainMeasure, watchFont } from "./measure.ts";

const page = globalThis as Record<string, unknown>;
const NAMES = ["getComputedStyle", "document", "ResizeObserver"];
afterEach(() => NAMES.forEach((name) => delete page[name]));

/** So much of a page as measuring needs. */
function standIn() {
  const state = { size: 13, asked: [] as string[], width: 100, resized: () => {}, words: 0 };
  page.getComputedStyle = () => ({ fontStyle: "normal", fontWeight: "400", fontSize: `${state.size}px`, fontFamily: "Test", letterSpacing: "normal" });
  page.document = {
    createElement: (kind: string) => (kind === "canvas"
      ? { getContext: () => ({ font: "", measureText(text: string) { state.asked.push(`${this.font} ${text}`); return { width: text.length * state.size }; } }) }
      : { style: {}, setAttribute() {}, remove: () => void state.words--, get offsetWidth() { return state.width; } }),
  };
  page.ResizeObserver = class {
    constructor(run: () => void) { state.resized = run; }
    observe() {}
    disconnect() { state.resized = () => {}; }
  };
  const element = { append: () => void state.words++ } as unknown as Element;
  return { state, element };
}

test("a text is measured once, in the font of the page", () => {
  const { state, element } = standIn();
  const measure = measureInPage(element);
  assert.deepEqual([measure("Log", true), measure("Log", false), measure("Log", true)], [39, 39, 39]);
  assert.deepEqual(state.asked, ["normal 600 13px Test Log", "normal 400 13px Test Log"]);
  assert.equal(measureInPage(element), measure, "the same font, the same function: what was measured is kept");
  state.size = 16;
  const other = measureInPage(element);
  assert.notEqual(other, measure);
  assert.equal(other("Log", false), 48);
});

test("a font that comes later is noticed, and only that", () => {
  const { state, element } = standIn();
  const before = measureInPage(element);
  let told = 0;
  const stop = watchFont(element, (measure) => {
    told++;
    assert.notEqual(measure, before);
  });
  state.resized();
  assert.equal(told, 0);
  state.width = 110;
  state.resized();
  assert.equal(told, 1);
  stop();
  assert.equal(state.words, 0, "the hidden word is gone");
});

test("the stand-in for tests: a longer text is wider, a bold one too", () => {
  assert.ok(plainMeasure("Log Hello", false) > plainMeasure("Log", false));
  assert.ok(plainMeasure("Log", true) > plainMeasure("Log", false));
});
