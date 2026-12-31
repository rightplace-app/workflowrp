import assert from "node:assert/strict";
import { test } from "node:test";
import { open } from "../state/testing.ts";
import { findNew, findSteps, groupsOf, NAME, sortCommands, whereIs, WHOLE, worthOf } from "./find-steps.ts";

const SCRIPT = [
  "set $total = 0", "", "# Every order", "", "for $order in $orders", "  if $order.paid", "    math.add $total 1 into $total", "    # The word invoice is only here", "    log $order.id", "  endif", "endfor", 'log "Address of the total"', "",
  "def makeInvoice $order", "  if $order.paid", "    math.add 1 2", "  endif", "enddef", "",
];
const opened = () => {
  const { editor } = open(SCRIPT);
  const ctx = editor.ctx();
  const find = (typed: string, shown = "main") => findSteps(ctx, typed, shown).map((hit) => ({ ...hit, where: whereIs(ctx, hit, shown) }));
  return { ctx, find, texts: (typed: string, shown?: string) => find(typed, shown).map((hit) => hit.text) };
};

test("nothing typed gives every step and heading of the workflow, the shown part first", () => {
  const { find } = opened();
  assert.deepEqual(find("").map((hit) => hit.number), [1, null, 2, 3, 4, 5, 6, 1, 2]);
  const other = opened().ctx.script.parts[1].id;
  assert.deepEqual(find("", other).map((hit) => hit.number), [1, 2, 1, null, 2, 3, 4, 5, 6]);
});

test("a number goes to the step with that number, first in the part that is shown", () => {
  const { find } = opened();
  for (const typed of ["1", "#1", "step 1", " 1 "]) {
    const [first, second] = find(typed);
    assert.deepEqual([first.number, first.part.name, first.worth], [1, "main", WHOLE], typed);
    assert.deepEqual([second.number, second.part.name], [1, "makeInvoice"], typed);
  }
  assert.ok(find("1").length > 2, "what has a 1 in it comes behind them");
  assert.deepEqual(find("174"), []);
});

test("what begins with the words stands before what only has them", () => {
  const { texts } = opened();
  const found = texts("add");
  assert.match(found[0], /^Add /);
  assert.match(found[1], /^Add /);
  assert.match(found[2], /^Log .*Address/);
  assert.equal(found.length, 3);
});

test("a step is found by its line of the script and by its note, behind the others", () => {
  const { find } = opened();
  const [hit] = find("only here");
  assert.equal(hit.number, 5);
  assert.ok(find("math.add").length === 2);
  assert.ok(find("ORDER paid").length >= 2, "each word on its own, large letters or small");
});

test("where a step stands is said with the verbs of its blocks, and with its part when that is another one", () => {
  const { find } = opened();
  const [main, own] = find("math.add");
  assert.equal(main.where, "in For each, If");
  assert.equal(own.where, "makeInvoice, in If");
  assert.equal(find("1")[0].where, "");
});

test("how good a hit is", () => {
  assert.deepEqual(["add", "one", "dd", "note", "zzz"].map((word) => worthOf("add one", [word], "a note")), [0, 1, 2, 3, null]);
  assert.equal(worthOf("set $order to 1", ["$order"]), 1);
});

test("new steps come in the order of the add list", () => {
  const { ctx } = opened();
  const [first] = findNew(ctx, "add");
  assert.equal(first.entry.id, "math.add");
  assert.equal(first.worth, WHOLE);
  assert.deepEqual(findNew(ctx, "qqqq"), []);
});

test("commands that do not fit stay, behind those that do", () => {
  const all = [{ words: "Keys" }, { words: "Fold all blocks" }, { words: "Undo: Moved step 3" }, { words: "100%", more: "zoom" }];
  assert.deepEqual(sortCommands(all, "").rest, all);
  const { hits, rest } = sortCommands(all, "step");
  assert.deepEqual(hits.map((one) => one.command.words), ["Undo: Moved step 3"]);
  assert.deepEqual(rest.map((one) => one.words), ["Keys", "Fold all blocks", "100%"]);
  assert.equal(sortCommands(all, "zoom").hits[0].command.words, "100%");
});

test("a letter takes far less than 50 ms with 2,000 steps", () => {
  const { editor } = open(Array.from({ length: 500 }, (_, at) => [`if $a${at} > 1`, `  math.add $a${at} 1 into $b${at}`, `  log "Line ${at}" $b${at}`, "endif", `set $c${at} = ${at}`]).flat());
  const ctx = editor.ctx();
  const began = performance.now();
  findSteps(ctx, "", "main");
  const opening = performance.now() - began;
  let longest = 0;
  for (const typed of ["l", "li", "lin", "line", "line 4", "line 49", "499", "math"]) {
    // The best of several: a busy computer can pause any single one.
    let best = Infinity;
    for (let run = 0; run < 5; run += 1) {
      const from = performance.now();
      findSteps(ctx, typed, "main");
      findNew(ctx, typed);
      best = Math.min(best, performance.now() - from);
    }
    longest = Math.max(longest, best);
  }
  console.log(`2,000 steps: opening ${Math.round(opening)} ms, the longest letter ${longest.toFixed(1)} ms`);
  assert.ok(longest < 50);
});

/* ------------------------------------------------------------- the rows */

const always = [{ words: "Keys", more: "help" }, { words: "Fold all blocks" }, { words: "Open all blocks" }, { words: "Undo: Moved step 3" }, { words: "See all of it" }, { words: "100%" }];
const chosen = [{ words: "Delete", about: "step 2" }, { words: "Copy", about: "step 2" }];
const PAGES = { steps: 0, add: 0, do: 0 };
const ask = (script: string, typed: string, more: { isLocked?: boolean; pages?: typeof PAGES } = {}) => {
  const ctx = open(script.split("\n")).editor.ctx();
  return groupsOf(ctx, { typed, shown: ctx.script.parts[0].id, commands: { always, chosen }, pages: more.pages ?? PAGES, isLocked: more.isLocked ?? false });
};
const LOGS = Array.from({ length: 30 }, (_, at) => `log "line ${at + 1}"`).join("\n");

test("the group with the best hit stands first, and some commands stay below it", () => {
  const { groups, hits } = ask(LOGS, "log");
  assert.deepEqual(groups.map(({ id }) => id), ["steps", "add", "do"]);
  assert.ok(hits > 30);
  assert.deepEqual(groups.at(-1)!.rows.map((row) => row.kind === "do" && row.command.words), ["Keys", "Fold all blocks", "Open all blocks", "Undo: Moved step 3"]);
});

test("the whole name of a command is the command, though steps begin with the word", () => {
  for (const typed of ["delete", "Keys", " copy "]) {
    const [first] = ask(LOGS, typed).groups;
    assert.equal(first.id, "do", typed);
    assert.equal(first.rows[0].kind === "do" && first.rows[0].command.words.toLowerCase(), typed.trim().toLowerCase());
  }
  assert.equal(sortCommands([{ words: "Put into …" }], "put into").hits[0].worth, NAME);
});

test("with nothing found the commands stay, and nothing counts as a hit", () => {
  const { groups, hits } = ask(LOGS, "zzzq");
  assert.equal(hits, 0);
  assert.deepEqual(groups.map(({ id, rows }) => [id, rows.length]), [["do", 4]]);
});

test("a group is cut and says how many more there are, and each press shows more of them", () => {
  const more = (pages?: typeof PAGES) => ask(LOGS, "line", pages ? { pages } : {}).groups[0].rows;
  assert.deepEqual(more().slice(-1), [{ key: "more steps", kind: "more", of: "steps", count: 22 }]);
  assert.equal(more().length, 9);
  assert.equal(more({ ...PAGES, steps: 1 }).length, 30);
  // One row for "1 more" would take the place of that one.
  assert.equal(ask(LOGS.split("\n").slice(0, 9).join("\n"), "line").groups[0].rows.length, 9);
});

test("before anything is typed no heading and no command of the chosen step stands there", () => {
  const { groups } = ask(`# First part\n\n${LOGS}`, "");
  assert.deepEqual(groups[0].rows.map((row) => (row.kind === "step" ? row.hit.number : row.kind)), [1, 2, 3, 4, 5, "more"]);
  assert.equal(groups.at(-1)!.rows.length, always.length);
  assert.equal(ask(`# First part\n\n${LOGS}`, "first").groups[0].rows[0].kind, "step");
});

test("while the script can not be read only commands are there", () => {
  assert.deepEqual(ask(LOGS, "log", { isLocked: true }).groups.map(({ id }) => id), ["do"]);
});

test("no two rows of the window have the same key", () => {
  const keys = ask(LOGS, "").groups.flatMap(({ rows }) => rows.map(({ key }) => key));
  assert.equal(new Set(keys).size, keys.length);
});
