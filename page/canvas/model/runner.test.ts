import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { stopsOf } from "./runner.ts";

/*
 * What stands here was asked of the reference (robinpath-php) and of the runner. Whoever changes
 * `runner.ts` should ask them again with many more scripts: one wrong "no" keeps a person from a
 * harmless change, one wrong "yes" stops a whole workflow.
 */
const takes = (...all: string[]): void => all.forEach((text) => assert.deepEqual(stopsOf(`${text}\nlog 1\n`), [], text));
const stops = (text: string, at: string, why: RegExp): void => {
  const [stop, more] = stopsOf(`log 0\n${text}\nlog 1\n`);
  assert.ok(stop && !more, `${JSON.stringify(text)} should stop once`);
  assert.equal(`log 0\n${text}\nlog 1\n`.slice(stop.at).startsWith(at), true, `${JSON.stringify(text)} stops at ${JSON.stringify(text.slice(stop.at - 6))}`);
  assert.match(stop.why, why);
  assert.match(stop.why, /^["A-Z][^\n]*\.$/);
};

test("a list behind a name is a place in it, unless a word stands between them", () => {
  takes("set $r as [1, 2]", "set $r = [1, 2]", "var $r [1, 2]", "$r = [1, 2]", "set $r [0] 5", "set $r[$i + 1] 5", "default $r as []");
  stops("set $r [1, 2]", ",", /"as"/);
  stops('default $r ["a"]', "\n", /"as"/);
  stops("set $r []", "]", /"as"/);
  stops("var $r = 1", "=", /can not read "="/);
});

test("a step without brackets inside a value takes in everything behind it", () => {
  takes("math.max 1 2 # c", "$x = math.max 1 2", "if (math.max 1 2) then", "if math.max 1 2 > 1 then", "log math.abs(1) 2", "return (math.max 1 2) # c", "$x = [math.max 1 2, 3]");
  stops("if math.max 1 2 then", "then", /takes in everything/);
  stops("for $i in f 1 key $k", "key", /takes in everything/);
  stops("$x = math.max 1 2 # c", "#", /takes in everything/);
  stops("log hello into $x", "into", /takes in everything/);
  stops("repeat f 1 with", "with", /takes in everything/);
});

test("line breaks and comments inside of values", () => {
  takes("$x = [\n1,\n\n2\n]", "$x = {\na:\n1,\nb: 2\n}", "math.add(\n1,\n2\n)", '$x = "a\nb"', "log 1 \\\n 2", "log 1 # c");
  stops("$x = (1 +\n2)", "\n", /can not read the end of the line/);
  stops("$x = ($a\nand $b)", "\n", /on one line/);
  stops("$x = math.max(1,\n2)", "\n", /on one line/);
  stops("$x = [1, # one\n2]", "#", /comment/i);
});

test("names of fields, signs, and what stands behind an @", () => {
  takes("$x = {if: 1, repeat: 2, true: 3}", '$x = {"default": 1}', "log $a.catch", '@title "T"', "@tags {a: 1}", "@type number", "---\nany; thing!\n---", "think\nany; thing!\nendthink", 'log "é!"');
  stops("$x = {default: 1}", "default", /"default" is a word of the language/);
  stops("@tags [1]", "[", /Behind an "@"/);
  stops("@type key", "key", /Behind an "@"/);
  stops('remember "k"\nHello!\nendremember', "!", /does not know the sign "!"/);
  stops("think memory $x\nendthink", "$x", /can not read "\$x"/);
});

test("what is kept or said to a model needs its last word, also when it is short", () => {
  takes('remember "a" "b"\nendremember', 'remember "a"\n  the end of it\nendremember', 'unremember "a"\nendunremember', 'think\n  hello\nendthink', 'if $a then remember "a"\n  b\nendremember');
  stops('remember "a" "b"', 'remember "a"', /"endremember"/);
  stops('unremember "a"', "unremember", /"endunremember"/);
  stops('think "hello" into $x', "think", /"endthink"/);
  // Everything below a "think" is words for a model, so the last word of the text around it is never seen.
  stops('remember "a"\n  We think it is good\nendremember', 'remember "a"', /"think"/);
  stops('remember "a"\n  We think\n  so\nendremember\nthink\n  x\nendthink', 'remember "a"', /"think"/);
  takes('remember "a"\n  they rethink it\nendremember', 'remember "a"\n  # we think so\nendremember', 'remember "a"\n  say "think"\nendremember', 'remember "a"\n  think\n  x\nendthink\nendremember');
  // With a "think" of its own further down, the word is really missing.
  for (const text of ['remember "a" "b"\nthink\n  x\nendthink', 'think "a"\nlog 1']) assert.match(stopsOf(text)[0].why, /needs its last word/);
  assert.equal(stopsOf('think "a"\nthink "b"\n').length, 2);
  // The steps behind it are still looked at.
  assert.deepEqual(stopsOf('remember "a" "b"\nset $r [1, 2]\n').length, 2);
});

test("a quote mark alone in what is kept is told at that mark, whatever stands below", () => {
  const kept = 'remember "a"\n  it\'s fine\nendremember\n';
  for (const below of ["", "log 1\n", "log 'two'\n", kept, "think\n  it's\nendthink\n"]) {
    const [first, ...others] = stopsOf(kept + below);
    assert.deepEqual([first.from, first.at], [0, kept.indexOf("'")], below);
    assert.match(first.why, /takes the ' here .* never finds "endremember"/);
    assert.equal(others.length, below === kept ? 1 : 0, below);
  }
  // Two of them in the lines are a text of their own, and quotes around the whole line keep it as it is.
  takes('remember "a"\n  \'this\' and that\nendremember', 'remember "a"\n  "it\'s fine"\nendremember', 'remember "a"\n  # it\'s\nendremember', 'unremember "a"\n  \'b\'\nendunremember');
  stops('unremember "a"\n  isn\'t\nendunremember', "'t", /"endunremember"/);
});

test("several faults are found, each with its statement, and a long script takes no time", () => {
  const text = "log 1\nset $a [1, 2]\nif $x then set $b []\nlog 2\n";
  assert.deepEqual(stopsOf(text).map(({ from }) => text.slice(from).split("\n")[0]), ["set $a [1, 2]", "set $b []"]);
  const long = 'if $a > 1 then\n  math.add $a 1 into $b # c\nelse\n  $x = string.concat("a", $b.name)\nendif\n'.repeat(700);
  stopsOf(long);
  const start = performance.now();
  assert.deepEqual(stopsOf(long), []);
  assert.ok(performance.now() - start < 500, "it takes about 15 ms; this only catches a check that has become slow");
  for (const line of ['log "\n', "((", "[", "@a\n", "think\n", "f ", "not ", "$a[", "---\n"]) assert.doesNotThrow(() => stopsOf(line.repeat(5000)), line);
});
