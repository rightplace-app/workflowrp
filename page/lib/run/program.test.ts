import assert from "node:assert/strict";
import { test } from "node:test";
import { getProgram, openSetup, opensItself } from "./program.ts";
import type { Getting, ProgramState } from "./program.ts";

/** RightPlace, look after look. The last answer stays. */
async function get(answers: (Partial<ProgramState> | "error")[], isComing = false, isLeft = () => false) {
  const told: Getting[] = [];
  const asks: boolean[] = [];
  const isThere = await getProgram(async (ask) => {
    asks.push(ask);
    const answer = answers[Math.min(asks.length, answers.length) - 1];
    if (answer === "error") throw new Error("busy");
    return { state: "absent", part: null, asked: false, ...answer };
  }, isComing, (now) => told.push(now), isLeft, async () => undefined);
  return { isThere, asks, told: told.map(({ state, part }) => (part === null ? state : `${state} ${part}`)) };
}

test("asked once, then followed until it is there", async () => {
  const { isThere, asks, told } = await get([{ asked: true }, {}, "error", { state: "downloading", part: 0.5 }, { state: "ready" }]);
  assert.deepEqual([isThere, asks, told], [true, [true, false, false, false, false], ["asked", "coming 0.5"]]);
});

test("one that comes already is followed without a question", async () => {
  const { isThere, asks } = await get([{ state: "downloading" }, { state: "ready" }], true);
  assert.deepEqual([isThere, asks], [true, [false, false]]);
});

test("stopped or failed on the way, the button is offered again", async () => {
  assert.deepEqual((await get([{ asked: true }, { state: "downloading" }, {}])).told, ["asked", "coming", "idle"]);
  assert.deepEqual((await get([{ asked: true }, { state: "downloading" }, { state: "failed" }])).told, ["asked", "coming", "failed"]);
});

test("without an answer it does not wait for ever, and where nobody could be asked it says so", async () => {
  const { isThere, told, asks } = await get([{ asked: true }, {}]);
  assert.deepEqual([isThere, told, asks.length < 1_000], [false, ["asked", "idle"], true]);
  assert.deepEqual((await get([{}])).told, ["elsewhere"]);
  assert.deepEqual((await get(["error"])).told, ["idle"]);
});

test("nothing is told to a panel that was closed", async () => {
  let looks = 0;
  const { isThere, told } = await get([{ asked: true }, { state: "ready" }], false, () => ++looks > 3);
  assert.deepEqual([isThere, told], [false, ["asked"]]);
});

test("the page in Settings: all is there, the person left, or there is none here", async () => {
  const look = async () => ({ state: "absent", part: null, asked: false });
  assert.equal(await openSetup({ look, setup: async () => true }), "ready");
  assert.equal(await openSetup({ look, setup: async () => false }), "left");
  assert.equal(await openSetup({ look, setup: async () => { throw new Error("older app"); } }), "none");
  assert.equal(await openSetup({ look }), "none");
});

test("it opens by itself only right after Run, and not again for the run that follows it", () => {
  assert.equal(opensItself(100_000, 0, 100_400), true);
  // Shown again later, or never ended.
  assert.equal(opensItself(100_000, 0, 104_000), false);
  assert.equal(opensItself(null, 0, 100_400), false);
  // Everything was said to be there, and still it was refused.
  assert.equal(opensItself(100_000, 99_800, 100_400), false);
});
