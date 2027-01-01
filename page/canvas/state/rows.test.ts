import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "./testing.ts";
import type { Opened } from "./testing.ts";
import { isScript } from "./rows.ts";
import { catalog } from "../layout/layout-testing.ts";
import { withResources, withTools } from "../model/catalog.ts";
import { toolSteps } from "../model/tool-steps.ts";

const SOME = ["$order = {id: 1, status: \"new\"}", "$orders = [1, 2]", "set $count as 5", "log 1"];
/** The rows for what is typed into the value of "log 1", with a star before the marked one. */
const rows = ({ editor, id }: Opened, text: string): string[] => {
  editor.cancel();
  editor.startTyping({ step: id("log 1"), key: "arg:0" });
  if (text !== "") editor.type(text);
  return editor.rows().map((row, index) => `${index === editor.get().typing?.row ? "*" : ""}${row.kind} ${row.text}`);
};

test("first what was typed, as it will be written, then the names that have it in them", () => {
  const opened = open(SOME);
  assert.deepEqual(rows(opened, "12").slice(0, 2), ["*number 12", 'text "12"']);
  assert.ok(rows(opened, "coun").includes("name $count"));
  assert.equal(rows(opened, "coun")[0], '*text "coun"');
});

test("$order marks $order, and $order.st its part", () => {
  const opened = open(SOME);
  assert.ok(rows(opened, "$order").includes("*name $order"));
  assert.ok(rows(opened, "$order.st").includes("*name $order.status"));
  opened.editor.take();
  assert.match(opened.text(), /log \$order\.status\n$/);
});

test("a name that no step makes is offered as it is typed, and $ alone is the last value", () => {
  const opened = open(["log 1"]);
  assert.deepEqual(rows(opened, "$other"), ["*name $other"]);
  assert.equal(opened.editor.rows()[0].about, "no step makes it");
  assert.deepEqual(rows(opened, "$"), ["*name $"]);
  assert.equal(opened.editor.rows()[0].about, "the last value");
  assert.equal(rows(open(SOME), "$").at(-1), "name $", "names come first, for most people type it to see them");
});

test("the arrow keys go round, and Enter takes the marked row", () => {
  const opened = open(["log 1"]);
  rows(opened, "12");
  opened.editor.moveRow(1);
  opened.editor.take();
  assert.equal(opened.text(), 'log "12"\n', "the row with quotes was chosen, so it is a text now");
});

test("the card for a new step finds steps by their words, and takes a whole line", () => {
  const { editor, text } = open(["log 1"]);
  editor.openAdd({ list: "main", at: 1 });
  editor.typeAdd("math.add 1 2");
  assert.deepEqual(editor.addRows()[0], { kind: "line", text: "math.add 1 2" });
  editor.take();
  assert.equal(text(), "log 1\nmath.add 1 2\n");
  editor.openAdd({ list: "main", at: 0 });
  editor.typeAdd("send a letter to nobody at all");
  assert.ok(editor.addRows().every((row) => row.kind === "step"), "a sentence is no line of the language");
  editor.typeAdd("qqqqqq");
  assert.equal(editor.take(), false);
  assert.match(editor.get().notice!.text, /Nothing is called "qqqqqq"/);
});

test("a letter that was copied by chance is no workflow", () => {
  const ctx = open(["log 1"]).editor.ctx();
  assert.equal(isScript(ctx, 'log "a"\nmath.add 1 2\n'), true);
  assert.equal(isScript(ctx, "if $a\n  log 1\nendif\n"), true);
  assert.equal(isScript(ctx, "Dear Ann\nthank you for the letter\n"), false);
  assert.equal(isScript(ctx, "if $a\n  log 1\n"), false);
  assert.equal(isScript(ctx, ""), false);
});

test("blanks alone are a text of their own, and only an empty field is empty", () => {
  const typed = (line: string, key: string, text: string): [string, string] => {
    const { editor, id, text: all } = open([line]);
    editor.startTyping({ step: id(line.split(" ")[0]), key });
    editor.type(text);
    const { typing } = editor.get();
    const row = editor.rows()[typing!.row];
    editor.leave();
    return [all().trimEnd(), row?.text ?? ""];
  };
  assert.deepEqual(typed('array.join $l ", " into $x', "arg:1", " "), ['array.join $l " " into $x', '" "']);
  assert.deepEqual(typed('string.split $t "," into $y', "arg:1", " "), ['string.split $t " " into $y', '" "']);
  assert.deepEqual(typed('string.concat "a" "," "b" into $z', "arg:1", " "), ['string.concat "a" " " "b" into $z', '" "']);
  assert.deepEqual(typed('log "a"', "arg:0", "  "), ['log "  "', '"  "']);
  assert.deepEqual(typed('log "a" "b"', "arg:1", ""), ['log "a"', ""], "an empty field takes the value away");
  // Where only a number, a name or a condition can stand, blanks are nothing.
  assert.deepEqual(typed("math.add 1 2 into $a", "result", " "), ["math.add 1 2", ""]);
  const { editor, id } = open(["repeat 3", "  log 1", "endrepeat"]);
  editor.startTyping({ step: id("repeat"), key: "times" });
  editor.type(" ");
  editor.leave();
  assert.match(editor.get().unsaved[0].why, /missing/);
});

test("a new step is written with a blank as its value", () => {
  const { editor, text } = open(['set $t as "a b"']);
  editor.openAdd({ list: "main", at: 1 });
  editor.pick("string.split");
  editor.type("$t");
  editor.take();
  editor.type(" ");
  assert.equal(editor.take(), true);
  assert.match(text(), /string\.split \$t " "/);
});

test("the name for how the model came to its answer is a name one makes, not a text", () => {
  const opened = open(["set $why as 1", "think into $answer", "  Say hello", "endthink", "log $answer"]);
  const { editor, id } = opened;
  editor.startTyping({ step: id("think"), key: "observe" });
  assert.deepEqual(editor.rows().slice(0, 1).map((row) => [row.kind, row.label, row.text]), [["here", "A new name", "$why2"]]);
  editor.type("reason");
  assert.deepEqual(editor.rows().map((row) => [row.kind, row.text]), [["here", "$reason"]], "no text in quotes, which the language does not take here");
  editor.take();
  assert.match(opened.text(), /^think observe \$reason into \$answer$/m);
  assert.deepEqual(editor.get().unsaved, []);
  // From here on it is a name like any other, and it is offered to the steps below.
  assert.ok(rows({ ...opened, id: (start) => id(start === "log 1" ? "log $answer" : start) }, "reas").includes("name $reason"));
});

const FIELDS = { type: "object", required: ["query"], properties: { query: { type: "string" }, offset: { type: "integer" }, sort: { enum: ["new", "old"] }, deep: { type: "boolean" } } };
const withDocs = withResources(
  withTools(catalog, toolSteps([{ id: "@a/docs", name: "Docs", resourceTypes: ["docs"], categories: {}, tools: [{ name: "@a/docs.add", description: "", category: "", scope: "resource", access: "change", paramsSchema: FIELDS, returnsSchema: {} }] }])),
  { nameOf: () => null, all: [{ id: "d-1", name: "Team docs", type: "docs" }, { id: "s-1", name: "Team site", type: "site" }] },
);

test("the Resource a tool works on is chosen by its name, and no other text is taken for one", () => {
  const { editor, id, text } = open(["$here = 1", '@a/docs.add "d-9" {query: "a"}'], { catalog: withDocs });
  editor.startTyping({ step: id("@a/docs.add"), key: "arg:0" });
  assert.deepEqual(editor.rows().slice(0, 1).map((row) => [row.label, row.text]), [["Team docs", '"d-1"']]);
  editor.type("team");
  assert.deepEqual(editor.rows().map((row) => row.label), ["Team docs"]);
  editor.type("nowhere");
  assert.ok(!editor.rows().some((row) => row.kind === "text"));
  editor.type("team");
  editor.take();
  assert.match(text(), /@a\/docs\.add "d-1" \{query: "a"\}/);
});

test("a field of a tool is typed like every value: nothing is written before, 0 stays, and it is checked", () => {
  const { editor, id, text, out } = open(['@a/docs.add "d-1"', "log 1"], { catalog: withDocs });
  const at = (name: string) => ({ step: id("@a/docs.add"), key: `arg:1.${name}` });
  const type = (name: string, typed: string) => (editor.startTyping(at(name), "panel"), editor.type(typed), editor.leave());
  // Looked at and left: no change, and nothing for undo.
  editor.startTyping(at("offset"), "panel");
  editor.leave();
  assert.equal(out.length, 0);
  type("offset", "0");
  assert.match(text(), /"d-1" \{offset: 0\}/);
  type("query", "a b");
  assert.match(text(), /\{offset: 0, query: "a b"\}/);
  type("offset", "ten");
  assert.match(text(), /offset: 0/);
  assert.match(editor.get().unsaved[0].why, /A number is needed/);
  editor.startTyping(at("offset"), "panel");
  editor.cancel();
  // Emptied it is gone, in one step.
  const before = out.length;
  type("offset", "");
  assert.equal(out.length, before + 1);
  assert.match(text(), /"d-1" \{query: "a b"\}/);
  editor.undo();
  assert.match(text(), /offset: 0/);
  editor.redo();
  editor.startTyping(at("sort"), "panel");
  assert.deepEqual(editor.rows().slice(0, 2).map((row) => row.text), ['"new"', '"old"']);
  editor.cancel();
  editor.startTyping(at("deep"), "panel");
  assert.deepEqual(editor.rows().slice(0, 2).map((row) => row.label), ["Yes", "No"]);
  editor.cancel();
  // The last one takes the object with it.
  editor.setValue(id("@a/docs.add"), "arg:1.query", null);
  assert.match(text(), /@a\/docs\.add "d-1"\n/);
});

test("a second approval gets a name of its own for what is chosen, and one that was waited for is given", () => {
  const { editor, id, text } = open(['approve "First?" choose "docs" into $docs', "  log $docs", "endapprove", 'approve "Third?"', "  log $site", "endapprove"], { catalog: withDocs });
  editor.openAdd({ list: editor.get().script.parts[0].list.id, at: 1 });
  editor.pick("approve");
  const draft = editor.get().unfinished[0].id;
  editor.setValue(draft, "choose", '"docs"');
  editor.setValue(draft, "question", '"Second?"');
  assert.match(text(), /approve "Second\?" choose "docs" into \$docs2/);
  editor.setValue(id('approve "Third?"'), "choose", '"site"');
  assert.match(text(), /approve "Third\?" choose "site" into \$site\n/);
  // Taken away and chosen once more it has the name the steps inside use.
  editor.setValue(id('approve "First?"'), "choose", null);
  editor.setValue(id('approve "First?"'), "choose", '"docs"');
  assert.match(text(), /approve "First\?" choose "docs" into \$docs\n/);
});
