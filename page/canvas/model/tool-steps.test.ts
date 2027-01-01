import assert from "node:assert/strict";
import { test } from "node:test";
import { entryOf, find, makeCatalog, withFunctions, withResources, withTools } from "./catalog.ts";
import { fieldsOf } from "./fields.ts";
import { problemsOf } from "./problems.ts";
import { readScript } from "./read.ts";
import { sentence } from "./sentence.ts";
import { fieldKey, fieldOfKey, missingFields, placeIn, startOf, toolFieldAt, toolSteps, withField } from "./tool-steps.ts";
import type { AppletTools } from "./tool-steps.ts";
import { stepGroups } from "../view/all-steps.ts";

const tool = (name: string, paramsSchema: unknown, more = {}) => ({ name, description: `What ${name} does`, category: "files", scope: "resource" as const, access: "change" as const, paramsSchema, returnsSchema: { type: "object", properties: { path: { type: "string" } } }, ...more });
const DOCS: AppletTools = {
  id: "@rightplace/docs", name: "Docs", resourceTypes: ["docs"], categories: { files: "Files", look: "Looking" },
  tools: [
    tool("@rightplace/docs.createFromData", {
      type: "object", required: ["items"],
      properties: {
        folder: { type: "string", description: "Inside the Docs folder" },
        items: { type: "array", items: { type: "object", required: ["type", "value"], properties: { label: { type: "string" }, type: { type: "string" }, value: {} } } },
      },
    }),
    tool("@rightplace/docs.search", { type: "object", required: ["resourceId", "query"], properties: { resourceId: { type: "string" }, query: { type: "string" }, sort: { enum: ["new", "old", null] }, limit: { type: ["integer", "null"] }, since: { anyOf: [{ type: "string" }, { type: "null" }] }, mixed: { anyOf: [{ type: "string" }, { type: "number" }] } } }, { category: "look", access: "read" }),
    tool("@rightplace/docs.trash", {}, { access: "destructive" }),
  ],
};
const SHOP: AppletTools = { id: "@my-org/shop.de", name: "Docs", resourceTypes: [], categories: {}, tools: [tool("@example.com/shop.addOrder", { type: "object", properties: { resourceId: { type: "string" }, count: { type: "integer" } } }, { scope: "global" })] };
const catalog = withTools(makeCatalog({}), toolSteps([SHOP, DOCS]));
const step = (script: string) => {
  const read = readScript(script);
  const first = read.parts[0].list.items[0];
  assert.ok(first.type === "step");
  return { step: first, ctx: { script: read, catalog } };
};

test("what an Applet declares is a step, and what deletes is none", () => {
  assert.deepEqual(catalog.steps.filter((one) => one.module === "applet").map((one) => one.id), ["@rightplace/docs.createFromData", "@rightplace/docs.search", "@example.com/shop.addOrder"]);
  const groups = stepGroups(withFunctions(catalog, [{ name: "own", params: [] }])).filter((group) => group.section === "applets");
  assert.deepEqual(groups.map((group) => [group.name, group.count, group.heads.map((head) => head.name)]), [["Docs", 2, ["Files", "Looking"]], ["Docs (@my-org/shop.de)", 1, [""]]]);
  assert.equal(find(catalog, "create from data")[0].id, "@rightplace/docs.createFromData");
});

test("its schema is its form", () => {
  const { fields, fieldsKey, resourceParam } = catalog.byId.get("@rightplace/docs.search")!.tool!;
  assert.deepEqual(fields.map(({ name, type, required, choices }) => [name, type, required, choices]), [["query", "text", true, undefined], ["sort", "text", false, ['"new"', '"old"']], ["limit", "number", false, undefined], ["since", "text", false, undefined], ["mixed", "any", false, undefined]]);
  assert.deepEqual([fieldsKey, resourceParam], ["arg:1", null]);
  const [items] = catalog.byId.get("@rightplace/docs.createFromData")!.tool!.fields;
  assert.deepEqual([items.type, items.item!.fields!.map((field) => [field.label, field.required])], ["list", [["Type", true], ["Value", true], ["Label", false]]]);
  assert.deepEqual(fields.map(startOf), ['""', '"new"', "0", '""', '""']);
  // Without a Resource of its own the object comes first, and one of its fields can name one.
  const order = catalog.byId.get("@example.com/shop.addOrder")!;
  assert.deepEqual([order.tool!.fieldsKey, order.tool!.resourceParam, order.values.map((value) => value.key)], ["arg:0", "resourceId", ["arg:0"]]);
});

test("a step of a script finds its tool, whoever made the Applet", () => {
  for (const script of ['@rightplace/docs.search $d {query: "a"} into $x', "$x = @example.com/shop.addOrder {count: 1}"]) {
    const { step: one } = step(script);
    assert.equal(one.kind, "call");
    assert.ok(entryOf(catalog, one)?.tool, script);
  }
});

test("the Resource is said by its name, and what is missing is told", () => {
  const { step: one, ctx: plain } = step('@rightplace/docs.createFromData "d-1" {items: [{type: "text"}]}');
  const named = (name: string) => ({ ...plain, catalog: withResources(catalog, { nameOf: (id) => (id === "d-1" ? name : null), all: [] }) });
  const ctx = named("Team docs");
  // A name that comes later is said, too.
  assert.equal(sentence(one, named("…")).atoms.at(-1)!.s, "…");
  assert.deepEqual(sentence(one, ctx).atoms.map((atom) => atom.s), ["Docs: Create from data", "in", "Team docs"]);
  assert.deepEqual(missingFields(ctx.script, one, entryOf(catalog, one)!.tool!), ["Value"]);
  assert.deepEqual(problemsOf(one, ctx), [{ key: "arg:1", text: "Still to fill in: Value" }]);
  assert.deepEqual(fieldsOf(one, ctx).map((field) => [field.key, field.resource, field.required]), [["arg:0", ["docs"], true], ["arg:1", undefined, false]]);
  for (const [script, missing] of [
    ["@rightplace/docs.createFromData $d", ["Items"]],
    ["@rightplace/docs.createFromData $d $all", []],
    ["@rightplace/docs.createFromData $d {items: $all}", []],
    ["@rightplace/docs.createFromData $d {[$name]: 1}", []],
  ] as const) {
    const { step: other, ctx: now } = step(script);
    assert.deepEqual(missingFields(now.script, other, entryOf(catalog, other)!.tool!), missing, script);
  }
});

test("a schema that refers to another part of itself is that part", () => {
  const [one] = toolSteps([{ ...DOCS, tools: [tool("@a/mail.search", { type: "object", properties: { accountId: { type: "integer" }, mailboxId: { $ref: "#/properties/accountId", description: "Of it" }, itself: { $ref: "#/properties/itself" }, tree: { $ref: "#/$defs/tree" } }, $defs: { tree: { type: "object", properties: { child: { $ref: "#/$defs/tree" } } } } })] }]);
  const [, mailbox, itself, tree] = one.tool!.fields;
  assert.deepEqual([mailbox.type, mailbox.help, itself.type, tree.fields![0].fields![0].name], ["number", "Of it", "any", "child"]);
});

test("a field of a tool has a key of its own, and is an entry of the object in the script", () => {
  const key = fieldKey("arg:1", ["items", "0", "a.b/ü"]);
  assert.deepEqual(fieldOfKey(key), { slot: "arg:1", names: ["items", "0", "a.b/ü"] });
  for (const other of ["arg:1", "arg:12.x", "value", "0:cond"]) assert.equal(fieldOfKey(other), null, other);
  const { tool: facts } = catalog.byId.get("@rightplace/docs.createFromData")!;
  assert.deepEqual([toolFieldAt(facts!, ["items", "3", "value"])?.label, toolFieldAt(facts!, ["folder"])?.label, toolFieldAt(facts!, ["other"])], ["Value", "Folder", undefined]);
  const whole = '{items: [{type: "text"}], folder: $f}';
  assert.deepEqual([placeIn(whole, ["items", "0", "type"]), placeIn(whole, ["items", "1"]), placeIn(whole, ["x"])], [[0, 0, 0], null, null]);
  assert.equal(withField("", ["n"], "0"), "{n: 0}");
  assert.equal(withField(whole, ["items", "0", "value"], "$a"), '{items: [{type: "text", value: $a}], folder: $f}');
  assert.equal(withField(whole, ["folder"], '"b"'), '{items: [{type: "text"}], folder: "b"}');
  assert.equal(withField(whole, ["folder"], null), '{items: [{type: "text"}]}');
  assert.equal(withField("{n: 0}", ["n"], null), "");
  assert.equal(withField(whole, ["folder"], '"b", other: 1'), null);
  assert.equal(withField(whole, ["nothing", "here"], "1"), null);
});
