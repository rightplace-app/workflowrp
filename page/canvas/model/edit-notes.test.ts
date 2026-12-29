import assert from "node:assert/strict";
import { test } from "node:test";
import { replaceStep, setDescription, setMark, setNote, setTail, setTitle, statementText, tailText } from "./edit-notes.ts";
import { idOf, lines, read, take, undone, whyOf } from "./edit-testing.ts";
import { findStep, readScript } from "./read.ts";

test("a note stands above the @ lines, and goes without a trace", () => {
  const script = read("log 0", '@title "T"', "log 1 # beside");
  const id = idOf(script, "log 1");
  const noted = take(script, setNote(script, id, "why\n\nand how "));
  assert.equal(noted.text, lines("log 0", "# why", "#", "# and how", '@title "T"', "log 1 # beside"));
  assert.equal(findStep(noted, id)?.note?.text, "why\n\nand how");
  assert.equal(take(noted, setNote(noted, id, "short")).text, lines("log 0", "# short", '@title "T"', "log 1 # beside"));
  assert.equal(take(noted, setNote(noted, id, null)).text, script.text);
  assert.equal(take(noted, setNote(noted, id, "  ")).text, script.text);
  const same = setNote(noted, id, "why\n\nand how");
  assert.deepEqual(same.ok && same.splices, []);
});

test("a note in a block is as far in as its step", () => {
  const script = readScript("if $a then\r\n\tlog 1\r\nendif\r\n");
  assert.equal(take(script, setNote(script, idOf(script, "log 1"), "a\nb")).text, "if $a then\r\n\t# a\r\n\t# b\r\n\tlog 1\r\nendif\r\n");
});

test("a step behind then gets a line of its own for its note", () => {
  const script = read("if $a then log 1");
  const after = take(script, setNote(script, idOf(script, "log 1"), "why"));
  assert.equal(after.text, lines("if $a then", "  # why", "  log 1", "endif"));
  assert.equal(idOf(after, "log 1"), idOf(script, "log 1"));
});

test("title, description, off", () => {
  const script = read("log 1");
  const id = idOf(script, "log 1");
  const titled = take(script, setTitle(script, id, 'Say "hi"'));
  assert.equal(titled.text, lines('@title "Say \\"hi\\""', "log 1"));
  assert.equal(findStep(titled, id)?.marks[0].text, 'Say "hi"');
  const off = take(titled, setMark(titled, id, "disabled", ""));
  assert.equal(off.text, lines('@title "Say \\"hi\\""', "@disabled", "log 1"));
  assert.equal(take(off, setTitle(off, id, "")).text, lines("@disabled", "log 1"));
  assert.equal(take(off, setMark(off, id, "disabled", null)).text, titled.text);
  assert.equal(take(script, setDescription(script, id, "d")).text, lines('@desc "d"', "log 1"));
  const long = read('@description "old"', "log 1");
  assert.equal(take(long, setDescription(long, idOf(long, "log 1"), "new")).text, lines('@description "new"', "log 1"));
  whyOf(setMark(script, id, "a b", ""));
  whyOf(setMark(script, id, "tag", "one\ntwo"));
});

test("a function has a note and a title, too", () => {
  const script = read("log 1", "", "def f", "  log 2", "enddef");
  const after = take(script, setNote(script, idOf(script, "def f"), "why"));
  assert.equal(after.text, lines("log 1", "", "# why", "def f", "  log 2", "enddef"));
  assert.equal(after.parts[1].note?.text, "why");
});

test("one line of code is replaced by one, and the step stays the same", () => {
  const script = read("# why", "log 1 # beside", "log 2");
  const id = idOf(script, "log 1");
  const edit = replaceStep(script, id, " math.add 1 2 into $x ");
  const after = take(script, edit);
  assert.equal(after.text, lines("# why", "math.add 1 2 into $x # beside", "log 2"));
  assert.deepEqual([findStep(after, id)?.kind, findStep(after, id)?.note?.text], ["call", "why"]);
  assert.equal(undone(script, edit), script.text);
  assert.equal(take(after, replaceStep(after, id, "log 1")).text, script.text);
});

test("several statements, half a statement or a comment is refused with its reason", () => {
  const script = read("$x = 1", "log 2");
  const id = idOf(script, "$x");
  assert.match(whyOf(replaceStep(script, id, "log 1\nlog 2")), /several steps/);
  assert.match(whyOf(replaceStep(script, id, "$x = ")), /missing/);
  assert.match(whyOf(replaceStep(script, id, "$x = [1, 2")), /never closed/);
  whyOf(replaceStep(script, id, "if $a then"));
  whyOf(replaceStep(script, id, "# only words"));
  whyOf(replaceStep(script, id, "def f\nenddef"));
  whyOf(replaceStep(script, id, "@title \"T\"\nlog 1"));
  whyOf(replaceStep(script, id, " "));
  whyOf(replaceStep(script, "nobody", "log 1"));
});

test("a block is edited without the indentation around it", () => {
  const script = read("for $x in $l", "  if $a then", "    log 1", "  endif", "endfor");
  const id = idOf(script, "if");
  assert.equal(statementText(script, id), "if $a then\n  log 1\nendif");
  const after = take(script, replaceStep(script, id, "if $a then\n  log 1\nelse\n  log 2\nendif"));
  assert.equal(after.text, lines("for $x in $l", "  if $a then", "    log 1", "  else", "    log 2", "  endif", "endfor"));
  assert.equal(idOf(after, "log 1"), idOf(script, "log 1"));
  const log = take(script, replaceStep(script, idOf(script, "log 1"), "if $b then\n  log 1\nendif"));
  assert.equal(log.text, lines("for $x in $l", "  if $a then", "    if $b then", "      log 1", "    endif", "  endif", "endfor"));
  assert.equal(idOf(log, "if $b"), idOf(script, "log 1"));
});

test("a group that has its title beside do keeps it there", () => {
  const script = read('do "Load"', "  log 1", "enddo");
  const id = idOf(script, "do");
  assert.equal(take(script, setTitle(script, id, "Read")).text, script.text.replace("Load", "Read"));
  assert.equal(take(script, setTitle(script, id, null)).text, lines("do", "  log 1", "enddo"));
});

test("the steps in a block that is written anew are found again", () => {
  const script = read("log 0", "for $x in $l", "  show 1", "  show 2", "  # why", "  show 3", "endfor");
  const id = idOf(script, "for");
  const [one, two, three] = [1, 2, 3].map((which) => idOf(script, `show ${which}`));
  const anew = (...all: string[]) => {
    const after = take(script, replaceStep(script, id, all.join("\n")));
    assert.equal(after.text, lines("log 0", ...all));
    assert.equal(idOf(after, "for"), id);
    return after;
  };
  const more = anew("for $x in $l", "  show 1", "  show 5", "  show 2", "  # why", "  show 3", "endfor");
  assert.deepEqual([1, 2, 3].map((which) => idOf(more, `show ${which}`)), [one, two, three]);
  const other = anew("for $x in $other", "  # why", "  show 3", "  show 2", "  show 1", "endfor");
  assert.deepEqual([1, 2, 3].map((which) => idOf(other, `show ${which}`)), [one, two, three]);
  const fewer = anew("for $x in $l", "  show 12", "  # why", "  show 3", "endfor");
  assert.equal(idOf(fewer, "show 3"), three);
  const deeper = anew("for $x in $l", "  if $x then", "    show 1", "    show 2", "  endif", "  # why", "  show 3", "endfor");
  assert.deepEqual([1, 2, 3].map((which) => idOf(deeper, `show ${which}`)), [one, two, three]);
  const alone = take(script, replaceStep(script, id, "show 1"));
  assert.equal(idOf(alone, "show 1"), id);
});

test("an @ line takes only what the language can read there", () => {
  const script = read("log 1");
  const id = idOf(script, "log 1");
  for (const args of ['"T"', "3", "true", "$x", "fast", '"a" "b"']) take(script, setMark(script, id, "tags", args));
  for (const args of ['["a", "b"]', "key", "f(1)", '"a', "# c"]) whyOf(setMark(script, id, "tags", args));
  assert.match(whyOf(setMark(script, id, "tags", '["a"]')), /Behind an "@"/);
});

test("the comment behind a step can be written anew and taken away", () => {
  const script = read('log "x" # why so', "log 2");
  const id = idOf(script, "log");
  assert.equal(tailText(script, findStep(script, id)!), "why so");
  const changed = take(script, setTail(script, id, "because"));
  assert.equal(changed.text, lines('log "x" # because', "log 2"));
  assert.equal(take(changed, setTail(changed, id, null)).text, lines('log "x"', "log 2"));
  assert.equal(take(changed, setTail(changed, id, " ")).text, lines('log "x"', "log 2"));
});

test("a line that is typed with another comment behind it takes the place of the old one", () => {
  const script = read('log "x" # why so', "log 2");
  const id = idOf(script, "log");
  assert.equal(take(script, replaceStep(script, id, 'log "y" # another')).text, lines('log "y" # another', "log 2"));
  assert.equal(take(script, replaceStep(script, id, 'log "y"')).text, lines('log "y" # why so', "log 2"), "a comment that was not typed stays");
});
