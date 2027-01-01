// A step that calls the tool of an Applet: what it is given, when it waits for the person, and what a script hears of it.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolFacts } from "../../canvas/model/tool-steps.ts";
import { callOf, callsTools, isTool, toolWords } from "./tools.ts";

const facts = (more: Partial<ToolFacts> = {}): ToolFacts => ({ applet: { id: "@a/b", name: "Docs", isOurs: true }, heading: "", access: "change", fieldsKey: "arg:1", fields: [], resourceParam: null, ...more });

test("only a full name is a tool", () => {
  for (const name of ["@rightplace/docs.createFromData", "@my-org/shop-2.addOrder", "@example.com/x.get"]) assert.equal(isTool(name), true, name);
  for (const name of ["docs.add", "@a/b", "@a/b.c.d", "approve", "@a.b"]) assert.equal(isTool(name), false, name);
  assert.equal(callsTools("log 1\n$x = @my-org/shop-2.addOrder $s"), true);
  assert.equal(callsTools('@desc "a"\nlog 1'), false);
});

test("the Resource comes first, then one object with the fields", () => {
  assert.deepEqual(callOf("@a/b.c", ["d-1", { title: "a" }], facts()), { name: "@a/b.c", resource: "d-1", fields: { title: "a", resourceId: "d-1" } });
  assert.deepEqual(callOf("@a/b.c", ["d-1"], facts()), { name: "@a/b.c", resource: "d-1", fields: { resourceId: "d-1" } });
  // Without what the Applet says of it, a text in front is the Resource.
  assert.deepEqual(callOf("@a/b.c", ["d-1", { title: "a" }]), { name: "@a/b.c", resource: "d-1", fields: { title: "a", resourceId: "d-1" } });
  for (const args of [[null, {}], [{ title: "a" }], ["", {}], []]) assert.match(String(callOf("@a/b.c", args, facts())), /Choose the Resource/);
  for (const args of [["d-1", "text"], ["d-1", {}, 3], ["d-1", [1]]]) assert.match(String(callOf("@a/b.c", args, facts())), /one object/);
});

test("a tool without a Resource of its own names one in a field", () => {
  const own = facts({ fieldsKey: "arg:0", resourceParam: "siteId" });
  assert.deepEqual(callOf("@a/b.c", [{ siteId: "s-1", n: 1 }], own), { name: "@a/b.c", resource: "s-1", fields: { siteId: "s-1", n: 1 } });
  assert.deepEqual(callOf("@a/b.c", [], own), { name: "@a/b.c", resource: null, fields: {} });
});

test("an empty object of the program is one", () => {
  const empty = { __robinpath_empty_object__: true };
  assert.deepEqual(callOf("@a/b.c", ["d-1", { a: empty, b: [empty] }], facts()), { name: "@a/b.c", resource: "d-1", fields: { a: {}, b: [{}], resourceId: "d-1" } });
  assert.deepEqual(callOf("@a/b.c", ["d-1", empty], facts()), { name: "@a/b.c", resource: "d-1", fields: { resourceId: "d-1" } });
});

test("it is said with the name of its Applet", () => {
  assert.equal(toolWords("@a/b.createFromData", facts()), "Docs: createFromData");
  assert.equal(toolWords("@a/b.createFromData"), "@a/b: createFromData");
});
