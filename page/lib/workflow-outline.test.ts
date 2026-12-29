// The backend's `outline` reads a script by its lines; this holds it to what the page shows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readScript } from "../canvas/model/read.ts";
import { partsOf } from "./workflow-parts.ts";

const FILE = new URL("../../backend/src/outline-fixtures.json", import.meta.url);
interface Fixture { name: string; script: string; parts: { kind: string; name: string; line: number; steps: number }[] }

/**
 * Here the outline still says what the editor before this one said, and the page something else. The
 * canvas shows these steps and the outline does not count them, or the other way round. When the backend
 * is brought to the new reader, its fixtures change, and these lines have to go.
 */
const NOT_YET = [
  "one line if", // `if $a then log 1` is a block with a step in it
  "parallel and scope blocks", // a lane of `together` is a way and no step
  "steps the page does not see", // the steps behind `catch` and `with` are on the canvas now
  "parts only at the top level", // a function inside a block has a page of its own, too
  "several values on one line", // `$a = 1; $b = 2` is one card
  "cells and prompts", // a cell is one card
  "an apostrophe in text for a model",
  "a semicolon in text for a model",
];

/** The outline counts under "main" every step of the script, and a function or an event as one more. The page tells the steps of each part. */
function shown(script: string): Fixture["parts"] {
  const parts = partsOf(readScript(script));
  const all = parts.reduce((sum, { kind, steps }) => sum + steps! + (kind === "main" ? 0 : 1), 0);
  return parts.map(({ kind, label, line, steps }) => ({ kind, name: kind === "event" ? label.slice("on ".length) : label, line: line!, steps: kind === "main" ? all : steps! }));
}

test("the backend's outline fixtures say what the page shows", () => {
  const fixtures = JSON.parse(readFileSync(FILE, "utf8")) as Fixture[];
  for (const { name, script, parts } of fixtures) {
    if (NOT_YET.includes(name)) assert.notDeepEqual(parts, shown(script), `${name}: they agree now, take it out of NOT_YET`);
    else assert.deepEqual(parts, shown(script), name);
  }
});
