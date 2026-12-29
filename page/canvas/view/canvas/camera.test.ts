import assert from "node:assert/strict";
import { test } from "node:test";
import { bandOf, bringIn, firstView, goTo, isSeen, keepNear, keptView, nextZoom, noFurther, READABLE, resized, stillReadable, wholeView, withoutHole, zoomAt } from "./camera.ts";

const window = { w: 1000, h: 800 };
/** So wide that nothing is in sight when its middle is. */
const wide = { w: 9000, h: 9000 };
const at = (x: number, y: number, zoom = 1) => ({ x, y, zoom });

test("the point under the pointer stays where it is while zooming", () => {
  const camera = at(120, -300);
  for (const zoom of [0.4, 0.73, 1.5]) {
    const next = zoomAt(camera, zoom, 400, 250);
    // The point of the canvas that was at 400, 250.
    assert.ok(Math.abs((400 - 120) * next.zoom + next.x - 400) < 1e-9);
    assert.ok(Math.abs((250 + 300) * next.zoom + next.y - 250) < 1e-9);
  }
  assert.equal(zoomAt(camera, 9, 0, 0).zoom, 1.5);
  assert.equal(zoomAt(camera, 0.01, 0, 0).zoom, 0.4);
});

test("the buttons go through fixed steps and stop at both ends", () => {
  assert.equal(nextZoom(1, 1), 1.25);
  assert.equal(nextZoom(0.93, 1), 1);
  assert.equal(nextZoom(0.93, -1), 0.85);
  assert.equal(nextZoom(1.5, 1), 1.5);
  assert.equal(nextZoom(0.4, -1), 0.4);
});

test("a part is seen first from its top, and as a whole when that is asked for", () => {
  assert.deepEqual(firstView({ w: 660, h: 4000 }, window), at(170, 40));
  assert.deepEqual(wholeView({ w: 300, h: 200 }, window), at(350, 300), "a small one is not made larger");
  assert.deepEqual(wholeView({ w: 660, h: 925 }, window), { zoom: 0.8, x: 236, y: 30 });
  assert.equal(wholeView({ w: 660, h: 1100 }, window), null, "smaller than one can read is another picture");
  assert.equal(wholeView({ w: 1500, h: 400 }, window), null, "also when it is too wide");
});

test("in a narrower window the steps are not cut off at the side where one looked before", () => {
  assert.deepEqual(keptView(at(500, -300), { w: 660, h: 4000 }, window), at(170, -300));
  assert.deepEqual(keptView(at(20, -300), { w: 660, h: 4000 }, window), at(20, -300), "what somebody has moved stays");
  assert.deepEqual(keptView(at(-900, -300), { w: 5000, h: 4000 }, window), at(-900, -300), "a part that is wider than the window stays as well");
});

test("going to a step shows it at the normal size", () => {
  assert.deepEqual(goTo({ x: 180, y: 5000, w: 300, h: 36 }, 0.3, window, { w: 660, h: 9000 }), at(170, 240 - 5000));
  assert.equal(goTo({ x: 3000, y: 5000, w: 300, h: 36 }, 0.3, window, { w: 5000, h: 9000 }).x, 1000 - 10 - 300 - 3000, "also one at the side");
});

test("a step is brought into sight, and only as far as needed", () => {
  const card = { x: 100, y: 500, w: 300, h: 66 };
  assert.deepEqual(bringIn(at(0, 0), card, window, wide), at(0, 0), "it is in sight already");
  assert.deepEqual(bringIn(at(0, 300), card, window, wide), at(0, 800 - 50 - 66 - 500), "from below");
  assert.deepEqual(bringIn(at(0, -900), card, window, wide), at(0, 40 - 500), "from above");
  assert.deepEqual(bringIn(at(700, 0), card, window, wide), at(1000 - 10 - 300 - 100, 0), "from the side");
  assert.deepEqual(bringIn(at(700, 0), card, window, { w: 600, h: 2000 }), at(200, 0), "and then the steps are in the middle again");
  assert.deepEqual(bringIn(at(700, 0), { ...card, x: 3000 }, window, { w: 5000, h: 2000 }), at(1000 - 10 - 300 - 3000, 0), "when it can be seen there");
  // Of a high block one sees the head and what follows.
  const block = { x: 100, y: 3000, w: 600, h: 5000 };
  assert.equal(bringIn(at(0, 0), block, window, wide).y, 800 - 50 - 400 - 3000);
});

test("steps in the middle are in the middle again when the list or the panel comes, but nothing moves away under the pointer", () => {
  const all = { left: 0, w: 1300, h: 800 };
  const besidePanel = { left: 0, w: 900, h: 800 };
  const besideList = { left: 300, w: 1000, h: 800 };
  const paper = { w: 600, h: 2000 };
  const card = { x: 0, y: 100, w: 300, h: 66 };
  assert.equal(resized(at(350, 0), all, besidePanel, paper, null, false).x, 150);
  assert.equal(resized(at(350, 0), all, besidePanel, paper, card, false).x, 150, "chosen in the step list, or with the keys");
  assert.equal(resized(at(350, 0), all, besidePanel, paper, card, true).x, 350, "pressed on the canvas");
  // The panel goes again: from both places there is only one way back.
  assert.equal(resized(at(350, 0), besidePanel, all, paper, null, false).x, 350);
  assert.equal(resized(at(150, 0), besidePanel, all, paper, null, false).x, 350);
  // Moved to the side by hand: it stays on the screen where it is, as far as the chosen step has room.
  assert.equal(resized(at(500, 0), all, besideList, paper, null, false).x, 200);
  assert.equal(resized(at(700, 0), all, besidePanel, paper, card, false).x, 150);
});

test("the canvas can not be lost", () => {
  const paper = { w: 600, h: 2000 };
  const far = keepNear(at(-9999, -9999), paper, window);
  assert.deepEqual(far, at(60 - 600, 60 - 2000));
  assert.ok(isSeen(far, { x: 0, y: 0, ...paper }, window));
  assert.ok(isSeen(keepNear(at(9999, 9999), paper, window), { x: 0, y: 0, ...paper }, window));
});

test("the band holds what is in sight and more, and seldom changes", () => {
  const bands = new Set<string>();
  for (let y = 0; y > -4000; y -= 40) {
    const { top, bottom } = bandOf(at(0, y), window);
    assert.ok(top <= -y - 300 && bottom >= 800 - y + 300, `at ${y}`);
    bands.add(`${top} ${bottom}`);
  }
  assert.ok(bands.size <= 21, `${bands.size} of 100 moves draw something new`);
});

test("after Undo there is no empty half: neither above the first card nor below the last step", () => {
  const [paper, small] = [{ w: 660, h: 4000 }, { w: 300, h: 200 }];
  const to = (y: number, of = paper) => withoutHole(at(0, y), of, window).y;
  assert.deepEqual([to(414), to(40), to(-500)], [40, 40, -500]);
  assert.equal(to(-3800), window.h - 50 - 4000);
  assert.deepEqual([to(-80, small), to(100, small)], [40, 100]);
});

test("below the note over a script that cannot be read the first card still has its room", () => {
  const paper = { w: 660, h: 4000 };
  assert.equal(withoutHole(at(0, 414), paper, window, 64).y, 104);
  assert.equal(withoutHole(at(0, -500), paper, window, 64).y, -500);
});

test("the wheel leads to the first card and the last step and no further, and never makes a jump", () => {
  const paper = { w: 660, h: 4000 };
  const end = window.h - 50 - 4000;
  const turn = (from: number, to: number) => noFurther(at(0, from), at(0, to), paper, window).y;
  assert.deepEqual([turn(0, 30), turn(0, 300), turn(-3000, -3100), turn(-3000, -9999)], [30, 40, -3100, end]);
  // One had gone to the last step, and it stands high in the window.
  const low = end - 200;
  assert.deepEqual([turn(low, low - 80), turn(low, low + 80), turn(low, low + 400)], [low, low + 80, low + 400]);
  assert.deepEqual([turn(300, 380), turn(300, 200)], [300, 200]);
  const nearer = zoomAt(at(0, 300), 1.5, 100, 100);
  assert.deepEqual(noFurther(at(0, 300), nearer, paper, window), nearer, "larger and smaller: the point under the pointer stays");
});

test("while one writes the canvas gets no smaller than one can read, around the same point", () => {
  const from = at(100, -300);
  assert.deepEqual(stillReadable(from, zoomAt(from, 0.85, 200, 400)), zoomAt(from, 0.85, 200, 400));
  const end = stillReadable(from, zoomAt(from, 0.5, 200, 400));
  const wanted = zoomAt(from, READABLE, 200, 400);
  assert.ok(end.zoom === READABLE && Math.abs(end.x - wanted.x) < 0.01 && Math.abs(end.y - wanted.y) < 0.01);
  assert.deepEqual(stillReadable(end, zoomAt(end, 0.4, 0, 0)), end);
});
