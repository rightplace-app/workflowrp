import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { common, entryOf, find, gapsOf, makeCatalog, setAgentNames, valueAt, withFunctions } from "./catalog.ts";
import type { CatalogStep } from "./catalog.ts";
import { readScript, stepsOf } from "./read.ts";
import { stopsOf } from "./runner.ts";
import { parseTemplate, say, STEP_WORDS } from "./words.ts";

const root = new URL("../../../", import.meta.url);
const modules = JSON.parse(readFileSync(new URL("page/vendor/robinpath-react/src/RobinPathNodes/data/nativeModuleMetadata.json", root), "utf8")) as typeof import("../../vendor/robinpath-react/entry.js").nativeModules;
interface Data { returnType: string; parameters?: { name: string; required?: boolean; variadic?: boolean }[] }
const described = new Map(Object.entries(modules).flatMap(([name, module]) => Object.entries(module.functionMetadata!).map(([word, data]): [string, Data] => [`${name}.${word}`, data as Data])));

const catalog = makeCatalog(modules);
const ofModules = catalog.steps.filter((step) => step.module !== "core");
const step = (id: string): CatalogStep => catalog.byId.get(id) ?? assert.fail(`${id} is not in the catalog`);
const ids = (query: string): string[] => find(catalog, query).map((one) => one.id);
const slots = (one: CatalogStep, written?: string[]): string[] => parseTemplate(one.sentence, written).flatMap((piece) => (piece.kind === "slot" ? [piece.key] : []));

test("every step of the modules is there, with words of its own", () => {
  assert.equal(described.size, 120);
  assert.deepEqual(ofModules.map((one) => one.id).sort(), [...described.keys()].sort());
  assert.deepEqual(Object.keys(STEP_WORDS).sort(), [...described.keys()].sort());
  assert.equal(new Set(catalog.steps.map((one) => one.id)).size, catalog.steps.length);
});

test("the words fit the values the step really has", () => {
  for (const [id, data] of described) assert.equal(STEP_WORDS[id]!.values.length, data.parameters?.length ?? 0, id);
  for (const one of catalog.steps) {
    // Nothing in the sentence that is no value, and no value of a module step that the sentence would hide.
    for (const key of slots(one)) assert.ok(valueAt(one, key), `${one.id}: the sentence names ${key}`);
    const all = slots(one, one.values.map((value) => value.key));
    if (one.module !== "core") assert.deepEqual([...all].sort(), one.values.map((value) => value.key).sort(), one.id);
    assert.equal(new Set(all).size, all.length, `${one.id} names a value twice`);
  }
});

test("a value that is needed has its place in the sentence, also while it is empty", () => {
  for (const one of catalog.steps) {
    const needed = one.values.filter((value) => value.required).map((value) => value.key);
    const shown = slots(one, gapsOf(one));
    for (const key of needed) assert.ok(shown.includes(key), `${one.id}: no gap for ${key}`);
    // A value that is there is needed exactly when the module says so.
    const parameters = described.get(one.id)?.parameters;
    if (parameters && !one.many) assert.deepEqual(one.values.map((value) => value.required), parameters.map((p) => p.required === true), one.id);
  }
});

test("each sentence begins with its verb, and only the verb is bold", () => {
  for (const one of catalog.steps) {
    for (const written of [undefined, [], gapsOf(one)]) {
      const pieces = parseTemplate(one.sentence, written);
      assert.equal(pieces[0]?.kind, "verb", one.id);
      assert.equal(pieces.filter((piece) => piece.kind === "verb").length, 1, one.id);
    }
    assert.ok(one.verb && one.name && one.help && one.group, one.id);
    // Signs that are left over mean that the sentence was not read as it was meant.
    assert.doesNotMatch(say(parseTemplate(one.sentence), () => "x"), /[*{}[\]|/]|\s,|\s{2}/, one.id);
  }
});

test("no label is the name a programmer gave the value", () => {
  const names = new Set([...described.values()].flatMap((data) => (data.parameters ?? []).map((p) => p.name)));
  const short = [...names].filter((name) => /[A-Z0-9_]/.test(name) || name.length < 3 || ["str", "url", "pad", "min", "max", "haystack", "needle", "delimiter", "algorithm"].includes(name));
  assert.ok(short.length > 10);
  for (const one of catalog.steps) {
    for (const { key, label, help } of one.values) {
      assert.match(label, /^[A-Z][a-z]+( [a-z]+)*$/, `${one.id} ${key}: ${label}`);
      assert.ok(!short.some((name) => name.toLowerCase() === label.toLowerCase()), `${one.id} ${key}: ${label}`);
      assert.ok(help, `${one.id} ${key} has no help`);
    }
  }
});

test("the texts are free of the words of programmers", () => {
  for (const one of catalog.steps) {
    const texts = [one.name, one.help, one.returns ?? "", one.many?.label ?? "", say(parseTemplate(one.sentence), () => ""), ...one.values.flatMap((value) => [value.label, value.help])];
    for (const text of texts) assert.doesNotMatch(text, /\b(array|string|boolean|integer|argument|parameter|variadic|substring|node|delimiter|0-based|exception)s?\b/i, one.id);
  }
});

test("eight steps of the modules take any number of values", () => {
  const eight = ["array.concat", "array.create", "math.add", "math.max", "math.min", "math.multiply", "object.merge", "string.concat"];
  assert.deepEqual(ofModules.filter((one) => one.many).map((one) => one.id).sort(), eight);
  assert.deepEqual([...described].filter(([, data]) => data.parameters?.some((p) => p.variadic)).map(([id]) => id).sort(), eight);
  for (const id of eight) assert.equal(slots(step(id), ["arg:0", "arg:1", "arg:2", "arg:3"]).length, 4, id);
  assert.equal(valueAt(step("math.add"), "arg:6")?.label, "Number");
  assert.equal(valueAt(step("math.add"), "arg:6")?.required, false);
  assert.equal(valueAt(step("math.divide"), "arg:2"), null);
});

test("a result is offered only by steps that give something back", () => {
  const nothing = ofModules.filter((one) => !one.gives).map((one) => one.id);
  assert.deepEqual(nothing.sort(), [...described].filter(([, data]) => data.returnType === "null").map(([id]) => id).sort());
  assert.equal(nothing.length, 14);
  for (const one of catalog.steps) {
    assert.equal(one.gives, one.result !== undefined, one.id);
    if (one.gives) assert.match(one.result!, /^[a-z]+$/, one.id);
    if (one.gives) assert.ok(one.returns, one.id);
  }
});

test("choices, defaults and examples come from the modules", () => {
  assert.deepEqual(valueAt(step("test.assertType"), "arg:1")?.choices, ["null", "boolean", "number", "string", "array", "object"]);
  const method = valueAt(step("crypto.hash"), "arg:1")!;
  assert.ok(method.choices!.includes(method.default!));
  assert.equal(valueAt(step("array.get"), "arg:0")?.example, "$items");
  assert.equal(valueAt(step("object.keyLength"), "arg:0")?.example, "{\"a\": 1, \"b\": 2}");
  assert.equal(valueAt(step("json.parse"), "arg:0")?.example, "\"{\\\"a\\\":1}\"");
  assert.equal(valueAt(step("time.addDays"), "arg:0")?.type, "date");
  assert.equal(valueAt(step("array.length"), "arg:0")?.type, "list");
  assert.equal(valueAt(step("array.length"), "arg:0")?.label, "List");
});

test("the language itself is there: each kind of step that can be added", () => {
  const kinds = ["set", "log", "if", "for", "count", "while", "repeat", "group", "try", "together", "return", "break", "continue", "emit", "ask", "approve", "think", "remember", "forget", "import"];
  for (const id of kinds) assert.equal(step(id).module, "core");
  assert.deepEqual(catalog.steps.filter((one) => one.block).map((one) => one.id).sort(), ["count", "for", "group", "if", "repeat", "together", "try", "while"]);
  assert.deepEqual(catalog.steps.filter((one) => one.adds).map((one) => [one.id, one.adds]), [["heading", "heading"], ["note", "note"], ["def", "function"], ["on", "event"]]);
});

/** What a new step of the language looks like with the examples of the catalog in it. */
const WRITTEN: Record<string, (of: (key: string) => string) => string> = {
  set: (of) => `set ${of("name")} to ${of("value")} ${of("fallback")}`,
  default: (of) => `default ${of("name")} to ${of("value")}`,
  remember: (of) => `remember ${of("key")}\n  It is 0.1\nendremember`,
  forget: (of) => `unremember ${of("key")}\nendunremember`,
  if: (of) => `if ${of("cond")}\n  log 1\nendif`,
  for: (of) => `for ${of("item")} in ${of("list")} key ${of("key")}\n  log 1\nendfor`,
  count: (of) => `for ${of("item")} from ${of("from")} to ${of("to")} by ${of("by")}\n  log 1\nendfor`,
  repeat: (of) => `repeat ${of("times")} with\n  log 1\nendwith`,
  while: (of) => `while ${of("cond")}\n  log 1\nendwhile`,
  group: () => "do\n  log 1\nenddo",
  together: () => "together\n  do\n    log 1\n  enddo\nendtogether",
  try: (of) => `do\n  log 1\ncatch ${of("error")}\n  log 2\nenddo`,
  ask: (of) => `ask ${of("question")} from ${of("agent")} as ${of("as")} like ${of("like")} into $answer`,
  approve: (of) => `approve ${of("question")} ${of("detail")}\n  log 1\nendapprove`,
  think: (of) => `think ${of("model")} memory ${of("memory")} fallback ${of("fallback")} observe ${of("observe")} into $answer\n  ${of("text")}\nendthink`,
  log: (of) => `log ${of("arg:0")}`,
  emit: (of) => `emit ${of("event")} ${of("arg:0")}`,
  return: (of) => `return ${of("value")}`,
  break: () => "for $i in $orders\n  break\nendfor",
  continue: () => "for $i in $orders\n  continue\nendfor",
  heading: (of) => `# ${of("text")}`,
  note: (of) => `# ${of("text")}\nlog 1`,
  def: (of) => `def ${of("name")}\n  log 1\nenddef`,
  on: (of) => `on ${of("event")}\n  log 1\nendon`,
  import: (of) => `import ${of("path")} as ${of("alias")}`,
};

test("what the catalog shows as an example can be written like that", () => {
  const own = catalog.steps.filter((step) => step.module === "core");
  assert.deepEqual(own.map((step) => step.id).sort(), Object.keys(WRITTEN).sort());
  for (const step of own) {
    const text = `${WRITTEN[step.id]((key) => step.values.find((one) => one.key === key)?.example ?? "")}\n`;
    const script = readScript(text);
    assert.deepEqual([stopsOf(text), script.problems], [[], []], text);
    const first = script.parts.length > 1 ? undefined : stepsOf(script.parts[0].list)[0];
    if (first && !["break", "continue", "note"].includes(step.id)) assert.equal(entryOf(catalog, first)?.id, step.id, text);
  }
  for (const step of catalog.steps.filter((one) => one.module !== "core")) {
    const text = `${step.id} ${step.values.map((value) => value.example ?? "1").join(" ")}${step.gives ? " into $x" : ""}\n`;
    assert.deepEqual(stopsOf(text), [], text);
  }
});

test("a value the language takes only as it is written says so", () => {
  const written = catalog.steps.flatMap((step) => step.values.filter((value) => value.written).map((value) => `${step.id} ${value.key}`));
  assert.deepEqual(written, ["remember key", "remember text", "forget key", "ask question", "ask agent", "approve question", "approve detail", "approve choose", "think model", "think memory", "think fallback", "emit event", "on event", "import path"]);
  // Only with `choose` it gives something, and then the step has a name for it.
  assert.equal(catalog.byId.get("approve")!.gives, false);
});

test("every icon exists", () => {
  for (const icon of new Set([...catalog.steps, ...withFunctions(catalog, [{ name: "f", params: [] }]).steps].map((one) => one.icon))) {
    const file = icon.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
    assert.ok(existsSync(new URL(`node_modules/lucide-react/dist/esm/icons/${file}.js`, root)), icon);
  }
});

test("a step of a script finds its entry", () => {
  assert.equal(entryOf(catalog, { kind: "call", name: "math.add", form: "command" })?.id, "math.add");
  assert.equal(entryOf(catalog, { kind: "call", name: "log", form: "command" })?.id, "log");
  assert.equal(entryOf(catalog, { kind: "set", name: "default", form: "default" })?.id, "default");
  assert.equal(entryOf(catalog, { kind: "set", name: "=", form: "assign" })?.id, "set");
  assert.equal(entryOf(catalog, { kind: "count", name: "for", form: "" })?.id, "count");
  assert.equal(entryOf(catalog, { kind: "code", name: "transaction", form: "" }), null);
  assert.equal(entryOf(catalog, { kind: "call", name: "reports.monthly", form: "command" }), null);
  // A person may call a function as we call a block.
  assert.equal(entryOf(catalog, { kind: "call", name: "count", form: "command" }), null);
  const own = withFunctions(catalog, [{ name: "count", params: ["$orders"] }]);
  assert.equal(entryOf(own, { kind: "call", name: "count", form: "command" })?.module, "own");
  assert.equal(entryOf(own, { kind: "count", name: "for", form: "" })?.module, "core");
});

test("the functions of the workflow are found beside the other steps", () => {
  const own = withFunctions(catalog, [{ name: "makeInvoice", params: ["$order", "$number"], help: "Makes one invoice." }]);
  assert.equal(own.steps.length, catalog.steps.length + 1);
  const [hit] = find(own, "makeinv");
  assert.equal(say(parseTemplate(hit!.sentence, gapsOf(hit!)), (key) => `<${valueAt(hit!, key)!.label}>`), "makeInvoice <order> <number>");
  // The language takes its own "print", and of two functions with one name the later one.
  const some = withFunctions(catalog, [{ name: "print", params: [] }, { name: "f", params: ["$a"] }, { name: "f", params: ["$b"] }]);
  assert.deepEqual([some.steps.length, some.byId.has("own:print"), some.byId.get("own:f")!.values[0].label], [catalog.steps.length + 1, false, "b"]);
  // Made again after a change of the script, the old ones are gone.
  assert.equal(withFunctions(own, []).steps.length, catalog.steps.length);
});

test("a module that came later is shown with its title and its values", () => {
  const later = makeCatalog({ ...modules, mail: { moduleMetadata: { title: "Mail" }, functionMetadata: { sendNow: { title: "Send [now]", parameters: [{ name: "toAddress", dataType: "string", required: true }, { name: "copy", dataType: "bool" }], returnType: "bool" } } } });
  const mail = later.byId.get("mail.sendNow")!;
  assert.equal(say(parseTemplate(mail.sentence, ["arg:0"]), () => "$to"), "Send now $to");
  assert.deepEqual(mail.values.map((value) => [value.label, value.type, value.required]), [["To address", "text", true], ["Copy", "flag", false]]);
  assert.deepEqual([mail.group, mail.icon, later.steps.at(-1)!.id], ["Mail", "Box", "mail.sendNow"]);
});

test("people find a step by the word they have in mind", () => {
  const first: [string, string][] = [
    ["sum", "math.add"], ["plus", "math.add"], ["add", "math.add"], ["while", "while"], ["wait", "time.sleep"], ["else", "if"], ["loop", "for"], ["def", "def"],
    ["add numbers", "math.add"], ["math.add", "math.add"], ["MATH.ADD ", "math.add"], ["math add", "math.add"], ["add days", "time.addDays"], ["days to date", "time.addDays"], ["round", "math.round"],
    ["set", "set"], ["if", "if"], ["for each", "for"], ["print", "log"], ["append", "array.push"], ["uppercase", "string.upper"], ["http.g", "http.get"], ["count items", "array.length"], ["join list", "string.join"],
  ];
  for (const [query, id] of first) assert.equal(ids(query)[0], id, query);
  assert.deepEqual(ids("comment"), ["heading", "note"]);
  assert.deepEqual(ids("math.add"), ["math.add"]);
  assert.deepEqual(ids("while"), ["while"]);
  // Who knows the language types its words. The row says the word too where it is no everyday one: "Do group".
  for (const [word, id] of Object.entries({ do: "group", together: "together", repeat: "repeat", for: "for", if: "if", try: "try", set: "set", log: "log", emit: "emit", think: "ask", return: "return" })) assert.equal(ids(word)[0], id, word);
  assert.ok(ids("with").includes("repeat"));
  assert.match(step("group").sentence, /Do group/);
  assert.deepEqual(ids("group"), ["group"]);
});

test("every word that was typed has to fit; letters in the middle of a word are no hit", () => {
  assert.deepEqual(ids("add invoice"), []);
  assert.deepEqual(ids("ound"), []);
  for (const id of ids("add list")) assert.match(id, /^(array|string|file|object)\./, id);
});

test("nothing typed gives the common steps first, then all others", () => {
  const all = ids("");
  assert.deepEqual(all.slice(0, 5), ["set", "if", "for", "repeat", "log"]);
  assert.deepEqual(common(catalog).map((one) => one.id), all.slice(0, common(catalog).length));
  assert.deepEqual(ids("   "), all);
  const seconds = catalog.steps.filter((one) => one.sameAs || one.isOld).map((one) => one.id);
  assert.deepEqual([...all, ...seconds].sort(), catalog.steps.map((one) => one.id).sort());
});

test("a second name for the same step is offered only to who types it", () => {
  assert.ok(!ids("remainder").includes("math.modulo"));
  assert.deepEqual(ids("math.modulo"), ["math.modulo"]);
  assert.deepEqual(ids("touppercase"), ["string.toUpperCase"]);
  assert.deepEqual(ids("pop"), ["array.pop"]);
  for (const one of catalog.steps) if (one.sameAs) assert.equal(one.sentence, step(one.sameAs).sentence, one.id);
});

test("searching keeps up with typing", () => {
  const start = performance.now();
  for (let i = 0; i < 100; i++) for (const query of ["a", "ad", "add", "add t", "add to", "the of"]) find(catalog, query);
  const each = (performance.now() - start) / 600;
  assert.ok(each < 4, `${each.toFixed(2)} ms for one search`);
});

test("the agents that can be asked are those that are connected now, not when the page was opened", () => {
  const catalog = makeCatalog(modules);
  const names = () => valueAt(catalog.byId.get("ask")!, "agent")!.choices;
  assert.equal(names(), undefined);
  setAgentNames(["Kai", "Mina"]);
  assert.deepEqual(names(), ["Kai", "Mina"]);
  setAgentNames([]);
  assert.equal(names(), undefined);
});

test("asking a model is not offered any more, and is still understood", () => {
  const catalog = makeCatalog(modules);
  for (const typed of ["", "think", "ask", "model"]) assert.ok(!find(catalog, typed).some((step) => step.id === "think"), typed);
  assert.equal(find(catalog, "ask")[0].id, "ask");
  assert.equal(entryOf(catalog, readScript("think into $a\n  Say hello\nendthink").parts[0].list.items[0] as never)?.name, "Ask the model");
});
