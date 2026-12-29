import assert from "node:assert/strict";
import { test } from "node:test";
import { isLostClick } from "./press.ts";

const button = (isConnected = true) => ({ button: { isConnected } as HTMLElement, x: 100, y: 50 });

test("a press whose button moved away under the mouse still counts", () => {
  assert.equal(isLostClick(button(), { x: 101, y: 50, isOnButton: false }), true);
});

test("the browser's own click is not given twice", () => {
  assert.equal(isLostClick(button(), { x: 100, y: 50, isOnButton: true }), false);
});

test("who moves off a button before letting go does not press it", () => {
  assert.equal(isLostClick(button(), { x: 100, y: 80, isOnButton: false }), false);
});

test("a button that is gone, or none at all, gets nothing", () => {
  assert.equal(isLostClick(button(false), { x: 100, y: 50, isOnButton: false }), false);
  assert.equal(isLostClick(null, { x: 100, y: 50, isOnButton: false }), false);
});
