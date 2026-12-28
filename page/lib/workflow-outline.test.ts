// The backend's `outline` reads a script by its lines; this holds it to what the page shows.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "./robinpath-language.ts";
import { countSteps, partsOf } from "./workflow-parts.ts";

const FILE = new URL("../../backend/src/outline-fixtures.json", import.meta.url);
interface Fixture { name: string; script: string; parts: { kind: string; name: string; line: number; steps: number }[] }

async function shown(script: string): Promise<Fixture["parts"]> {
  const tree = await parse(script);
  return partsOf(tree).map(({ kind, label, line, steps }) => ({ kind, name: kind === "event" ? label.slice("on ".length) : label, line: line!, steps: steps ?? countSteps(tree) }));
}

// `OUTLINE_WRITE=1` writes the page's answers after a script was added.
test("the backend's outline fixtures say what the page shows", async () => {
  const fixtures = JSON.parse(readFileSync(FILE, "utf8")) as Fixture[];
  for (const fixture of fixtures) {
    const parts = await shown(fixture.script);
    if (process.env.OUTLINE_WRITE) fixture.parts = parts;
    assert.deepEqual(fixture.parts, parts, fixture.name);
  }
  if (process.env.OUTLINE_WRITE) writeFileSync(FILE, `${JSON.stringify(fixtures, null, 2)}\n`);
});
