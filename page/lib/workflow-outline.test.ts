// The backend's `outline` has the rules of the canvas's reader once more, in Rust. Both are held against
// the same scripts: here the reader, in backend/src/tests.rs the outline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FIXTURES, shown, type Case } from "./workflow-outline-cases.ts";

test("the backend's outline fixtures say what the page shows", () => {
  const fixtures = JSON.parse(readFileSync(FIXTURES, "utf8")) as Case[];
  assert.ok(fixtures.length > 20);
  for (const { name, script, parts } of fixtures) {
    assert.deepEqual(parts, shown(script), `${name}: the reader counts otherwise now, and backend/src/parts.rs has to follow. See workflow-outline-cases.ts`);
  }
});
