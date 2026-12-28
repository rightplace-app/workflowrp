// What the copied node editor writes for a new step, and which part it goes on showing.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { CORE_STEPS } from "./core-steps.ts";
import { parse } from "./robinpath-language.ts";

// The copy is written for a bundler: its imports have no file ending. Node cannot read these two, and nothing here needs them.
const NOT_READ: Record<string, string> = {
  "./nodeUtils": "export const cleanTemplateString = (text) => text",
  "../data/nativeModuleMetadata.json": "export default {}",
};
registerHooks({
  resolve(name, context, next) {
    if (NOT_READ[name]) return { url: `data:text/javascript,${encodeURIComponent(NOT_READ[name])}`, shortCircuit: true };
    const bare = name.startsWith(".") && !name.endsWith(".ts") && context.parentURL?.includes("/vendor/");
    return next(bare ? `${name}.ts` : name, context);
  },
});
/** Not a fixed name, so that the type check stops at the copy here too. */
const load = (file: string) => import(`../vendor/robinpath-react/src/RobinPathNodes/${file}.ts`);
const { coreStepCode, createNode } = await load("components/NodeEditor/nodeFactory");
const { newArg } = await load("utils/astUpdaters");
const { astNodeToCode } = await load("utils/astUtils");
const { movedKey, nthOfName } = await load("utils/astParts");

const steps = async (text: string) => (await parse(text)) as any[];
const set = (variable: unknown, value: unknown): string => coreStepCode("set", { variable, variable_type: "string", value, value_type: "string" });
const log = (message: unknown): string => coreStepCode("log", { message, message_type: "string" });
const add = (...typed: string[]): string => astNodeToCode(createNode("command", { module: "math", method: "add", args: typed.map((value) => newArg({ dataType: "any" }, value, "string")) }));

/** What a person types, and what stands in the script for it. */
const TYPED = [
  ["$price", "$price"],
  ["$order.total", "$order.total"],
  ["$list[0]", "$list[0]"],
  ["$", "$"],
  ["[1, 2]", "[1, 2]"],
  ["[]", "[]"],
  ['{"a": [1, $b]}', '{"a": [1, $b]}'],
  ['{name: {"b": []}, total: -1.5}', '{name: {"b": []}, total: -1.5}'],
  ["[$list[0], 'a, ]', $(math.add 1 (2)), true]", "[$list[0], 'a, ]', $(math.add 1 (2)), true]"],
  ["[INFO] done [ok]", '"[INFO] done [ok]"'],
  ["[완료]", '"[완료]"'],
  ["{name} has {count}", '"{name} has {count}"'],
  ["[1] [2]", '"[1] [2]"'],
  ["$(math.add 1 2)", "$(math.add 1 2)"],
  [" $price ", "$price"],
  [" $(math.add 1 2) ", "$(math.add 1 2)"],
  ["12.5", "12.5"],
  ["false", "false"],
  [" null ", "null"],
  ["Goal met", '"Goal met"'],
  [" Goal met", '" Goal met"'],
  [" $5 off", '" $5 off"'],
  ['say "hi"', '"say \\"hi\\""'],
  ['""', '""'],
];

test("a typed value stands in the script as the language writes it", async () => {
  for (const [typed, written] of TYPED) {
    assert.equal(set("total", typed), `set $total as ${written}`);
    assert.equal(log(typed), `log ${written}`);
    assert.equal(add(typed, "1"), `math.add ${written} 1`);
    const [assignment, message, call, ...others] = await steps([set("total", typed), log(typed), add(typed, "1")].join("\n"));
    assert.deepEqual([assignment.targetName, message.args.length, call.args.length, others.length], ["total", 1, 2, 0], typed);
  }
});

test("set gives a variable the value of another one", async () => {
  const [step] = await steps(set("total", "$order.total"));
  assert.deepEqual(step.command.args, [{ type: "var", name: "order.total", path: [] }]);
});

test("a name can be typed with its $ or without", () => {
  for (const name of ["total", "$total", " total "]) assert.equal(set(name, "1"), "set $total as 1");
  assert.equal(coreStepCode("for", { variable: "$item", list: "$orders" }), "for $item in $orders\n\nendfor");
});

test("a basic step with an empty field is refused, and says which", () => {
  for (const empty of [undefined, "", "  "]) {
    assert.throws(() => log(empty), /^Error: Fill in the message first\.$/);
    assert.throws(() => set(empty, "1"), /^Error: Give the variable a name first\.$/);
    assert.throws(() => set("total", empty), /^Error: Fill in the value first\.$/);
  }
  assert.throws(() => set("my total", "1"), /^Error: A name cannot have a space in it\.$/);
  for (const name of CORE_STEPS.functions) assert.throws(() => coreStepCode(name, {}), /first\.$/);
  assert.equal(coreStepCode("think", {}), null);
});

const SCRIPT = `log 1
def greet
  log 2
enddef
on "saved"
  log 3
endon
on "saved"
  log 4
endon
`;
const moved = async (key: string, now: string) => movedKey(key, await steps(SCRIPT), await steps(now));

test("the part that is shown is the same one after steps came or went above it", async () => {
  assert.equal(await moved("root-1", `log 0\n${SCRIPT}`), "root-2");
  assert.equal(await moved("root-2", `log 0\n${SCRIPT}`), "root-3");
  assert.equal(await moved("root-3", `log 0\n${SCRIPT}`), "root-4");
  assert.equal(await moved("root-3", SCRIPT.replace("log 1\n", "")), "root-2");
  // The first of two that have one name is gone: the second is the only one now.
  assert.equal(await moved("root-3", SCRIPT.replace('on "saved"\n  log 3\nendon\n', "")), "root-2");
  // Any other step is known by its place only.
  assert.equal(await moved("root-0", `log 0\n${SCRIPT}`), "root-0");
});

test("a part that got another name stays where it is", async () => {
  assert.equal(await moved("root-1", SCRIPT.replace("greet", "gree")), "root-1");
  const second = SCRIPT.replace('endon\non "saved"', 'endon\non "sent"');
  assert.equal(await moved("root-2", second), "root-2");
  assert.equal(await moved("root-3", second), "root-3");
});

test("two events of one name are told apart by their order", async () => {
  const tree = await steps(SCRIPT);
  assert.deepEqual(["root-0", "root-1", "root-2", "root-3", "root-9", "root-2-0"].map((key) => nthOfName(tree, key)), [0, 0, 0, 1, 0, 0]);
});
