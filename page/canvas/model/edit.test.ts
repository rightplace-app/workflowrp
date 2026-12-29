/**
 * The defects of the old editor (docs/node-editor-upgrade/audit.md, A1 to A12), each by its number, and
 * random edits in random scripts: whatever was not meant to change has to be the same afterwards.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Parser } from "@robinpath/core";
import { withInside } from "./edit-lines.ts";
import { dice, idOf, lines, read, SAMPLE, take, undone, whyOf } from "./edit-testing.ts";
import {
  addPart, addValue, addWay, asText, copyText, duplicate, guess, insert, move, moveWay, remove, removePart, removeWay, renameName, renamePart, replaceStep, replaceTest,
  setCondition, setMark, setNote, setResult, setTitle, setValue, setWayName, statementText, unwrap, uses, usesOfPart, whyNot, wrap,
} from "./edit.ts";
import type { Wrapping } from "./edit.ts";
import { follow, thingsOf, wordsOf } from "./identity.ts";
import { findStep, listsOf, placeOfStep, readScript, stepsOf, textOf, walk } from "./read.ts";
import { stopsOf } from "./runner.ts";
import type { Edit, Place, Script, Step } from "./types.ts";

const main = (at: number): Place => ({ list: "main", at });

/** Whether the parser of the language takes the script. */
async function isRead(text: string): Promise<boolean> {
  try {
    await new Parser(text).parse();
    return true;
  } catch {
    return false;
  }
}

/** What each step, heading and part says itself, by its id and in the order of the text. */
function facts(script: Script): Map<string, string> {
  return new Map(
    thingsOf(script).map(({ id, node }): [string, string] => {
      if ("type" in node && node.type === "section") return [id, node.text];
      const step = "type" in node ? node : null;
      const said = step && step.ways.length === 0 ? [statementText(script, id)] : [textOf(script, node.head!), ...(step?.ways ?? []).map((way) => textOf(script, way.head))];
      return [id, JSON.stringify([said, node.note?.text, node.marks.map(({ name, args }) => [name, args]), step?.tail ? textOf(script, step.tail) : ""])];
    }),
  );
}

interface Meant { changed?: readonly string[]; moved?: readonly string[]; gone?: readonly string[] }

/** Everything that was not meant is as it was: the words, the note, the `@` lines, the order, the ids. */
function onlyMeant(before: Script, after: Script, { changed = [], moved = [], gone = [] }: Meant = {}): void {
  const [old, now] = [facts(before), facts(after)];
  for (const [id, said] of old) {
    if (gone.includes(id)) assert.ok(!now.has(id), `${said} is still there`);
    else if (changed.includes(id)) assert.ok(now.has(id), `${said} is gone`);
    else assert.equal(now.get(id), said);
  }
  const order = (all: Map<string, string>) => [...all.keys()].filter((id) => old.has(id) && !moved.includes(id) && !gone.includes(id));
  assert.deepEqual(order(now), order(old));
}

/* ------------------------------------------------------------ the findings */

test("A1: what is added stands where it was asked for, at every place of the sample", () => {
  const script = readScript(SAMPLE);
  let places = 0;
  for (const [id, { list }] of listsOf(script)) {
    for (let at = 0; at <= list.items.length; at++, places++) {
      const after = take(script, insert(script, { list: id, at }, 'log "new"'));
      const { items } = listsOf(after).get(id)!.list;
      const added = items[at];
      assert.ok(added.type === "step" && textOf(after, added.text) === 'log "new"', `place ${at} of ${id}`);
      assert.deepEqual(items.filter((item) => item !== added).map((item) => item.id), list.items.map((item) => item.id));
      onlyMeant(script, after);
    }
  }
  assert.ok(places > 25, `only ${places} places`);
  whyOf(insert(script, { list: "a list that is gone", at: 0 }, 'log "new"'));
});

test("A2: moving a step changes the order in the script, and nothing else", () => {
  const script = read("log 1", "log 2", "log 3", "log 4");
  const id = idOf(script, "log 4");
  const after = take(script, move(script, [id], main(1)));
  assert.equal(after.text, lines("log 1", "log 4", "log 2", "log 3"));
  onlyMeant(script, after, { moved: [id] });
  assert.ok(!after.text.includes("@pos"));
});

test("A3: a step keeps its comment and its @ lines, and never takes those of another step", () => {
  const script = read("log 1", "", "# why", '@title "T"', "@disabled", "log 2 # tail");
  const id = idOf(script, "log 2");
  const own = lines("# why", '@title "T"', "@disabled", "log 2 # tail");
  assert.equal(copyText(script, [id]), own);
  assert.equal(take(script, move(script, [id], main(0))).text, `${own}log 1\n`);
  assert.equal(take(script, duplicate(script, [id])).text, script.text + own);
  const pasted = take(script, insert(script, main(1), "log 0"));
  onlyMeant(script, pasted);
  const added = stepsOf(pasted.parts[0].list)[1];
  assert.deepEqual([textOf(pasted, added.text), added.note, added.marks], ["log 0", null, []]);
});

test("A4: an edit finds its step again after somebody else wrote into the script", () => {
  const script = read("log 1", "log 2");
  const id = idOf(script, "log 2");
  const theirs = follow(script, read("log 0", "log 1", "log 2"));
  assert.equal(take(theirs, setValue(theirs, id, "arg:0", "5")).text, lines("log 0", "log 1", "log 5"));
  const gone = follow(script, read("log 0", "log 1"));
  assert.match(whyOf(setValue(gone, id, "arg:0", "5")), /not in the script any more/);
});

test("A5: two edits in a row change their own steps only", () => {
  const script = read("math.add 1 2", "log 3");
  const [first, second] = [idOf(script, "math.add"), idOf(script, "log 3")];
  const typed = take(script, setValue(script, first, "arg:0", "14"));
  const both = take(typed, setValue(typed, second, "arg:0", "5"));
  assert.equal(both.text, lines("math.add 14 2", "log 5"));
  onlyMeant(script, both, { changed: [first, second] });
});

test("A6: only the steps that are named are deleted", () => {
  const script = read("log 1", "log 1", "log 1");
  const ids = thingsOf(script).map((thing) => thing.id);
  onlyMeant(script, take(script, remove(script, [ids[1]])), { gone: [ids[1]] });
  whyOf(remove(script, []));
  whyOf(remove(script, ["nobody"]));
});

test("A7: deleting the first step leaves the heading of the script", () => {
  const script = read("# Daily invoices", "# One for each paid order", "", "log 1", "log 2");
  const after = take(script, remove(script, [idOf(script, "log 1")]));
  assert.equal(after.text, lines("# Daily invoices", "# One for each paid order", "", "log 2"));
  assert.equal(findStep(after, idOf(script, "log 2"))?.note, null);
});

test("A8: brackets and further values are still there after an edit", () => {
  const script = read("if $a > 1 && ($b > 1 || $c > 1) then", "  math.multiply 100 1.1", "endif");
  const cond = replaceTest("$a > 1 && ($b > 1 || $c > 1)", [0, 1], "5");
  const first = take(script, setCondition(script, idOf(script, "if"), 0, cond!));
  assert.equal(first.text, script.text.replace("$a > 1", "$a > 5"));
  assert.equal(take(first, setValue(first, idOf(first, "math"), "arg:0", "200")).text, first.text.replace("100 1.1", "200 1.1"));
});

test("A9: a block whose last step is deleted can still be read", async () => {
  const blocks: string[][] = [
    ["if $a then", "  log 1", "endif"],
    ["if $a then", "  log 2", "elseif $b then", "  log 1", "else", "  log 3", "endif"],
    ["if $a then", "  log 2", "else", "  log 1", "endif"],
    ["for $x in [1, 2]", "  log 1", "endfor"],
    ["for $x from 1 to 3", "  # why", "  log 1", "endfor"],
    ["while $a", "  log 1", "endwhile"],
    ["repeat 3 with", "  log 1", "endwith"],
    ["do", "  log 1", "enddo"],
    ["do", "  log 1", "catch $e", "  log 2", "enddo"],
    ["do", "  log 2", "catch $e", "  log 1", "enddo"],
    ["together", "  do", "    log 1", "  enddo", "  do", "    log 2", "  enddo", "endtogether"],
    ["def f $x", "  log 1", "enddef"],
    ['on "a.b"', "  log 1", "endon"],
  ];
  for (const block of blocks) {
    const script = read("set $a as 1", ...block, "log 9");
    const id = idOf(script, "log 1");
    const { list } = placeOfStep(script, id)!;
    const after = take(script, remove(script, [id]));
    assert.equal(listsOf(after).get(list.id)?.list.items.length, 0);
    onlyMeant(script, after, { gone: [id] });
    assert.ok(await isRead(script.text), script.text);
    assert.ok(await isRead(after.text), after.text);
    if (!block.includes("  # why")) assert.equal(take(after, insert(after, { list: list.id, at: 0 }, "log 1")).text, script.text);
  }
  const lanes = read("together", "  log 1", "endtogether");
  const none = take(lanes, remove(lanes, [idOf(lanes, "log 1")]));
  assert.equal(none.text, lines("together", "", "endtogether"));
  assert.ok(await isRead(none.text));
});

test("A10: every edit can be taken back, also the first step of an empty script", () => {
  const empty = readScript("");
  assert.equal(undone(empty, insert(empty, main(0), "log 1")), "");
  const script = readScript(SAMPLE);
  const step = idOf(script, "math.multiply");
  const edits: [string, Edit][] = [
    ["value", setValue(script, step, "arg:1", "2")],
    ["note", setNote(script, step, "why")],
    ["title", setTitle(script, idOf(script, "set $taxRate"), null)],
    ["move", move(script, [step, idOf(script, "together")], main(0))],
    ["remove", remove(script, [idOf(script, "for"), idOf(script, "set $nextNumber")])],
    ["wrap", wrap(script, [step], { kind: "together" })],
    ["unwrap", unwrap(script, idOf(script, "for"))],
    ["way", addWay(script, idOf(script, "if $count"), "elseif", "$count > 5")],
    ["name", renameName(script, "main", "$taxRate", "$rate")],
    ["function", renamePart(script, idOf(script, "def"), "invoice")],
  ];
  for (const [name, edit] of edits) {
    take(script, edit);
    assert.equal(undone(script, edit), SAMPLE, name);
    assert.ok(edit.ok && edit.label !== "", `${name} has a name in the list of what was done`);
  }
});

test("A11: half a value is refused with its reason, and a text stays a text", () => {
  const script = read('set $x as "draft"', 'set $y as {a: 1, b: $x}');
  const [x, y] = [idOf(script, "set $x"), idOf(script, "set $y")];
  assert.equal(whyOf(setValue(script, y, "value", "{a: 1, b:")), whyNot("{a: 1, b:"));
  assert.equal(guess("[draft]")[0].text, '"[draft]"');
  const typed = take(script, setValue(script, x, "value", guess("[draft]")[0].text));
  assert.equal(findStep(typed, x)?.slots[0].expr.type, "text");
  assert.equal(take(script, setValue(script, x, "value", asText('Say "hi"'))).text, script.text.replace('"draft"', '"Say \\"hi\\""'));
  assert.equal(take(script, setValue(script, y, "value", "{a: 2, b: $x}")).text, script.text.replace("a: 1", "a: 2"));
});

/** A step behind `then` gets a line of its own before a second one can stand there; its "if" looks other then. */
const changedByRoom = (script: Script, id: string): string[] => {
  const found = listsOf(script).get(placeOfStep(script, id)!.list.id)!;
  return found.way?.inline && found.up ? withInside(script, [found.up]) : [];
};

test("A12: every step can be copied and put in again as it is", () => {
  const script = readScript(SAMPLE + lines("# Many at once", "if $count then log 1 else log 2 # c", '$text = "one', '  two"', "think", "  Say $count", "endthink"));
  const end = script.parts[0].list.items.length;
  for (const { type, node, id } of thingsOf(script)) {
    if (type !== "step") continue;
    const after = take(script, insert(script, main(end), copyText(script, [id])));
    const copy = after.parts[0].list.items[end];
    assert.equal(wordsOf(after, copy as Step), wordsOf(script, node));
    onlyMeant(script, after);
    onlyMeant(script, take(script, duplicate(script, [id])), { changed: changedByRoom(script, id) });
  }
});


test("a script that cannot be read is not changed by any edit", () => {
  const script = read("for $x in $l", "  log 1", "log 2");
  const id = thingsOf(script)[0].id;
  assert.ok(script.problems.some((problem) => problem.locks));
  const all: Edit[] = [
    insert(script, main(0), "log 3"), remove(script, [id]), duplicate(script, [id]), setNote(script, id, "why"), setTitle(script, id, "T"), replaceStep(script, id, "log 3"),
    wrap(script, [id], { kind: "group" }), addPart(script, "def", "f"), renameName(script, "main", "$x", "$y"),
  ];
  for (const edit of all) whyOf(edit);
});

/* ------------------------------------------------------------ random edits */

type Random = (sides: number) => number;
const one = <T>(random: Random, of: readonly T[]): T => of[random(of.length)];

/**
 * A script from a small grammar. `plain`: only what the parser of the page takes with comments in it. It
 * stops at a comment in a "while" and ends an event there.
 */
function grown(random: Random, plain: boolean): string {
  const out: string[] = ["set $a as 1"];
  const few = () => random(4);
  const leaf = (): string =>
    one(random, [
      `log "text ${few()}"`, "log $a", `log \`it is $${one(random, ["a", "b"])}\``, `math.add ${few()} $a into $b`, `math.max(${few()}, $b) into $c`, `set $a as ${few()}`, `$b = ${few()}`, "price $a into $c",
    ]);
  const list = (indent: string, deep: number, count: number): void => {
    if (count === 0) out.push("");
    for (let index = 0; index < count; index++) {
      if (random(8) === 0) out.push("");
      if (random(10) === 0) out.push(`${indent}# Heading ${few()}`, "");
      if (random(5) === 0) out.push(`${indent}# note ${few()}`);
      if (random(6) === 0) out.push(`${indent}@title "Title ${few()}"`);
      if (deep < 2 && random(3) === 0) block(indent, deep);
      else out.push(indent + leaf() + (random(7) === 0 ? ` # beside ${few()}` : ""));
    }
  };
  const block = (indent: string, deep: number): void => {
    const put = (line: string) => out.push(indent + line);
    const body = (count = random(3)) => list(`${indent}  `, deep + 1, count);
    switch (random(plain ? 6 : 7)) {
      case 0:
        put(`if $a > ${few()} then`);
        body();
        for (let more = random(3); more > 0; more--) {
          put(`elseif $b == ${few()} then`);
          body();
        }
        if (random(2) === 0) {
          put("else");
          body();
        }
        put("endif");
        break;
      case 1:
        put("for $item in [1, 2]");
        body();
        put("endfor");
        break;
      case 2:
        put("do");
        body();
        put("enddo");
        break;
      case 3:
        put("do");
        body();
        put("catch $e");
        body();
        put("enddo");
        break;
      case 4:
        put("together");
        for (let lane = 0; lane < 2; lane++) {
          put("  do");
          list(`${indent}    `, deep + 1, 1 + random(2));
          put("  enddo");
        }
        put("endtogether");
        break;
      case 5:
        put(`repeat 2 with${random(2) === 0 ? " $round" : ""}${random(3) === 0 ? " into $c" : ""}`);
        body();
        put("endwith");
        break;
      default:
        put("while $a");
        body();
        put("endwhile");
    }
  };
  if (random(2) === 0) {
    out.push("def price $a");
    list("  ", 1, 1 + random(3));
    out.push("enddef", "");
  }
  list("", 0, 2 + random(5));
  if (!plain && random(2) === 0) {
    out.push('on "a.b"');
    list("  ", 1, 1 + random(3));
    out.push("endon");
  }
  return lines(...out);
}

/** The same script as other editors write it. */
const STYLES: ((text: string) => string)[] = [
  (text) => text,
  (text) => text.replace(/\n/g, "\r\n"),
  (text) => text.replace(/^(?: {2})+/gm, (indent) => "\t".repeat(indent.length / 2)),
  (text) => text.trimEnd(),
];

interface Tried extends Meant {
  edit: Edit;
  /** The edit that takes it back; the first text has to come out. */
  back?: (after: Script) => Edit;
  /** It may be refused here. */
  maybe?: boolean;
}

const stepsIn = (script: Script): Step[] => thingsOf(script).filter((thing) => thing.type === "step").map((thing) => thing.node as Step);
const some = (random: Random, script: Script, test: (step: Step) => boolean = () => true): Step | null => {
  const steps = stepsIn(script).filter(test);
  return steps.length > 0 ? one(random, steps) : null;
};
const several = (random: Random, script: Script): Step[] => Array.from({ length: 1 + random(3) }, () => some(random, script)).filter((step) => step !== null);
const place = (random: Random, script: Script): Place => {
  const [id, { list }] = one(random, [...listsOf(script)]);
  return { list: id, at: random(list.items.length + 1) };
};
const isIn = (script: Script, listId: string, ids: readonly string[]): boolean => {
  for (let up = listsOf(script).get(listId)!.up; up; up = placeOfStep(script, up.id)!.up) if (ids.includes(up.id)) return true;
  return false;
};
const inWay = (script: Script, id: string, way: number): string[] => withInside(script, thingsOf(script).filter((thing) => thing.up?.id === id && thing.way === way));

/** `null`: nothing in this script to do it with. */
const TRIES: Record<string, (random: Random, script: Script, plain: boolean) => Tried | null> = {
  insert: (random, script) => ({ edit: insert(script, place(random, script), one(random, ['log "new"', "# why\nlog 7\nset $d as 7", 'if $a then\n  log "new"\nendif'])) }),
  remove: (random, script) => {
    const steps = several(random, script);
    return steps.length > 0 ? { edit: remove(script, steps.map((step) => step.id)), gone: withInside(script, steps) } : null;
  },
  move: (random, script) => {
    const steps = several(random, script);
    const ids = steps.map((step) => step.id);
    const to = place(random, script);
    return steps.length > 0 && !isIn(script, to.list, ids) ? { edit: move(script, ids, to), moved: withInside(script, steps) } : null;
  },
  duplicate: (random, script) => {
    const steps = several(random, script);
    return steps.length > 0 ? { edit: duplicate(script, steps.map((step) => step.id)) } : null;
  },
  setValue: (random, script) => {
    const step = some(random, script, ({ kind, slots }) => ["call", "set", "for", "while"].includes(kind) && slots.length > 0);
    if (!step) return null;
    const { key, span } = one(random, step.slots);
    return { edit: setValue(script, step.id, key, one(random, ["7", "$d", '"x y"', "0.5"])), changed: [step.id], back: (after) => setValue(after, step.id, key, textOf(script, span)) };
  },
  addValue: (random, script) => {
    const step = some(random, script, ({ kind }) => kind === "call");
    const count = step?.slots.length ?? 0;
    return step && { edit: addValue(script, step.id, random(count + 1), one(random, ["7", "$d", "$a + 1"])), changed: [step.id] };
  },
  setCondition: (random, script) => {
    const step = some(random, script, ({ kind }) => kind === "if");
    if (!step) return null;
    const way = one(random, step.ways.filter((other) => other.cond));
    const index = step.ways.indexOf(way);
    return {
      edit: setCondition(script, step.id, index, one(random, ["$b > 2", "$a == 1 and ($b or $c)", "not $a"])), changed: [step.id],
      back: (after) => setCondition(after, step.id, index, textOf(script, way.cond!.span)),
    };
  },
  setNote: (random, script) => {
    const step = some(random, script);
    return step && { edit: setNote(script, step.id, one(random, ["other", "two\n\nlines", null])), changed: [step.id], back: (after) => setNote(after, step.id, step.note?.text ?? null) };
  },
  setTitle: (random, script) => {
    const step = some(random, script);
    const old = step?.marks.find((mark) => mark.name === "title")?.text ?? null;
    // Taken away and put back it would stand below the other "@" lines.
    const title = one(random, ['Say "hi"', "other", ...(step && step.marks.length > 1 ? [] : [null])]);
    return step && { edit: setTitle(script, step.id, title), changed: [step.id], back: (after) => setTitle(after, step.id, old) };
  },
  setMark: (random, script) => {
    const step = some(random, script);
    const old = step?.marks.some((mark) => mark.name === "disabled") ? "" : null;
    return step && { edit: setMark(script, step.id, "disabled", old === null ? "" : null), changed: [step.id] };
  },
  setResult: (random, script) => {
    const step = some(random, script, ({ kind }) => kind === "call" || kind === "set");
    const old = step?.result ? step.result.name + step.result.path : null;
    return step && { edit: setResult(script, step.id, "z"), changed: [step.id], back: (after) => setResult(after, step.id, old) };
  },
  setWayName: (random, script) => {
    const step = some(random, script, ({ kind }) => kind === "repeat");
    const old = step?.ways[0].makes[0]?.name ?? null;
    return step && { edit: setWayName(script, step.id, 0, 0, "turn"), changed: [step.id], back: (after) => setWayName(after, step.id, 0, 0, old) };
  },
  replaceStep: (random, script) => {
    const step = some(random, script, ({ ways }) => ways.length === 0);
    return step && { edit: replaceStep(script, step.id, one(random, ['log "other"', "$d = 7"])), changed: [step.id], back: (after) => replaceStep(after, step.id, textOf(script, step.text)) };
  },
  wrap: (random, script, plain) => {
    const step = some(random, script);
    if (!step) return null;
    const { list, index } = placeOfStep(script, step.id)!;
    const ids = [step.id];
    for (let next = index + 1, left = random(4); left > 0 && list.items[next] && list.items[next].type !== "definition"; next++, left--) if (list.items[next].type === "step") ids.push(list.items[next].id);
    const kinds: Wrapping[] = [{ kind: "if", values: { cond: "$a > 1" } }, { kind: "for", values: { item: "x", list: "[1, 2]" } }, { kind: "group" }, { kind: "try" }, { kind: "together" }, { kind: "repeat", values: { times: "$a + 1" } }, { kind: "while", values: { cond: "$a" } }];
    return { edit: wrap(script, ids, one(random, plain ? kinds.slice(0, 6) : kinds)) };
  },
  unwrap: (random, script) => {
    const step = some(random, script, ({ ways }) => ways.length > 0);
    return step && { edit: unwrap(script, step.id), gone: [step.id], maybe: true };
  },
  addWay: (random, script) => {
    const step = some(random, script, ({ kind }) => ["if", "group", "together"].includes(kind));
    return step && { edit: step.kind === "if" ? addWay(script, step.id, "elseif", "$b == 7") : addWay(script, step.id, step.kind === "group" ? "catch" : "lane"), changed: [step.id] };
  },
  removeWay: (random, script) => {
    const step = some(random, script, ({ ways }) => ways.length > 1);
    if (!step) return null;
    const way = 1 + random(step.ways.length - 1);
    return { edit: removeWay(script, step.id, way), changed: [step.id], gone: inWay(script, step.id, way) };
  },
  moveWay: (random, script) => {
    const step = some(random, script, ({ kind, ways }) => (kind === "if" && Boolean(ways[1]?.cond)) || (kind === "together" && ways.length > 1));
    return step && { edit: moveWay(script, step.id, 1, 0), changed: [step.id], moved: withInside(script, [step]).filter((id) => id !== step.id) };
  },
  renameName: (random, script) => {
    const { id } = one(random, script.parts);
    const name = one(random, ["$a", "$b", "$c", "$item"]);
    const known = uses(script, id, name).map((use) => use.id);
    // Taken back from where the name stands: a function that only could have read it may have a $fresh of its own.
    let home = known[0];
    for (const part of script.parts) walk(part, (step) => void (step.id === known[0] && (home = part.id)));
    return known.length > 0 ? { edit: renameName(script, id, name, "$fresh"), changed: known, back: (after) => renameName(after, home, "$fresh", name), maybe: true } : null;
  },
  renamePart: (random, script) => {
    const part = script.parts.find((other) => other.kind === "def" && other.name === "price");
    return part ? { edit: renamePart(script, part.id, "cost"), changed: [part.id, ...usesOfPart(script, part.id).map((use) => use.id)], back: (after) => renamePart(after, part.id, "price") } : null;
  },
  addPart: (random, script) => ({ edit: addPart(script, "def", `made${script.parts.length}x${script.text.length}`, ["a"]) }),
  removePart: (random, script) => {
    const part = script.parts.find((other) => other.kind !== "main");
    return part && random(4) === 0 ? { edit: removePart(script, part.id, { lose: true }), gone: withInside(script, [part]) } : null;
  },
};

test("random edits in random scripts change what they are meant to change and nothing else", async () => {
  const random = dice(Number(process.env.SEED ?? 20261228)); // SEED=… tries other scripts
  const done = new Map(Object.keys(TRIES).map((name) => [name, 0]));
  let asked = 0;
  for (let round = 0; round < 160; round++) {
    const plain = round % 3 !== 0;
    let script = readScript(STYLES[round % 4](grown(random, plain)));
    assert.deepEqual(script.problems.filter((problem) => problem.locks), [], script.text);
    let known = plain && (await isRead(script.text));
    for (let turn = 0; turn < 12; turn++) {
      const name = one(random, Object.keys(TRIES));
      const tried = TRIES[name](random, script, plain);
      if (!tried) continue;
      try {
        if (!tried.edit.ok && tried.maybe) {
          whyOf(tried.edit);
          continue;
        }
        const after = take(script, tried.edit);
        onlyMeant(script, after, tried);
        assert.equal(undone(script, tried.edit), script.text);
        assert.deepEqual(stopsOf(after.text), [], after.text);
        if (tried.back) assert.equal(take(after, tried.back(after)).text, script.text, "taken back");
        if (known) {
          asked++;
          known = await isRead(after.text);
          assert.ok(known, `the language can not read this any more:\n${after.text}`);
        }
        done.set(name, done.get(name)! + 1);
        script = after;
      } catch (fault) {
        throw new Error(`${name}, script ${round}, turn ${turn}:\n${script.text}\n${fault instanceof Error ? fault.message : String(fault)}`, { cause: fault });
      }
    }
  }
  assert.ok(asked > 300, `the language was asked only ${asked} times`);
  for (const [name, times] of done) assert.ok(times > 0, `${name} was never tried`);
});
