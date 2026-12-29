import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../state/testing.ts";
import { idAtLine, linesOfIds, mayCloseQuotes, rangeOf, spotAfter, spotOf, typedInto, valueAtSpot } from "./code-lines.ts";

const SCRIPT = `# A note
log 1

if $a
  log 2

endif
def greet $name
  log $name
enddef
`;

test("a line of the code names its step, the innermost one", () => {
  const at = open(SCRIPT);
  const { script } = at.editor.get();
  const said = (line: number) => idAtLine(script, line);
  assert.equal(said(1), at.id("log 1"));
  assert.equal(said(2), at.id("log 1"));
  assert.equal(said(3), null);
  assert.equal(said(4), at.id("if $a"));
  assert.equal(said(5), at.id("log 2"));
  assert.equal(said(7), at.id("if $a"));
  assert.equal(said(8), at.id("def greet"));
  assert.equal(said(9), at.id("log $name"));
  assert.equal(said(99), null);
});

test("the lines of a step have its note, those of a function only its head", () => {
  const at = open(SCRIPT);
  const { script } = at.editor.get();
  assert.deepEqual(linesOfIds(script, [at.id("def greet"), at.id("log 1"), at.id("if $a")]), [{ from: 1, to: 2 }, { from: 4, to: 7 }, { from: 8, to: 8 }]);
  assert.deepEqual(linesOfIds(script, ["gone", "main"]), []);
});

test("the value at a place of the code: a whole value, one side of a condition, one item of a list, a name", () => {
  const text = 'log "a" $b\nif $a == "x"\n  math.add 1 [$c, 22] into $sum\nendif\nset $text as 1\n';
  const { script } = open(text).editor.get();
  const said = (words: string, more = 0) => {
    const span = valueAtSpot(script, spotOf(script, text.indexOf(words) + more));
    return span && text.slice(span.from, span.to);
  };
  assert.deepEqual([said("log"), said('"a"'), said("$b", 2)], [null, '"a"', "$b"]);
  assert.deepEqual([said("$a =="), said('"x"', 1), said("== ", 1)], ["$a", '"x"', '$a == "x"']);
  assert.deepEqual([said("$c"), said("22", 1), said("[$c"), said("$sum", 3)], ["$c", "22", "[$c, 22]", "$sum"]);
  assert.deepEqual([said("endif"), said("$text", 1)], [null, "$text"]);
});

test("a frame goes around a value on one line, and around none that goes over several", () => {
  const { script } = open("log 1\n  log $a\nlog [1,\n2]\n").editor.get();
  const at = script.text.indexOf("$a");
  assert.deepEqual(rangeOf(script, { from: at, to: at + 2 }), { from: { line: 2, column: 7 }, to: { line: 2, column: 9 } });
  assert.deepEqual(spotOf(script, 0), { line: 1, column: 1 });
  assert.equal(rangeOf(script, { from: at, to: script.text.length }), null);
  assert.equal(rangeOf(script, { from: at, to: at }), null);
});

test("when somebody else changes the script around the cursor, it stays with its step", () => {
  const at = open("log 1\nif $a\n  log 2\n  log 3\nendif\nlog 4\n");
  const before = at.editor.get().script;
  at.editor.receive("log 10\nlog 11\nif $a\n  log 2\n  log 5\n  log 3\nendif\nlog 40\n", "elsewhere");
  const after = at.editor.get().script;
  assert.deepEqual(spotAfter(before, after, { line: 3, column: 5 }), { line: 4, column: 5 });
  assert.deepEqual(spotAfter(before, after, { line: 4, column: 3 }), { line: 6, column: 3 });
  // The last line of a block stays its last line, however many steps have come into it.
  assert.deepEqual([spotAfter(before, after, { line: 2, column: 1 }), spotAfter(before, after, { line: 5, column: 6 })], [{ line: 3, column: 1 }, { line: 7, column: 6 }]);
  // Never behind the end of a line that got shorter.
  at.editor.receive("log 1\nif $a\n  log\nendif\n", "elsewhere");
  assert.deepEqual(spotAfter(before, at.editor.get().script, { line: 6, column: 4 }), null, "its step is gone");
});

test("the cursor stays in its line when a line that begins like it is put above", () => {
  const at = open('set $a as 1\nlog "one"\nlog "two"\nlog "three"\n');
  const before = at.editor.get().script;
  at.editor.receive('set $a as 1\nlog "one"\nlog "new"\nlog "two"\nlog "new 2"\nlog "three"\n', "elsewhere");
  const after = at.editor.get().script;
  for (const column of [1, 4, 6, 10]) assert.deepEqual(spotAfter(before, after, { line: 3, column }), { line: 4, column });
  assert.deepEqual(spotAfter(before, after, { line: 1, column: 3 }), { line: 1, column: 3 });
  assert.deepEqual(spotAfter(before, after, { line: 4, column: 2 }), { line: 6, column: 2 });
  assert.deepEqual(spotAfter(before, after, { line: 5, column: 1 }), { line: 7, column: 1 }, "the empty line at the end");
  // The line itself was changed: before the change the cursor stays, behind it, it moves with the letters.
  at.editor.receive('set $a as 1\nlog "one"\nlog "new"\nlog "2 or two"\nlog "new 2"\nlog "three"\n', "elsewhere");
  const own = at.editor.get().script;
  assert.deepEqual([spotAfter(after, own, { line: 4, column: 3 }), spotAfter(after, own, { line: 4, column: 10 })], [{ line: 4, column: 3 }, { line: 4, column: 15 }]);
});

test("what is typed in the code changes no line break of the other lines", () => {
  const text = "set $a as 1\r\nlog 1\r\nlog 2\nlog 3\n";
  const { script } = open(text).editor.get();
  const typed = (from: string, to: string) => typedInto(script, "set $a as 1\nlog 1\nlog 2\nlog 3\n".replace(from, to));
  assert.equal(typed("log 2", "log 22"), text.replace("log 2", "log 22"));
  assert.equal(typed("log 1\n", ""), text.replace("log 1\r\n", ""));
  assert.equal(typed("log 3\n", "log 3\nlog 4\n"), `${text}log 4${script.eol}`);
  assert.equal(typed("", ""), text);
  assert.equal(typedInto({ text: "log 1\nlog 2", eol: "\n" }, "log 1\r\nlog 3"), "log 1\nlog 3");
});

test("where a second quote may be put behind the one that is typed", () => {
  /** `|` is the cursor. */
  const may = (line: string) => mayCloseQuotes(line.replace("|", ""), line.indexOf("|") + 1);
  for (const line of ["log |", 'log "a"|', 'log |"a"', "log \"it's\"|", 'log "a # b"|']) assert.equal(may(line), true, line);
  // The next quote closes the text, or it is a letter of it.
  for (const line of ['log "|', 'log "a!|', 'log "a" "|', 'log "it\\"s|', "log 'a|", 'log "a|"', "log \"|'"]) assert.equal(may(line), false, line);
  for (const line of ["# say so it|", "log 1 # say |", "# |"]) assert.equal(may(line), false, line);
  // The editor has put the second one there itself. With one Backspace both go.
  for (const line of ['log "|"', "log '|'", 'log ["a", "|"]']) assert.equal(may(line), true, line);
});
