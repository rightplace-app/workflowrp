import assert from "node:assert/strict";
import { test } from "node:test";
import { readRowsLeft } from "./rows-left.ts";

test("how the sidebar was left is read again, and nothing else is taken for it", () => {
  assert.deepEqual(readRowsLeft({ expanded: ["a", 3, "b"], shown: "agents" }), { expanded: ["a", "b"], shown: "agents", folded: [], isKept: true });
  assert.deepEqual(readRowsLeft({ expanded: [], shown: "elsewhere" }), { expanded: [], shown: null, folded: [], isKept: true });
  for (const bad of [null, undefined, "a", { shown: "agents" }]) assert.deepEqual(readRowsLeft(bad), { expanded: [], shown: null, folded: [], isKept: false });
});

test("the saved run that was open is shown again, and the form for a new one is not", () => {
  const read = (shown: unknown) => readRowsLeft({ expanded: [], shown }).shown;
  assert.deepEqual([read("run:a-1"), read("run:new"), read("run:../x"), read("agents")], ["run:a-1", null, null, "agents"]);
});

test("a section that was folded stays folded", () => {
  assert.deepEqual(readRowsLeft({ expanded: [], shown: null, folded: ["runsSection", 3] }).folded, ["runsSection"]);
});
