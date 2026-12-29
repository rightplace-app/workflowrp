/**
 * Long sessions of things done at random, always the same ones. In between somebody else changes the
 * script, scripts come back late, and the page is loaded anew. Every step has a word of its own, so it can be
 * seen whether one got lost, came twice, or got what was meant for another one.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { dice } from "../model/edit-testing.ts";
import { readScript, stepsOf, walk } from "../model/read.ts";
import type { Place } from "../model/types.ts";
import { check, open } from "./testing.ts";
import type { Opened } from "./testing.ts";

const START = [
  "# The heading", "", 'log "w1"', "# A note", '@title "Second"', 'log "w2"', "def f $a", '  log "w3"', "enddef", "if $x > 1", '  log "w4"', "else", '  log "w5"', "endif", "for $i in $list", '  log "w6"', "endfor",
  "together", "  do", '    log "w7"', "  enddo", "  do", '    log "w8"', "  enddo", "endtogether", 'log "w9"', "",
].join("\n");

/** The words of all "Log" steps, in the order of the script. */
const wordsIn = (text: string): string[] => [...text.matchAll(/"(w\d+)/g)].map((one) => one[1]).sort();

interface Session { opened: Opened; words: Set<string>; next: number }

function placesIn({ editor }: Opened): Place[] {
  const { script } = editor.get();
  return script.parts.flatMap((part) => {
    const lists = [part.list];
    walk(part, (step) => void lists.push(...step.ways.map((way) => way.list)));
    return lists.flatMap((list) => Array.from({ length: list.items.length + 1 }, (_, at) => ({ list: list.id, at })));
  }).concat(editor.get().unfinished.filter((one) => one.around.length === 0).map(({ id, place }) => ({ ...place, before: id })));
}

const under = (session: Session, ids: readonly string[]): string[] => {
  const { script } = session.opened.editor.get();
  const found = new Set<string>();
  for (const part of script.parts) walk(part, (step) => void (ids.includes(step.id) && wordsIn(script.text.slice(step.text.from, step.text.to)).forEach((word) => found.add(word))));
  return [...found];
};

function play(seed: number, rounds: number): void {
  const roll = dice(seed);
  let time = 0;
  /** How many scripts were written before the clock went on: only a later one can still come back late. */
  let old = 0;
  const session: Session = { opened: open(START, { now: () => time }), words: new Set(wordsIn(START)), next: 10 };
  const { opened, words } = session;
  const { editor, out } = opened;
  /** What was done, for the message when something is wrong. */
  const history: string[] = [];
  const steps = () => editor.get().script.parts.flatMap((part) => {
    const ids: string[] = [];
    walk(part, (step) => void ids.push(step.id));
    return ids;
  });
  const logs = () => steps().filter((id) => editor.ctx().script.parts.some((part) => {
    let is = false;
    walk(part, (step) => void (is ||= step.id === id && step.name === "log"));
    return is;
  }));
  const any = <T>(list: readonly T[]): T | undefined => list[roll(Math.max(list.length, 1))];

  for (let round = 0; round < rounds; round++) {
    const before = editor.get();
    const id = any(steps());
    let did = "";
    switch (roll(18)) {
      case 0: case 1: {
        // A new word for a "Log" step. Whether it is written depends on what happens next.
        const log = any(logs());
        if (log === undefined || before.typing) break;
        did = "type";
        const [word0] = under(session, [log]);
        editor.startTyping({ step: log, key: "arg:0" }, roll(2) ? "card" : "panel");
        const word = `w${session.next++}`;
        editor.type(word.slice(0, 2));
        editor.type(`${word} typed`);
        if (roll(2)) editor.leave();
        else editor.choose(any(steps()) ?? null);
        words.delete(word0);
        words.add(word);
        break;
      }
      case 2: {
        if (id === undefined || before.typing) break;
        did = "remove";
        editor.choose(id);
        for (const word of under(session, [id])) words.delete(word);
        assert.equal(editor.remove(), true);
        break;
      }
      case 3: case 4: {
        const place = any(placesIn(opened));
        if (id === undefined || !place) break;
        did = "move";
        editor.move([id], place);
        break;
      }
      case 5: did = "nudge"; if (id !== undefined) { editor.choose(id); editor.nudge(roll(2) ? 1 : -1); } break;
      case 6: {
        const place = any(placesIn(opened));
        if (!place) break;
        did = "add";
        editor.openAdd(place);
        editor.pick(any(["log", "math.add", "for", "if", "group", "set", "heading"]));
        if (roll(3) === 0) break;
        const word = `w${session.next}`;
        if (editor.get().unfinished.find((one) => one.id === editor.get().typing?.at.step)?.entry === "log") {
          session.next++;
          editor.type(word);
          editor.take();
          words.add(word);
        }
        break;
      }
      case 7: {
        const [draft] = editor.get().unfinished;
        if (!draft) break;
        did = "fill";
        editor.startTyping({ step: draft.id, key: any(["arg:0", "arg:1", "name", "value", "0:cond", "list", "text"])! });
        editor.type(any(["$a > 1", "5", "$list", "{half", "name"])!);
        if (draft.entry === "log") editor.cancel();
        else editor.take(undefined, any(["gap", "next", "stay"] as const));
        break;
      }
      case 8: {
        if (id === undefined) break;
        did = "wrap";
        editor.wrap(any(["if", "group", "while", "try", "together"] as const)!, [id]);
        break;
      }
      case 9: did = "remove draft"; if (editor.get().unfinished[0]) editor.remove([editor.get().unfinished[0].id]); break;
      case 10: case 11: {
        did = "undo";
        const text = opened.text();
        if (editor.get().typing) editor.leave();
        if (editor.get().typing) break;
        editor.undo();
        if (roll(3) > 0) editor.redo();
        if (opened.text() !== text) for (const word of [...words]) words.delete(word);
        for (const word of wordsIn(opened.text())) words.add(word);
        break;
      }
      case 12: case 13: {
        did = "elsewhere";
        // Somebody else adds, changes or deletes a line.
        const at = opened.text().split("\n");
        const line = roll(at.length);
        const kind = roll(3);
        if (kind === 0) {
          const word = `w${session.next++}`;
          const indent = /^\s*/.exec(at[line] ?? "")![0];
          at.splice(line, 0, `${indent}log "${word}"`);
        } else if (kind === 1 && /^\s*log/.test(at[line])) at.splice(line, 1);
        else if (/^\s*log "/.test(at[line])) at[line] = at[line].replace(/"$/, ' theirs"');
        const text = at.join("\n");
        if (readScript(text).problems.some((problem) => problem.locks)) break;
        // Right after it was written, a script the editor wrote is taken for its own that comes back late.
        time += 60_000;
        old = out.length;
        editor.receive(text);
        words.clear();
        for (const word of wordsIn(opened.text())) words.add(word);
        assert.equal(opened.text(), text);
        break;
      }
      case 14: {
        did = "late";
        const late = any(out.slice(old).slice(-3));
        const text = opened.text();
        if (late !== undefined) editor.receive(late);
        assert.equal(opened.text(), text, "an own script that came back late changed something");
        break;
      }
      case 15: did = "fold"; if (id !== undefined) editor.fold(id); editor.chooseNext(roll(2) ? "range" : "only"); break;
      case 16: did = "duplicate"; if (id !== undefined && under(session, [id]).length === 0) editor.duplicate([id]); break;
      case 17: did = "cancel"; editor.cancel(); editor.useNew(); editor.choosePrevious(); break;
    }
    history.push(did);
    const said = `seed ${seed}, round ${round}: ${history.slice(-4).join(", ")}\n${opened.text()}`;
    const { script, typing } = editor.get();
    assert.deepEqual(script.problems.filter((problem) => problem.locks), [], said);
    assert.equal(readScript(script.text).text, script.text);
    // A value that could not be written is not in the script, but it is not lost.
    const kept = editor.get().unsaved.flatMap((one) => wordsIn(`"${one.text}`)).concat(typing ? wordsIn(`"${typing.text}`) : []);
    const there = wordsIn(script.text);
    for (const word of words) assert.ok(there.includes(word) || kept.includes(word), `${word} is lost. ${said}`);
    assert.equal(new Set(there).size, there.length, `a step is there twice. ${said}`);
    try {
      check(editor);
    } catch (error) {
      assert.fail(`${(error as Error).message}. ${said}`);
    }
  }

  // All the way back, and all the way on.
  editor.cancel();
  editor.useNew();
  // The last thing may have been taken back only a moment ago. The end is where nothing is left to do again.
  for (let guard = 0; editor.get().redo !== null && guard < rounds * 6; guard++) editor.redo();
  const end = editor.get().script.text;
  for (let guard = 0; editor.get().undo !== null && guard < rounds * 6; guard++) editor.undo();
  assert.equal(editor.get().undo, null);
  assert.equal(opened.text(), START, `seed ${seed}: undo does not lead back to the start`);
  assert.deepEqual([editor.get().unfinished, editor.get().unsaved], [[], []]);
  for (let guard = 0; editor.get().redo !== null && guard < rounds * 6; guard++) editor.redo();
  assert.equal(opened.text(), end, `seed ${seed}: redo does not lead to the end again`);
  assert.equal(out.at(-1) ?? START, end);
}

test("sessions at random: no step is lost, and undo leads back to the first text", () => {
  for (let seed = 1; seed <= 150; seed++) play(seed * 7919, 80);
});

test("a list of places is never empty, so a session has something to do", () => {
  assert.ok(placesIn(open("")).length === 1 && stepsOf(open(START).editor.get().script.parts[0].list).length > 3);
});
