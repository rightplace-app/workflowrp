import assert from "node:assert/strict";
import { test } from "node:test";
import { countSteps, findStep, lineAt, listsOf, placeOfStep, readScript, stepsOf, textOf, walk } from "./read.ts";
import type { Expr, List, Mark, NameRef, Note, Script, Span, Step, Way } from "./types.ts";

/* ------------------------------------------------------- what a test sees */

/** The only step of a script. */
function only(text: string): { step: Step; script: Script; at: (span: Span) => string } {
  const script = readScript(text);
  assert.equal(script.parts[0].list.items.length, 1, text);
  return { step: script.parts[0].list.items[0] as Step, script, at: (span) => textOf(script, span) };
}

/** `call log`, and for each slot its key and exactly the letters it covers. */
function said(text: string, step: Step): string {
  const cut = (span: Span) => text.slice(span.from, span.to);
  const parts = [step.kind, cut(step.word), ...step.slots.map((slot) => `${slot.key}=${cut(slot.span)}`)];
  if (step.makes.length > 0) parts.push(`makes ${step.makes.map((name) => cut(name.span)).join(" ")}`);
  if (step.result) parts.push(`-> ${cut(step.result.span)}`);
  return parts.join(" | ");
}

/** A list as lines: what each step is, its ways and what they hold, two spaces further in for each block. */
function tree(script: Script, list: List, indent = ""): string[] {
  const lines: string[] = [];
  for (const item of list.items) {
    if (item.type === "section") lines.push(`${indent}# ${item.text}`);
    else if (item.type === "definition") lines.push(`${indent}def ${script.parts.find((part) => part.id === item.part)!.name}`);
    else {
      lines.push(`${indent}${item.kind === "code" ? `code ${JSON.stringify(textOf(script, item.text))}` : said(script.text, item)}`);
      for (const way of item.ways) {
        const cond = way.cond ? ` ${textOf(script, way.cond.span)}` : "";
        const makes = way.makes.map((name) => ` ${textOf(script, name.span)}`).join("");
        lines.push(`${indent} ${way.kind}${cond}${makes}${way.result ? ` -> ${textOf(script, way.result.span)}` : ""}`, ...tree(script, way.list, `${indent}  `));
      }
    }
  }
  return lines;
}
const main = (text: string): string[] => {
  const script = checked(readScript(text));
  return tree(script, script.parts[0].list);
};
const problems = (text: string): string[] => checked(readScript(text)).problems.map((problem) => problem.text);

/* ------------------------------------------ the promises about places */

/**
 * Everybody who changes a script trusts these: every place lies inside its owner, neighbours do not
 * overlap, and no letter of a script is outside of all steps, headings and ways.
 */
function checked(script: Script): Script {
  const { text } = script;
  const ids = new Set<string>();
  const fail = (why: string, span: Span): never => assert.fail(`${why}: ${JSON.stringify(text.slice(span.from, span.to))} in ${JSON.stringify(text)}`);
  const inside = (span: Span, owner: Span, why: string) => {
    if (span.from > span.to || span.from < owner.from || span.to > owner.to) fail(`${why} outside of its owner`, span);
  };
  const blank = (from: number, to: number, why: string) => {
    if (text.slice(from, to).replace(/\\(?=\r?\n|$)/g, "").trim() !== "") fail(why, { from, to });
  };
  const fresh = (id: string) => {
    assert.ok(!ids.has(id), `the id ${id} is used twice`);
    ids.add(id);
  };
  const name = (ref: NameRef | null, owner: Span) => {
    if (!ref) return;
    inside(ref.span, owner, "name");
    assert.equal(textOf(script, ref.span), ref.name + ref.path);
  };
  const value = (expr: Expr, owner: Span) => {
    inside(expr.span, owner, "value");
    if (expr.type === "code") return;
    if (expr.span.from === expr.span.to || /^\s|\s$/.test(textOf(script, expr.span))) fail("a value with blanks around it", expr.span);
    let at = expr.span.from;
    for (const child of childrenOf(expr)) {
      if (child.span.from < at) fail("values overlap", child.span);
      value(child, expr.span);
      at = child.span.to;
    }
  };
  const above = (owner: { note: Note | null; marks: Mark[] }, lines: Span, head: Span) => {
    if (owner.note) {
      inside(owner.note.span, { from: lines.from, to: Math.max(head.from, lines.from) }, "note");
      assert.equal(text[owner.note.span.from], "#");
    }
    let at = lines.from;
    for (const mark of owner.marks) {
      inside(mark.span, { from: at, to: lines.to }, "@ line");
      assert.equal(text[mark.span.from], "@");
      at = mark.span.to;
    }
  };
  const list = (found: List, owner: Span, inline: boolean) => {
    fresh(found.id);
    inside(found.inside, owner, "inside of a list");
    assert.match(found.indent, /^[ \t]*$/);
    let at = found.inside.from;
    for (const item of found.items) {
      fresh(item.id);
      inside(item.lines, { from: at, to: found.inside.to }, "item");
      blank(at, item.lines.from, "between two items stands something");
      if (!inline && item.lines.from > 0 && text[item.lines.from - 1] !== "\n") fail("an item that begins in the middle of a line", item.lines);
      if (!inline && item.lines.to < text.length && text[item.lines.to - 1] !== "\n") fail("an item that ends in the middle of a line", item.lines);
      at = item.lines.to;
      if (item.type === "step") step(item, inline);
      if (item.type === "definition") assert.deepEqual(script.parts.find((part) => part.id === item.part)?.lines, item.lines);
    }
    blank(at, found.inside.to, "below the last item stands something");
  };
  const step = (found: Step, inline: boolean) => {
    inside(found.text, found.lines, "text");
    inside(found.head, found.text, "head");
    inside(found.word, found.text, "word");
    assert.equal(found.head.from, found.text.from);
    if (/^\s|\s$/.test(textOf(script, found.text))) fail("a step with blanks around it", found.text);
    above(found, found.lines, found.text);
    if (found.tail) inside(found.tail, found.lines, "comment");
    const behind = text.slice(found.text.to, found.lines.to).replace(/\\(?=\r?\n|$)/g, "").trim();
    if (!inline && behind !== "" && behind[0] !== "#") fail("something behind the step belongs to nobody", found.lines);
    const isText = ["think", "remember", "forget"].includes(found.kind);
    let at = found.head.from;
    for (const slot of [...found.slots].sort((a, b) => a.span.from - b.span.from)) {
      inside(slot.span, { from: at, to: isText ? found.text.to : found.head.to }, `slot ${slot.key}`);
      assert.deepEqual(slot.expr.span, slot.span);
      value(slot.expr, slot.span);
      at = slot.span.to;
    }
    name(found.result, found.head);
    for (const made of found.makes) name(made, found.head);
    if (found.end) assert.equal(found.end.to, found.text.to);
    ways(found);
  };
  const ways = (found: Step) => {
    let at = found.kind === "together" ? found.head.to : found.ways[0]?.lines.from;
    found.ways.forEach((way: Way, index) => {
      assert.equal(way.id, `${found.id}/${index}`);
      assert.equal(way.list.id, way.id);
      inside(way.lines, { from: at, to: found.lines.to }, "way");
      if (found.kind !== "together") blank(at, way.lines.from, "between two ways stands something");
      at = way.lines.to;
      inside(way.head, way.lines, "head of a way");
      if (way.cond) value(way.cond.expr, way.head);
      for (const made of way.makes) name(made, way.head);
      name(way.result, way.head);
      above(way, way.lines, way.head.from === way.head.to ? way.lines : way.head);
      list(way.list, way.lines, way.inline);
    });
  };
  assert.deepEqual(script.parts[0].lines, { from: 0, to: text.length });
  for (const part of script.parts) {
    if (part.head) inside(part.head, part.lines, "head of a part");
    if (part.nameSpan) inside(part.nameSpan, part.head!, "name of a part");
    for (const param of part.params) name(param, part.head!);
    if (part.head) above(part, part.lines, part.head);
    list(part.list, part.lines, false);
  }
  for (const problem of script.problems) inside(problem.span, script.parts[0].lines, "problem");
  return script;
}

function childrenOf(expr: Expr): Expr[] {
  switch (expr.type) {
    case "list": return expr.items;
    case "object": return expr.entries.map((entry) => entry.value);
    case "binary": return [expr.left, expr.right];
    case "not": case "minus": return [expr.value];
    case "group": return [expr.inner];
    case "call": return expr.args;
    default: return [];
  }
}

/* --------------------------------------------------------- calls and names */

test("a call in both ways of writing, with its values and its result", () => {
  assert.deepEqual(main(`math.add $a 1 into $sum`), ["call | math.add | arg:0=$a | arg:1=1 | -> $sum"]);
  assert.deepEqual(main(`math.add($a, 1) into $r.total`), ["call | math.add | arg:0=$a | arg:1=1 | -> $r.total"]);
  assert.deepEqual(main(`log`), ["call | log"]);
  assert.equal(only("log(1)").step.form, "brackets");
  assert.equal(only("log 1").step.form, "command");
});

test("a result can go under a key with a blank in it, but not under one that is worked out", () => {
  assert.deepEqual(main(`string.trim $a into $row["First name"]`), [`call | string.trim | arg:0=$a | -> $row["First name"]`]);
  assert.deepEqual(main(`log 1 into $row['a b'][0].c`), [`call | log | arg:0=1 | -> $row['a b'][0].c`]);
  for (const text of [`log 1 into $x[$i + 1]`, `log 1 into $x.y["a b"]`, `log 1 into $x["k"]["a b"]`, `$row["a b"] = 5`]) assert.deepEqual(main(text), [`code ${JSON.stringify(text)}`], text);
});

test("values with a name, and one without between them", () => {
  assert.deepEqual(main(`http.get url="https://a.b" $n=5 "x" into $page`), [`call | http.get | named:url="https://a.b" | named:n=5 | arg:0="x" | -> $page`]);
  assert.deepEqual(main(`$page = http.get(url="a",\n  tries=2)`), [`call | http.get | named:url="a" | named:tries=2 | -> $page`]);
});

test("a call whose result gets a name on the left is the same step as one with into", () => {
  for (const text of ["$sum = math.add $a 1", "$sum = math.add($a, 1)", "set $sum as math.add $a 1", "set $sum = math.add($a, 1)"]) {
    assert.deepEqual(main(text), ["call | math.add | arg:0=$a | arg:1=1 | -> $sum"], text);
  }
  // A calculation with a call in it is a value, not a call.
  assert.deepEqual(main("$x = math.add(1, 2) + 1"), ["set | = | value=math.add(1, 2) + 1 | -> $x"]);
});

test("-1 beside a value is a value of its own", () => {
  assert.deepEqual(main("log $a -1"), ["call | log | arg:0=$a | arg:1=-1"]);
  assert.deepEqual(main("log $a - 1"), ["call | log | arg:0=$a - 1"]);
});

test("the language ends a call at its bracket; a line that goes on there is not guessed", () => {
  assert.deepEqual(main("log ($a + 1)"), ["call | log | arg:0=$a + 1"]);
  assert.deepEqual(main("log ($a + 1) * 2"), [`code "log ($a + 1) * 2"`]);
});

test("a call that hands each value to steps", () => {
  assert.deepEqual(main("array.map $orders into $names with $order $i\n  return $order.name\nendwith"), ["call | array.map | arg:0=$orders | -> $names", " body $order $i", "  return | return | value=$order.name"]);
  assert.deepEqual(main("string.repeat 3 with $i\n  log $i\nendwith"), ["call | string.repeat | arg:0=3", " body $i", "  call | log | arg:0=$i"]);
});

test("every way to give a name a value", () => {
  assert.deepEqual(main("$x = 5"), ["set | = | value=5 | -> $x"]);
  assert.deepEqual(main("set $rows[$i + 1] as 5"), ["set | set | value=5 | -> $rows[$i + 1]"]);
  assert.deepEqual(main("$order.lines[0].total = $a + 1"), ["set | = | value=$a + 1 | -> $order.lines[0].total"]);
  for (const text of ["set $x as 5", "set $x to 5", "set $x = 5", "set $x 5"]) assert.deepEqual(main(text), ["set | set | value=5 | -> $x"], text);
  assert.deepEqual(main(`set $x as $y "none"`), [`set | set | value=$y | fallback="none" | -> $x`]);
  assert.deepEqual(main("default $x as 5\nconst $c 5\nvar $v"), ["set | default | value=5 | -> $x", "set | const | value=5 | -> $c", "set | var | -> $v"]);
  assert.deepEqual(main("set $x [1, 2]\nset $x [0] 5\nset $x as [0] 5"), ["set | set | value=[1, 2] | -> $x", `code "set $x [0] 5"`, "set | set | value=[0] | fallback=5 | -> $x"], "a list behind a name, or a place in it");
  assert.deepEqual(["$x = 5", "set $x 5", "default $x 5", "const $x 5", "var $x 5"].map((text) => only(text).step.form), ["assign", "set", "default", "const", "var"]);
});

/* ------------------------------------------------------------------ blocks */

test("if with all its ways, and exactly the lines of each", () => {
  const text = `if $a > 1 then # big\n  log 1\nelseif $a == 1\n  log 2\nelse\n  log 3\nendif # done\n`;
  assert.deepEqual(main(text), ["if | if", " then $a > 1", "  call | log | arg:0=1", " elseif $a == 1", "  call | log | arg:0=2", " else", "  call | log | arg:0=3"]);
  const { step, at } = only(text);
  assert.equal(at(step.head), "if $a > 1 then");
  assert.equal(at(step.tail!), "# big");
  assert.equal(at(step.end!), "endif");
  assert.equal(at(step.text), text.slice(0, text.indexOf(" # done")));
  assert.equal(at(step.lines), text);
  assert.deepEqual(step.ways.map((way) => at(way.lines)), ["if $a > 1 then # big\n  log 1\n", "elseif $a == 1\n  log 2\n", "else\n  log 3\n"]);
  assert.deepEqual(step.ways.map((way) => at(way.head)), ["if $a > 1 then", "elseif $a == 1", "else"]);
  assert.deepEqual(step.ways.map((way) => at(way.list.inside)), ["  log 1\n", "  log 2\n", "  log 3\n"]);
});

test("if on one line: each way has one step and no line of its own", () => {
  const text = "if $a then log(1) else $x = 2 # c";
  assert.deepEqual(main(text), ["if | if", " then $a", "  call | log | arg:0=1", " else", "  set | = | value=2 | -> $x"]);
  const { step, at } = only(text);
  assert.equal(step.form, "inline");
  assert.deepEqual(step.ways.map((way) => [way.inline, at(way.head), at(way.list.items[0].lines)]), [[true, "if $a then", "log(1)"], [true, "else", "$x = 2"]]);
  assert.deepEqual(main("if $a then if $b then log(1) else log(2)"), ["if | if", " then $a", "  if | if", "   then $b", "    call | log | arg:0=1", "   else", "    call | log | arg:0=2"]);
  assert.deepEqual(main("iftrue log 1\niffalse log 2"), ["if | iftrue", " then", "  call | log | arg:0=1", "if | iffalse", " then", "  call | log | arg:0=2"]);
  assert.deepEqual(main("iffalse\n  log 1\nlog 2"), ["if | iffalse", " then", "  call | log | arg:0=1", "call | log | arg:0=2"], "the step may stand on the next line");
  assert.equal(only("if $a then # nothing yet\nendif").step.form, "block");
});

test("else if in two words is an if inside of else, with an endif of its own", () => {
  assert.deepEqual(main("if $a\n  log 1\nelse if $b\n  log 2\nendif\nendif"), ["if | if", " then $a", "  call | log | arg:0=1", " else", "  if | if", "   then $b", "    call | log | arg:0=2"]);
  assert.deepEqual(problems("if $a\n  log 1\nelse if $b\n  log 2\nendif"), [`The "if" of line 1 is never closed: the "else if" of line 3 begins a second "if" that needs an endif of its own. In one word, "elseif", it does not.`]);
});

test("loops", () => {
  assert.deepEqual(main("for $order in $orders key $i\n  log $order\nendfor"), ["for | for | list=$orders | makes $order $i", " body", "  call | log | arg:0=$order"]);
  assert.deepEqual(main("for $i from 1 to $n - 1 by 2\n  break\nendfor"), ["count | for | from=1 | to=$n - 1 | by=2 | makes $i", " body", "  break | break"]);
  assert.deepEqual(main("for $i from 1 to 9 step 3\nendfor"), ["count | for | from=1 | to=9 | by=3 | makes $i", " body"]);
  assert.deepEqual(main("while $a < 3 and not $b\n  continue\nendwhile"), ["while | while | cond=$a < 3 and not $b", " body", "  continue | continue"]);
});

test("repeat with … endwith is a loop of its own", () => {
  const steps = "  call | log | arg:0=1";
  assert.deepEqual(main("repeat 3 with\n  log 1\nendwith"), ["repeat | repeat | times=3", " body", steps]);
  assert.deepEqual(main("repeat $n + 1 with $i $last # c\n  log 1\nendwith"), ["repeat | repeat | times=$n + 1", " body $i $last", steps]);
  // The result has a name before "with" or behind it. It is the same name, so it is told once.
  for (const head of ["repeat 3 into $r with $i", "repeat 3 with $i into $r"]) assert.deepEqual(main(`${head}\n  log 1\nendwith`), ["repeat | repeat | times=3 | -> $r", " body $i", steps]);
  assert.equal(only("repeat 3 with\nendwith").step.form, "with");
  assert.deepEqual(main("repeat ($n + 1) into $r with $i\n  log 1\nendwith"), ["repeat | repeat | times=($n + 1) | -> $r", " body $i", steps]);
  assert.deepEqual(problems("repeat 3 with\n  log 1\nendwith"), []);
  // Written like a call, or with two names for the result: it stays a call that hands its values to steps.
  assert.deepEqual(main("repeat(3) with $i\n  log 1\nendwith"), ["call | repeat | arg:0=3", " body $i", steps]);
  assert.deepEqual(main("repeat 3 into $r with $i into $q\n  log 1\nendwith"), ["call | repeat | arg:0=3 | -> $r", " body $i -> $q", steps]);
  assert.deepEqual(main(`repeat "x" 3 with $i\n  log 1\nendwith`), [`call | repeat | arg:0="x" | arg:1=3`, " body $i", steps]);
  // Without steps it is an ordinary call, and so is a step of a module that has the same name.
  assert.deepEqual(main("repeat 3\nlog 1"), ["call | repeat | arg:0=3", "call | log | arg:0=1"]);
  assert.deepEqual(main(`string.repeat "ab" 3 into $s`), [`call | string.repeat | arg:0="ab" | arg:1=3 | -> $s`]);
});

test("the language has no endrepeat: the loop is shown, and what is wrong is said without locking anything", () => {
  const text = "log 0\nrepeat 3 # three\n  log 1\nendrepeat\n";
  assert.deepEqual(main(text), ["call | log | arg:0=0", "repeat | repeat | times=3", " body", "  call | log | arg:0=1"]);
  const { problems: found } = readScript(text);
  assert.deepEqual(found.map(({ line, locks, text: say }) => [line, locks, say]), [[2, false, `The language has no "endrepeat": write "repeat 3 with" in line 2 and "endwith" in line 4 instead.`]]);
  assert.equal(stepsOf(readScript(text).parts[0].list)[1].form, "endrepeat");
  // Only the last line is wrong here, so that is the line the message is about.
  const named = "repeat 3 with $i\n  log $i\nendrepeat";
  assert.deepEqual(readScript(named).problems.map(({ line, span, locks, text: say }) => [line, named.slice(span.from, span.to), locks, say]), [[3, "endrepeat", false, `The language has no "endrepeat": write "endwith" in line 3 instead.`]]);
  assert.deepEqual(main("repeat 3 with $i\n  log 1\nendrepeat\nlog 2"), ["repeat | repeat | times=3", " body $i", "  call | log | arg:0=1", "call | log | arg:0=2"]);
  // Without any end the steps have no certain place, so that still locks.
  assert.deepEqual(readScript("repeat 3\n  log 1\nlog 2").problems.map(({ locks, text: say }) => [locks, say]), [[true, `The "repeat" of line 1 is never closed: it needs "with" at the end of its line, and endwith is missing.`]]);
  assert.deepEqual(problems("repeat 3 with\n  log 1\nlog 2"), [`The "repeat" of line 1 is never closed: endwith is missing.`]);
});

test("do as a group, and the three ways to catch a failure", () => {
  assert.deepEqual(main(`do $a into $x\n  return $a\nenddo`), ["group | do | -> $x", " body $a", "  return | return | value=$a"]);
  assert.deepEqual(main(`do "Load it"\nenddo`), [`group | do | title="Load it"`, " body"]);
  const forms = ["do\n  log 1\ncatch $e\n  log $e\nenddo", "do catch $e\n  log 1\nenddo", "catch $e\n  log $e\nendcatch"];
  assert.deepEqual(forms.map((text) => only(text).step.form), ["do", "head", "catch"]);
  assert.deepEqual(main(forms[0]), ["try | do", " try", "  call | log | arg:0=1", " catch $e", "  call | log | arg:0=$e"]);
  assert.deepEqual(main(forms[1]), ["try | do | makes $e", " try", "  call | log | arg:0=1"]);
  assert.deepEqual(main(forms[2]), ["try | catch", " catch $e", "  call | log | arg:0=$e"]);
});

test("together: each do is a lane, and each other step is one, too", () => {
  const text = "together\n  # First\n  do $a into $x\n    log 1\n    log 2\n  enddo\n  log 3\nendtogether";
  assert.deepEqual(main(text), ["together | together", " lane $a -> $x", "  call | log | arg:0=1", "  call | log | arg:0=2", " lane", "  call | log | arg:0=3"]);
  const { step, at } = only(text);
  assert.equal(step.ways[0].note!.text, "First");
  assert.equal(at(step.ways[0].head), "do $a into $x");
  assert.equal(at(step.ways[0].lines), "  # First\n  do $a into $x\n    log 1\n    log 2\n  enddo\n");
  assert.equal(at(step.ways[1].head), "");
  assert.equal(at(step.ways[1].lines), "  log 3\n");
});

test("a block inside of blocks keeps its depth", () => {
  const text = "for $o in $all\n  if $o.paid\n    do\n      log $o\n    enddo\n  endif\nendfor\nlog 1";
  const script = checked(readScript(text));
  const depth: string[] = [];
  walk(script.parts[0], (step, _list, index, up) => depth.push(`${step.name} ${index} in ${up?.name ?? "-"}`));
  assert.deepEqual(depth, ["for 0 in -", "if 0 in for", "do 0 in if", "log 0 in do", "log 1 in -"]);
});

test("a block with a condition that cannot be read stays a block; its place holds the text", () => {
  const text = "if $a ~ 5\n  log 1\nendif\nwhile\nendwhile";
  assert.deepEqual(main(text), ["if | if", " then $a ~ 5", "  call | log | arg:0=1", "while | while | cond=", " body"]);
  assert.equal(only("if $a ~ 5\nendif").step.ways[0].cond!.expr.type, "code");
});

/* ------------------------------------------------------- the other sentences */

test("return, events and import", () => {
  assert.deepEqual(main("return\nreturn $a + 1"), ["return | return", "return | return | value=$a + 1"]);
  assert.deepEqual(main(`emit "order.paid" $order 5\ntrigger paid`), [`emit | emit | event="order.paid" | arg:0=$order | arg:1=5`, "emit | trigger | event=paid"]);
  assert.deepEqual(main(`import "lib/prices" as prices`), [`import | import | path="lib/prices" | alias=prices`]);
});

test("ask is one line, approve has steps inside", () => {
  assert.deepEqual(main(`ask "Which?" from "Kai" as json like {a: 1} into $x\nlog 1`), [`ask | ask | question="Which?" | agent="Kai" | as=json | like={a: 1} | -> $x`, "call | log | arg:0=1"]);
  assert.deepEqual(main(`approve "Send?" "3 letters"\n  log 1\nendapprove`), [`approve | approve | question="Send?" | detail="3 letters"`, " body", "  call | log | arg:0=1"]);
});

test("think, remember and unremember hold lines of text", () => {
  const text = `think "claude" into $answer # c\n\n  It's (this) # not a comment\n    twice\n\nendthink`;
  assert.deepEqual(main(text), [`think | think | model="claude" | text=  It's (this) # not a comment\n    twice | -> $answer`]);
  const { step, at } = only(text);
  assert.equal(at(step.head), `think "claude" into $answer`);
  assert.equal(at(step.tail!), "# c");
  assert.equal(at(step.end!), "endthink");
  assert.deepEqual(main(`think "Say hello" into $a\nremember "key" $a\nunremember "key"`), [`think | think | text="Say hello" | -> $a`, `remember | remember | key="key" | text=$a`, `forget | unremember | key="key"`]);
  assert.deepEqual(main(`remember "key"\n  a b\nendremember`), [`remember | remember | key="key" | text=  a b`]);
  assert.equal(only("think\nendthink").step.slots[0].key, "text");
});

test("a value alone on a line", () => {
  assert.deepEqual(main(`"hello"\n$a.b\n[1, 2]\n$a + 1`), [`value | "hello" | value="hello"`, "value | $a.b | value=$a.b", "value | [1, 2] | value=[1, 2]", "value | $a + 1 | value=$a + 1"]);
});

test("what is not understood completely stays one piece of text", () => {
  for (const text of ["log $a ~ 5", "$x = = 5", "for foo bar\n  log 1\nendfor", "def f($a)\n  log 1\nenddef", "---\nabc\n---", "break log 1", "a.b.c", "if $a\n  log 1\nendif log 2", "do log 1 enddo", "endless and more", "not $a", "$a as 5", "$a[$i + 1] = 5", "emit order.paid", "on order.paid\nendon", "do $a catch $e\n  log 1\nenddo", "iftrue do\n  log 1\nenddo"]) {
    assert.deepEqual(main(text), [`code ${JSON.stringify(text)}`], text);
  }
});

/* -------------------------------------------------------- functions, events */

test("a function and an event are parts of their own, and the list knows where they stand", () => {
  const text = `log 1\n\n# Makes it\n@desc "One invoice"\ndef makeInvoice $order $number\n  return $order\nenddef\non "order.paid"\n  log $1\nendon\nlog 2\n`;
  const script = checked(readScript(text));
  assert.deepEqual(tree(script, script.parts[0].list), ["call | log | arg:0=1", "def makeInvoice", "def order.paid", "call | log | arg:0=2"]);
  const [, def, on] = script.parts;
  assert.deepEqual([def.kind, def.name, textOf(script, def.nameSpan!), def.params.map((p) => p.name)], ["def", "makeInvoice", "makeInvoice", ["$order", "$number"]]);
  assert.equal(def.note!.text, "Makes it");
  assert.equal(def.marks[0].text, "One invoice");
  assert.equal(textOf(script, def.lines), text.slice(text.indexOf("# Makes"), text.indexOf("on \"")));
  assert.deepEqual([on.kind, on.name, textOf(script, on.nameSpan!)], ["on", "order.paid", `"order.paid"`]);
  assert.deepEqual(tree(script, on.list), ["call | log | arg:0=$1"]);
});

test("a function inside a block stands in the list of that block", () => {
  const script = checked(readScript("if $a\n  def f\n    log 1\n  enddef\n  f\nendif"));
  assert.deepEqual(tree(script, script.parts[0].list), ["if | if", " then $a", "  def f", "  call | f"]);
  assert.equal(countSteps(script.parts[0]), 2);
  assert.equal(countSteps(script.parts[1]), 1);
});

/* ------------------------------------------------------- notes and headings */

test("a comment right above a step is its note; with an empty line below it is a heading", () => {
  const text = "# The top\n\n# Load\n#  all of it\nlog 1 # here\n\n# Later\n";
  const script = checked(readScript(text));
  assert.deepEqual(tree(script, script.parts[0].list), ["# The top", "call | log | arg:0=1", "# Later"]);
  const [step] = stepsOf(script.parts[0].list);
  assert.equal(step.note!.text, "Load\n all of it");
  assert.equal(textOf(script, step.note!.span), "# Load\n#  all of it");
  assert.equal(textOf(script, step.lines), "# Load\n#  all of it\nlog 1 # here\n");
  assert.equal(textOf(script, step.tail!), "# here");
});

test("a comment at the end of a block is a heading of that block", () => {
  assert.deepEqual(main("if $a\n  log 1\n  # to do\nendif"), ["if | if", " then $a", "  call | log | arg:0=1", "  # to do"]);
});

test("a comment above else speaks of else when it stands as far out as else", () => {
  const out = only("if $a\n  log 1\n# otherwise\nelse\n  log 2\nendif").step;
  assert.equal(out.ways[1].note!.text, "otherwise");
  assert.equal(out.ways[0].list.items.length, 1);
  const further = only("if $a\n  log 1\n  # more\nelse\n  log 2\nendif").step;
  assert.equal(further.ways[1].note, null);
  assert.equal(further.ways[0].list.items[1].type, "section");
});

test("a comment above else is its note, too, when the way above stands on one line", () => {
  const { step } = only("if $a\n  log 1\nelseif $b then log 2\n# otherwise\nelse\n  log 3\nendif");
  assert.deepEqual(step.ways.map((way) => [way.kind, way.inline, way.note?.text ?? null]), [["then", false, null], ["elseif", true, null], ["else", false, "otherwise"]]);
});

test("a comment further out than the steps does not say how far in new steps go", () => {
  const { step } = only("for $a in $b\n# log 0\n    log 1\nendfor");
  assert.equal(step.ways[0].list.indent, "    ");
});

test("@ lines belong to the next step, over empty lines and comments", () => {
  const { step, at } = only(`# Note\n@title "Load"\n@retry 3 "x"\n\nlog 1`);
  assert.equal(step.note!.text, "Note");
  assert.deepEqual(step.marks.map((mark) => [mark.name, mark.args, mark.text]), [["title", `"Load"`, "Load"], ["retry", `3 "x"`, null]]);
  assert.equal(at(step.marks[1].span), `@retry 3 "x"`);
  assert.equal(only("@a\n# between\nlog 1").step.note!.text, "between");
  assert.deepEqual(main("if $a\n  @a\n  @b\nendif"), ["if | if", " then $a", `  code "@a\\n  @b"`]);
});

/* ------------------------------------------------------------ lines of text */

test("Windows line ends, tabs and a missing last line end change nothing but the places", () => {
  const text = "# note\nif $a # c\n\tlog 1\n\n\n\t$x = \"a\"\nelse\n\tlog 2\nendif\nlog 3";
  const windows = text.replace(/\n/g, "\r\n");
  assert.deepEqual(main(windows), main(text));
  assert.deepEqual(main(`${text}\n`), main(text));
  const script = readScript(windows);
  assert.equal(script.eol, "\r\n");
  assert.equal(script.unit, "\t");
  assert.equal(stepsOf(script.parts[0].list)[0].note!.text, "note");
  assert.equal(textOf(script, stepsOf(script.parts[0].list)[0].tail!), "# c");
});

test("a statement goes on in brackets, in a text and behind a backslash", () => {
  assert.deepEqual(main(`log [1,\n\n  2] "a\nb" \\\n  5\nlog 6`), [`call | log | arg:0=[1,\n\n  2] | arg:1="a\nb" | arg:2=5`, "call | log | arg:0=6"]);
});

test("words of the language count in any case", () => {
  assert.deepEqual(main("IF $a THEN\n  Set $x AS 5\nENDIF"), ["if | IF", " then $a", "  set | Set | value=5 | -> $x"]);
});

test("an empty list knows where its first step would go", () => {
  const script = checked(readScript("for $a in $b\n    if $a\n    endif\nendfor"));
  const [loop] = stepsOf(script.parts[0].list);
  const [inner] = stepsOf(loop.ways[0].list);
  const { inside, indent } = inner.ways[0].list;
  assert.equal(indent, " ".repeat(8));
  assert.deepEqual(inside, { from: script.text.indexOf("    endif"), to: script.text.indexOf("    endif") });
  assert.equal(readScript("").unit, "  ");
});

/* ---------------------------------------------------------------- problems */

test("what is not closed or not opened is named with its line", () => {
  assert.deepEqual(problems("log 1\nfor $a in $b\n  log 1"), [`The "for" of line 2 is never closed: endfor is missing.`]);
  assert.deepEqual(problems("log 1\nendif"), [`The "endif" of line 2 closes nothing: no "if" is open there.`]);
  assert.deepEqual(problems("else"), [`The "else" of line 1 belongs to nothing: no "if" is open there.`]);
  // Two are open and one end is there: each of them is named once, with its own line.
  assert.deepEqual(readScript("log 1\n  if $a > 100\n  if $b > 100\n      if 1\n  endif\n").problems.map(({ line }) => line).sort(), [2, 4]);
  assert.deepEqual(readScript("if $a\n  if $b\n    if $c\n  endif\n").problems.map(({ line }) => line), [1, 3]);
  assert.deepEqual(problems(`log 1\nlog "it is\nlog 2`), [`The text that begins in line 2 is never closed: its last " is missing.`]);
  assert.deepEqual(problems("log (1 + 2\nif $a\nendif"), [`The bracket "(" of line 1 is never closed: ")" is missing.`]);
  assert.deepEqual(problems("---\nlog 1"), [`The "---" of line 1 is never closed: a line with "---" is missing.`]);
  assert.deepEqual(problems("think into $a\n  Hello\nlog 1"), [`The "think" of line 1 is never closed: endthink is missing.`]);
  assert.ok(readScript("endif").problems[0].locks);
});

test("a comment behind then ends the if when the script runs: that is said, but it locks nothing", () => {
  const { problems: found } = checked(readScript("if $a then # big\n  log 1\nendif"));
  assert.deepEqual(found.map((problem) => [problem.line, problem.locks]), [[1, false]]);
  assert.match(found[0].text, /comment after "then" in line 1/);
});

test("an endcatch inside of do has nothing to close, and the reason is said", () => {
  assert.deepEqual(problems("do\n  log 1\ncatch $e\n  log 2\nendcatch\nenddo"), [`The "endcatch" of line 5 closes nothing: the "catch" of line 3 belongs to the "do" and ends with its enddo.`]);
});

test("a bracket left open on the line of think does not reach into the steps below", () => {
  const text = "think as json {\n  hi\nendthink\nlog }";
  assert.deepEqual(main(text), ["think | think | as=json { | text=  hi", `code "log }"`]);
  assert.deepEqual(problems(text), [`The bracket "{" of line 1 is never closed: "}" is missing.`]);
});

test("the end word that stands under the outer block tells that the inner one was left open", () => {
  assert.deepEqual(problems("if $a\n  if $b\n    log 1\nendif\nlog 2"), [`The "if" of line 2 is never closed: endif is missing.`]);
});

test("one open block does not take the steps behind the block around it", () => {
  assert.deepEqual(main("for $a in $b\n  if $a\n    log 1\nendfor\nlog 2"), ["for | for | list=$b | makes $a", " body", "  if | if", "   then $a", "    call | log | arg:0=1", "call | log | arg:0=2"]);
});

/* ------------------------------------------------------- for other files */

test("lists and steps are found by their id, lines by a place", () => {
  const script = readScript("log 1\nif $a\n  log 2\nelse\n  log 3\nendif\ndef f\n  log 4\nenddef\n");
  const [, branch] = stepsOf(script.parts[0].list);
  const lists = listsOf(script);
  assert.deepEqual([...lists.keys()], ["main", `${branch.id}/0`, `${branch.id}/1`, script.parts[1].id]);
  assert.equal(lists.get(`${branch.id}/1`)!.up, branch);
  assert.equal(lists.get(`${branch.id}/1`)!.way, branch.ways[1]);
  const last = stepsOf(branch.ways[1].list)[0];
  assert.equal(findStep(script, last.id), last);
  assert.deepEqual([placeOfStep(script, last.id)!.index, placeOfStep(script, last.id)!.up], [0, branch]);
  assert.equal(findStep(script, "nobody"), null);
  assert.equal(countSteps(script.parts[0]), 4);
  assert.deepEqual([0, 5, 6, script.text.length].map((at) => lineAt(script, at)), [1, 1, 2, 10]);
});

/* ------------------------------------------------ whole and broken scripts */

const WHOLE = [
  "",
  "\n\n",
  "\ufefflog 1",
  `# Daily invoices\n\n@title "Load"\nset $tax as 0.1\n$orders = [{id: 1, total: 120}, {id: 2, total: 40}] # two\narray.length $orders into $count\n\ndef make $order $n\n  math.multiply $order.total $tax into $t\n  return {id: $n, total: $t}\nenddef\n\nif $count > 10\n  log "A busy day"\n# else\nelseif $count == 0\n  log "Nothing"\nelse\n  for $order in $orders key $i\n    make $order $i into $invoice\n    if $order.total > 100 then log("big") else log("small")\n  endfor\nendif\n\ntogether\n  do into $a\n    log 1\n  enddo\n  log 2\nendtogether\n\n# The end\n`,
  `on "order.paid"\r\n  do\r\n\t\thttp.post url="x" body={a: 1,\r\n  b: "two\r\nlines"} into $r\r\n  catch $e\r\n    think into $why\r\n      What does "$e" mean? (short)\r\n    endthink\r\n  enddo\r\nendon\r\n`,
  `approve "Go?"\n  repeat 2\n    log 1\n  endrepeat\nendapprove\ncatch $e\n  @x\n  # y\n\n  @z 1\n  log $e \\\n    2\n  @lost\nendcatch\n---\nfree text\n---\nif $a then $b = 1`,
  `think "abc\n hi\nendthink\nlog "x" ~`,
  `think as json {\n  hi\nendthink\nlog }\n`,
  `if $a\n  log 1\nelseif $b then log 2 # x\n# c\nelse for $o in $all\n  log $o\n  endfor\nendif\n`,
];

test("every place in a script lies where it says", () => {
  for (const text of WHOLE) {
    checked(readScript(text));
    checked(readScript(text.replace(/\r?\n/g, "\r\n")));
    checked(readScript(text.trimEnd()));
  }
});

test("a script that is cut or damaged anywhere is still read, and every letter still has its place", () => {
  let seed = 20261228;
  const pick = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  const bits = [`"`, "'", "`", "(", ")", "[", "{", "}", "#", "\\", "\n", "@a\n", "\nendif\n", "\nelse\n", "\ndo\n", "\nenddo\n", "\ncatch $e\n", " then ", " with ", "\nthink\n", "\n---\n", "="];
  for (let round = 0; round < 2500; round++) {
    let text = WHOLE[3 + pick(3)];
    for (let change = pick(4); change >= 0; change--) {
      const at = pick(text.length + 1);
      if (pick(2) === 0) text = text.slice(0, at) + text.slice(at + 1 + pick(30));
      else text = text.slice(0, at) + bits[pick(bits.length)] + text.slice(at);
    }
    checked(readScript(text));
  }
});

test("a script of 2,000 steps is read at once, and endless nonsense ends", () => {
  const steps = `# note\nfor $order in $orders\n  if $order.total > 100 and $order.paid then\n    math.multiply $order.total 0.1 into $tax\n  else\n    $x = string.concat("a", $order.name)\n  endif\nendfor\nlog "Done" $tax\n`;
  const text = steps.repeat(400);
  readScript(text);
  const start = performance.now();
  assert.equal(countSteps(readScript(text).parts[0]), 2000);
  assert.ok(performance.now() - start < 250, "it takes about 10 ms; this only catches a reader that has become slow");
  for (const line of ["if $a\n", "endif\n", "do\n", `log "\n`, "log (\n", "@a\n", "# a\n", `ask "a"\n`, "else if $a\n", "think\n", "if $a then ", "not ", "f ", "[", "$a["]) {
    assert.doesNotThrow(() => readScript(line.repeat(10000)), line);
  }
});
