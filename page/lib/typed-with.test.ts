import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../canvas/state/testing.ts";
import { withTyped } from "./typed-with.ts";

test("what was typed and is not in the script stands below it, and does not run", () => {
  const { editor } = open('set $rate as 0.1\nlog "Hi"');
  assert.equal(withTyped(editor.get()), 'set $rate as 0.1\nlog "Hi"');
  const [first] = editor.get().script.parts[0].list.items;
  editor.choose(first.id);
  editor.startTyping({ step: first.id, key: "value" }, "panel");
  editor.type('"never closed');
  editor.leave();
  assert.equal(withTyped(editor.get()), 'set $rate as 0.1\nlog "Hi"\n\n# Typed for "set $rate as 0.1": "never closed\n');
});
