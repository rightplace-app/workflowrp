import assert from "node:assert/strict";
import { test } from "node:test";
import { duplicate, move, remove, setNote, setTitle, wrap } from "./edit.ts";
import type { Edit } from "./edit.ts";
import { missing, namesAt } from "./names.ts";
import { asksIn, isAsks, readScript, stepsOf } from "./read.ts";
import { placeOf, stepAt } from "../../lib/run/where.ts";

const SCRIPT = [
  '@type string $email "Email" "" {required: true, placeholder: "name@example.com", help: "Who gets it"}',
  '@type number $retries "Retries" 3 {min: 1, max: 10}',
  '@type select $env "Env" "prod" {choices: ["dev","stage","prod"]}',
  "",
  '@title "First"',
  "log $email",
  "log $retries",
  "",
].join("\n");

test("the lines say what the workflow asks for", () => {
  const { asks } = readScript(SCRIPT);
  assert.deepEqual(asks.map(({ span: _span, ...ask }) => ask), [
    { name: "email", kind: "string", label: "Email", isRequired: true, initial: "", choices: [], help: "Who gets it", placeholder: "name@example.com", min: null, max: null },
    { name: "retries", kind: "number", label: "Retries", isRequired: false, initial: 3, choices: [], help: "", placeholder: "", min: 1, max: 10 },
    { name: "env", kind: "select", label: "Env", isRequired: false, initial: "prod", choices: ["dev", "stage", "prod"], help: "", placeholder: "", min: null, max: null },
  ]);
});

test("the ways it is written elsewhere", () => {
  const one = (line: string) => readScript(`${line}\nlog 1\n`).asks.map(({ name, kind, label, initial, isRequired }) => ({ name, kind, label, initial, isRequired }))[0];
  assert.deepEqual(one('@type credential $bot "Bot" {required: true, typeFilter: "t"}'), { name: "bot", kind: "credential", label: "Bot", initial: undefined, isRequired: true });
  assert.deepEqual(one("@type bool $n"), { name: "n", kind: "bool", label: "n", initial: undefined, isRequired: false });
  assert.deepEqual(one('@type bool $n "N" true'), { name: "n", kind: "bool", label: "N", initial: true, isRequired: false });
  assert.deepEqual(one('@type number $n "N" -2'), { name: "n", kind: "number", label: "N", initial: -2, isRequired: false });
  assert.deepEqual(one('@type json $c "C" {a: 1} {}'), { name: "c", kind: "json", label: "C", initial: { a: 1 }, isRequired: false });
  assert.deepEqual(one('@type multiselect $t "T" ["a"] {choices: ["a","b"]}'), { name: "t", kind: "multiselect", label: "T", initial: ["a"], isRequired: false });
  assert.deepEqual(one('@type select $t "T" friendly'), { name: "t", kind: "select", label: "T", initial: "friendly", isRequired: false });
  assert.deepEqual(one('@type string $e "E" "" {\n  required: true\n}'), { name: "e", kind: "string", label: "E", initial: "", isRequired: true });
  assert.equal(one('@type "string"'), undefined);
  // Of a name that is there twice the first counts.
  assert.deepEqual(readScript('@type string $a "One"\n@type string $a "Two"\n').asks.map((ask) => ask.label), ["One"]);
});

test("they are one card of their own, and no step takes them with it", () => {
  const script = readScript(SCRIPT);
  const steps = stepsOf(script.parts[0].list);
  assert.deepEqual(steps.map((step) => [isAsks(step), step.marks.length]), [[true, 0], [false, 1], [false, 0]]);
  assert.equal(asksIn(script, steps[0]).length, 3);
  const edit = remove(script, [steps[1].id]);
  assert.ok(edit.ok);
  assert.equal(edit.text, SCRIPT.replace('@title "First"\nlog $email\n', ""));
});

test("with a comment above the next step, and at the end", () => {
  const script = readScript('# Who\n@type string $a "A"\n# Say it\nlog $a\n@type string $b "B"\n');
  assert.deepEqual(stepsOf(script.parts[0].list).map((step) => [isAsks(step), step.note?.text ?? null]), [[true, "Who"], [false, "Say it"], [true, null]]);
  assert.deepEqual(script.asks.map((ask) => ask.name), ["a", "b"]);
});

test("their names have a value from the start", () => {
  const script = readScript(`${SCRIPT}log $other\non "x"\n  log $email\nendon\n`);
  const steps = stepsOf(script.parts[0].list);
  assert.deepEqual([...missing(script).values()].flat(), ["$other"]);
  assert.deepEqual(namesAt(script, steps[1].id).map(({ name, how, sure }) => [name, how, sure]).sort(), [["$email", "input", true], ["$env", "input", true], ["$retries", "input", true]]);
});

test("where a run is: the language begins the first step with the lines above it", () => {
  const script = readScript(SCRIPT);
  const [, first, second] = stepsOf(script.parts[0].list);
  assert.equal(stepAt(script, 1, 1), first.id);
  assert.equal(stepAt(script, 6, 1), first.id);
  assert.deepEqual(placeOf(script, first.id), { line: 1, column: 1 });
  assert.deepEqual(placeOf(script, second.id), { line: 7, column: 1 });
});

const steps = (text: string) => stepsOf(readScript(text).parts[0].list);
const done = (edit: Edit): string => (assert.ok(edit.ok, edit.ok ? "" : edit.why), edit.text);

test("a title above the lines goes with them, and the step below can be deleted alone", () => {
  const text = '@title "Send"\n@type string $a "A"\n@type string $b "B"\nlog $a\nlog $b\n';
  assert.deepEqual(steps(text).map(isAsks), [true, false, false]);
  const left = done(remove(readScript(text), [steps(text)[1].id]));
  assert.deepEqual(readScript(left).asks.map((ask) => ask.name), ["a", "b"]);
  const mixed = '@type string $a "A"\n@title "Say"\n@type string $b "B"\nlog $a\n';
  assert.deepEqual(readScript(done(remove(readScript(mixed), [steps(mixed).at(-1)!.id]))).asks.map((ask) => ask.name), ["a", "b"]);
});

test("in a block it still asks, and in a function it does not", () => {
  const script = readScript(SCRIPT);
  const all = stepsOf(script.parts[0].list).map((step) => step.id);
  const inGroup = done(wrap(script, all, { kind: "group" } as never));
  assert.equal(readScript(inGroup).asks.length, 3);
  assert.equal(readScript('def f\n  @type string $a "A"\n  log $a\nenddef\n').asks.length, 0);
});

test("two cards that come to stand together are one", () => {
  const text = '@type string $a "A"\nlog $a\n@type string $b "B"\nlog $b\n';
  const script = readScript(text);
  const [, first, second] = stepsOf(script.parts[0].list);
  assert.equal(done(remove(script, [first.id])), '@type string $a "A"\n@type string $b "B"\nlog $b\n');
  assert.equal(readScript(done(move(script, [second.id], { list: "main", at: 1 }))).asks.length, 2);
  // What stood between them goes where it was put, though all above it is one card less.
  const five = readScript('@type string $a "A"\nlog 1\n@type string $b "B"\nlog 2\nlog 3\n');
  assert.equal(done(move(five, [stepsOf(five.parts[0].list)[1].id], { list: "main", at: 4 })), '@type string $a "A"\n@type string $b "B"\nlog 2\nlog 1\nlog 3\n');
  assert.equal(done(move(five, [stepsOf(five.parts[0].list)[0].id], { list: "main", at: 2 })), 'log 1\n@type string $a "A"\n@type string $b "B"\nlog 2\nlog 3\n');
  const noted = readScript('@type string $a "A"\n# Where\n@type string $b "B"\nlog $a\n');
  assert.equal(readScript(done(setNote(noted, stepsOf(noted.parts[0].list)[1].id, null))).asks.length, 2);
  assert.equal(duplicate(script, [second.id]).ok, false);
  assert.equal(setTitle(script, second.id, "x").ok, false);
});

test("where a run is, in a block and behind a comment", () => {
  const script = readScript('log 0\nif true\n  @type string $a "A"\n  math.nosuch 1\nendif\nlog 9\n');
  const inner = stepsOf(stepsOf(script.parts[0].list)[1].ways[0].list)[1];
  assert.equal(stepAt(script, 3, 3), inner.id);
  assert.deepEqual(placeOf(script, inner.id), { line: 3, column: 3 });
  const noted = readScript('@type string $a "A" # who gets it\nlog 1\n');
  assert.deepEqual(placeOf(noted, stepsOf(noted.parts[0].list)[1].id), { line: 1, column: 1 });
});
