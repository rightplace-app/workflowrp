import assert from "node:assert/strict";
import { test } from "node:test";
import type { Workflow } from "../api.ts";
import { createDraft, isHeld, SAVE_AFTER_MS, type Draft, type Edit } from "./draft.ts";

const tick = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const CHANGED_SINCE = Object.assign(new Error("the workflow was changed since it was read"), { code: "CHANGED_SINCE" });
const NOT_FOUND = Object.assign(new Error("no workflow with this id"), { code: "NOT_FOUND" });

/** A disk with one workflow, a clock that only moves when it is told to, and pages that look at it. */
function world(script = "one\n", key = `r/${Math.random()}`) {
  let row: Workflow | null = { id: "w", name: "W", description: "", icon: null, createdAt: 1, updatedAt: 1, script };
  const waiting: { run: () => void; ms: number }[] = [];
  const heard = new Set<Draft>();
  /** These pages are not told that something has changed. */
  const deaf = new Set<Draft>();
  const wrong = { read: 0, write: 0, isAnswerLost: false };
  let gate: Promise<void> | null = null;
  const writes: Edit[] = [];
  const put = (edit: Edit): Workflow => {
    if (!row) throw NOT_FOUND;
    row = { ...row, ...edit, updatedAt: row.updatedAt + 1 };
    for (const draft of heard) if (!deaf.has(draft)) draft.heard();
    return { ...row };
  };
  return {
    key,
    writes,
    wrong,
    deaf,
    script: () => row?.script,
    row: () => row,
    /** Somebody else writes. */
    agent: (text: string) => void put({ script: text }),
    put,
    remove() {
      row = null;
      for (const draft of heard) draft.heard();
    },
    /** A write waits until it is let go. */
    hold() {
      let go = () => {};
      gate = new Promise((resolve) => (go = resolve));
      return () => ((gate = null), go());
    },
    async open(): Promise<Draft> {
      const draft = createDraft({
        key,
        read: async () => {
          if (wrong.read > 0) throw (wrong.read--, new Error("the folder is busy"));
          if (!row) throw NOT_FOUND;
          return { ...row };
        },
        write: async (edit, ifUpdatedAt) => {
          await gate;
          if (row && row.updatedAt !== ifUpdatedAt) throw CHANGED_SINCE;
          writes.push(edit);
          if (wrong.write > 0) {
            wrong.write--;
            if (wrong.isAnswerLost) put(edit);
            throw new Error("The file is read-only");
          }
          return put(edit);
        },
        later: (run, ms) => {
          const one = { run, ms };
          waiting.push(one);
          return () => void (waiting.includes(one) && waiting.splice(waiting.indexOf(one), 1));
        },
      });
      heard.add(draft);
      draft.open();
      await tick();
      return draft;
    },
    async close(draft: Draft) {
      heard.delete(draft);
      draft.close();
      await tick();
    },
    /** All that waits is done now. */
    async wait() {
      await tick();
      for (const one of waiting.splice(0)) one.run();
      await tick();
    },
    waits: () => waiting.map((one) => one.ms),
  };
}
const says = (draft: Draft) => {
  const { shown, state, conflict, error, revision } = draft.get();
  return { script: shown?.script, state, conflict, error, revision };
};

test("what is typed is saved a moment later, and what somebody else writes is shown", async () => {
  const w = world();
  const draft = await w.open();
  assert.deepEqual(says(draft), { script: "one\n", state: "saved", conflict: false, error: "", revision: 0 });
  draft.edit({ script: "two\n" });
  assert.equal(draft.get().state, "unsaved");
  assert.deepEqual(w.waits(), [SAVE_AFTER_MS]);
  await w.wait();
  assert.deepEqual(says(draft), { script: "two\n", state: "saved", conflict: false, error: "", revision: 0 });
  assert.equal(w.script(), "two\n");
  w.agent("three\n");
  await tick();
  assert.deepEqual(says(draft), { script: "three\n", state: "saved", conflict: false, error: "", revision: 1 });
  assert.equal(w.writes.length, 1);
});

test("a change that comes while a save is on its way is not written over, and asked about", async () => {
  // Nobody may have told this page of the change yet.
  for (const [isMine, isTold] of [[true, true], [false, true], [true, false], [false, false]]) {
    const w = world();
    const draft = await w.open();
    if (!isTold) w.deaf.add(draft);
    draft.edit({ script: "mine\n" });
    const go = w.hold();
    void draft.flush();
    await tick();
    w.agent("agent\n");
    await tick();
    go();
    await tick();
    assert.deepEqual([w.script(), w.writes], ["agent\n", []], "nothing was written over it");
    assert.deepEqual([draft.get().conflict, draft.get().error, draft.get().shown?.script], [true, "", "mine\n"], "the person is asked");
    if (isMine) draft.keepMine();
    else draft.useTheirs();
    await tick();
    assert.equal(w.script(), isMine ? "mine\n" : "agent\n");
    assert.deepEqual([draft.get().shown?.script, draft.get().state, draft.get().conflict], [w.script(), "saved", false]);
    if (!isMine) assert.equal(draft.get().over, "one\n", "it was made on what was there before");
  }
});

test("a new name by somebody else keeps no script from being saved, and stays", async () => {
  const w = world();
  const draft = await w.open();
  w.deaf.add(draft);
  w.put({ name: "By the agent" });
  draft.edit({ script: "mine\n" });
  await draft.flush();
  assert.deepEqual([w.row()?.script, w.row()?.name], ["mine\n", "By the agent"]);
  assert.deepEqual([draft.get().state, draft.get().conflict, draft.get().shown?.name], ["saved", false, "By the agent"]);
});

test("a change that comes after a save has arrived is shown, and not asked about", async () => {
  const w = world();
  const draft = await w.open();
  draft.edit({ script: "mine\n" });
  await draft.flush();
  w.agent("mine and the agent's\n");
  await tick();
  assert.deepEqual(says(draft), { script: "mine and the agent's\n", state: "saved", conflict: false, error: "", revision: 1 });
});

test("a version that could not be read is said, asked for again, and never written over", async () => {
  const w = world();
  const draft = await w.open();
  w.wrong.read = 1;
  w.agent("agent\n");
  await tick();
  assert.equal(draft.get().unread, "", "the second try may go well");
  w.wrong.read = 1;
  draft.edit({ script: "mine\n" });
  await draft.flush();
  assert.equal(draft.get().unread, "the folder is busy");
  assert.equal(w.writes.length, 0);
  assert.equal(w.script(), "agent\n");
  assert.equal(draft.get().state, "failed");
  await w.wait();
  assert.deepEqual([draft.get().unread, draft.get().conflict, w.script()], ["", true, "agent\n"]);

  const x = world();
  const other = await x.open();
  x.wrong.read = 1;
  x.agent("agent\n");
  await tick();
  await x.wait();
  assert.deepEqual([other.get().unread, other.get().shown?.script], ["", "agent\n"]);
});

test("a workflow that can not be read at first is read when one tries again", async () => {
  const w = world();
  w.wrong.read = 1;
  const draft = await w.open();
  assert.deepEqual([draft.get().shown, draft.get().unread], [null, "the folder is busy"]);
  draft.again();
  await tick();
  assert.deepEqual([draft.get().shown?.script, draft.get().unread], ["one\n", ""]);
});

test("the same change by both asks for nothing", async () => {
  const w = world();
  const draft = await w.open();
  draft.edit({ script: "both\n" });
  w.agent("both\n");
  await w.wait();
  assert.deepEqual([draft.get().conflict, draft.get().state, w.writes.length], [false, "saved", 0]);
});

test("the question goes when both are the same again, or the other one was taken back", async () => {
  for (const next of ["mine\n", "one\n"]) {
    const w = world();
    const draft = await w.open();
    draft.edit({ script: "mine\n" });
    w.agent("agent\n");
    await tick();
    assert.equal(draft.get().conflict, true);
    w.agent(next);
    await w.wait();
    assert.deepEqual([draft.get().conflict, draft.get().state, w.script()], [false, "saved", "mine\n"]);
  }
});

test("nothing is unsaved when the disk says what is shown", async () => {
  // The answer was lost, and the script had arrived.
  const w = world();
  const draft = await w.open();
  Object.assign(w.wrong, { write: 1, isAnswerLost: true });
  draft.edit({ script: "two\n" });
  await draft.flush();
  await tick();
  assert.deepEqual([draft.get().state, draft.get().error, draft.get().conflict], ["saved", "", false]);

  // It was not saved, and then taken back.
  const x = world();
  const other = await x.open();
  x.wrong.write = 1;
  other.edit({ script: "two\n" });
  await other.flush();
  await tick();
  assert.deepEqual([other.get().state, other.get().error], ["failed", "The file is read-only"]);
  other.edit({ script: "one\n" });
  assert.deepEqual([other.get().state, other.get().error], ["saved", ""]);
});

test("what could not be saved is there again with its reason, and is only asked about when somebody changed it", async () => {
  for (const isChanged of [false, true]) {
    const w = world();
    const draft = await w.open();
    w.wrong.write = 2;
    draft.edit({ script: "mine\n" });
    await draft.flush();
    await w.close(draft);
    assert.equal(isHeld(w.key), true);
    if (isChanged) w.agent("agent\n");
    const again = await w.open();
    assert.equal(isHeld(w.key), false);
    assert.deepEqual([again.get().shown?.script, again.get().conflict, again.get().error], ["mine\n", isChanged, "The file is read-only"]);
    if (isChanged) {
      again.useTheirs();
      assert.equal(again.get().over, "one\n");
    } else again.again();
    await tick();
    assert.deepEqual([w.script(), again.get().state], [isChanged ? "agent\n" : "mine\n", "saved"]);
  }
});

test("only what was changed is written: the name of somebody else stays", async () => {
  const w = world();
  const draft = await w.open();
  w.put({ name: "By the agent" });
  await tick();
  draft.edit({ script: "two\n" });
  await draft.flush();
  assert.deepEqual(w.writes, [{ script: "two\n" }]);
  assert.equal(w.row()?.name, "By the agent");
  assert.equal(draft.get().shown?.name, "By the agent");
});

test("a workflow that was deleted is said to be gone, with what was typed, and nothing is asked", async () => {
  const w = world();
  const draft = await w.open();
  draft.edit({ script: "mine\n" });
  w.agent("agent\n");
  await tick();
  w.remove();
  await w.wait();
  assert.equal(draft.get().missing, true);
  assert.equal(draft.get().conflict, false);
  assert.equal(draft.get().shown?.script, "mine\n");
});

test("typing goes on while a save is on its way", async () => {
  const w = world();
  const draft = await w.open();
  draft.edit({ script: "two\n" });
  const go = w.hold();
  void draft.flush();
  await tick();
  draft.edit({ script: "three\n" });
  go();
  await tick();
  assert.deepEqual(says(draft), { script: "three\n", state: "unsaved", conflict: false, error: "", revision: 0 });
  await w.wait();
  assert.deepEqual([w.script(), draft.get().state], ["three\n", "saved"]);
});

test("a change made on an older script of somebody else is asked about", async () => {
  const w = world();
  const draft = await w.open();
  w.agent("agent\n");
  await tick();
  draft.edit({ script: "mine\n" }, 0);
  await w.wait();
  assert.deepEqual([draft.get().conflict, w.script()], [true, "agent\n"]);
  draft.keepMine();
  await tick();
  assert.equal(w.script(), "mine\n");
});
