import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "../layout/layout-testing.ts";
import { withFunctions } from "../model/catalog.ts";
import { draftSentence, say } from "../model/sentence.ts";
import { exampleOf, groupAfter, headId, stepGroups, stepsIn, valuesOf } from "./all-steps.ts";

const all = withFunctions(catalog, [{ name: "greet", params: ["who"] }]);
const groups = stepGroups(all);

test("every step stands in one group and once, except second names and what is not offered any more", () => {
  const listed = groups.flatMap((group) => stepsIn(group)).map((step) => step.id);
  assert.deepEqual([...listed].sort(), all.steps.filter((step) => !step.sameAs && !step.isOld).map((step) => step.id).sort());
  for (const group of groups) assert.equal(group.count, stepsIn(group).length, group.name);
});

test("the steps of the language come first, then your functions, then the modules", () => {
  assert.deepEqual(groups.filter((group) => group.section === "basic").map((group) => group.name), ["Values", "Decide", "Repeat", "Together", "People and agents", "Messages", "Finish", "Notes", "Parts", "Your functions"]);
  assert.deepEqual(groups.filter((group) => group.section === "modules").map((group) => group.name), ["Math", "Text", "Lists", "JSON and objects", "Files", "Web", "Time", "Random", "Codes and hashes", "Environment", "Checks"]);
  assert.equal(stepGroups(catalog).some((group) => group.name === "Your functions"), false);
});

test("a large group has headings, and every step of it has its place under one", () => {
  const time = groups.find((group) => group.name === "Time")!;
  assert.deepEqual(time.heads.map((head) => [head.name, head.steps.map((step) => step.id)]), [
    ["Now", ["time.now", "time.timestamp"]], ["Counting days", ["time.addDays", "time.diffDays"]], ["Text and dates", ["time.format"]], ["Waiting", ["time.sleep"]],
  ]);
  assert.deepEqual(groups.flatMap((group) => group.heads.filter((head) => head.name === "More").map(() => group.name)), []);
  // A new step of a module is seen before anybody gives it a place.
  const more = stepGroups({ ...catalog, steps: [...catalog.steps, { ...catalog.byId.get("time.now")!, id: "time.week" }] }).find((group) => group.name === "Time")!;
  assert.deepEqual(more.heads.at(-1)!.steps.map((step) => step.id), ["time.week"]);
});

test("an example is the sentence with a value in every gap", () => {
  const example = (id: string) => say(draftSentence(all.byId.get(id)!, exampleOf(all.byId.get(id)!)!).atoms);
  assert.equal(example("time.addDays"), 'Add 7 days to "2026-05-13"');
  assert.equal(example("for"), "For each $order in $orders");
  assert.equal(exampleOf(all.byId.get("break")!), null);
  for (const step of all.steps) {
    const values = exampleOf(step);
    if (values && step.values.every((value) => value.example !== undefined || !(value.required || value.offered))) assert.equal(draftSentence(step, values).atoms.some((atom) => atom.t === "g"), false, step.id);
  }
});

test("the values of a step stand in the order and with the names of its sentence", () => {
  const names = (id: string) => valuesOf(all.byId.get(id)!).map((value) => value.name);
  assert.deepEqual(names("time.addDays"), ["number", "date"]);
  assert.deepEqual(names("for"), ["item", "list", "place"]);
  for (const step of all.steps) assert.equal(valuesOf(step).length, step.values.length, step.id);
});

test("folded headings hide their steps, and the arrows pass over folded groups", () => {
  const math = groups.find((group) => group.name === "Math")!;
  assert.equal(stepsIn(math).length - stepsIn(math, new Set([headId("Math", "Rounding")])).length, 4);
  const [first, last] = [groups.findIndex((group) => group.section === "modules"), groups.length - 1];
  const none = new Set<string>();
  assert.deepEqual([groupAfter(groups, none, 0, 1), groupAfter(groups, none, 0, -1), groupAfter(groups, none, last, 1)], [1, 0, last]);
  const basic = new Set(["basic"]);
  assert.deepEqual([groupAfter(groups, basic, 2, 1), groupAfter(groups, basic, 2, -1), groupAfter(groups, basic, first, -1)], [first, null, first]);
  assert.equal(groupAfter(groups, new Set(["basic", "modules"]), 0, 1), null);
});
