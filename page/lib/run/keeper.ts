/**
 * Keeps the runs that wait for a person, on this computer, and calls the person for them.
 *
 * They are in a database of the Resource that is never synchronized: a run belongs to the computer it was
 * started on. A row goes through this: asked (`answered_at` empty), answered, gone. It stays while the run goes on
 * after the answer, so that nothing is lost when RightPlace is closed in that moment. Whether somebody still works
 * on such a run is not told by the clock: a computer that slept would make every run look old. It is looked at
 * again and again, which nobody does while the computer sleeps, for longer than a run can take.
 *
 * Only the page can answer. There is no method for it, so that no agent can approve in the person's name.
 */
import type { RunValue } from "../saved-runs.ts";
import type { PastCall } from "./frames.ts";
import type { LogLine } from "./log.ts";
import type { LeftOut, Question } from "./types.ts";

export interface Waiting {
  id: string;
  workflow: string;
  script: string;
  leftOut: LeftOut;
  startedAt: number;
  seed: string;
  past: PastCall[];
  open: Pick<PastCall, "mark" | "key" | "isPersons" | "clock">;
  /** What it began with, and the place it waits at. */
  values?: readonly RunValue[];
  /** What a person chose in it, with the names of it. */
  chosen?: RunValue[];
  by?: "page" | "widget";
  at?: { line: number; column: number };
  question: Question;
  lines: readonly LogLine[];
  hidden: number;
}

export interface Keeper {
  save(record: Waiting): Promise<void>;
  /** Writes to whom the question goes now. False when it was answered, or another window has put it to somebody first. */
  change(record: Waiting): Promise<boolean>;
  /** Writes the answer to this question. False when somebody else did, or when the run is gone. */
  take(id: string, asked: { askedAt: number; turn?: number }, answer: unknown): Promise<boolean>;
  /** With `askedAt` only while exactly this question waits. */
  /** `asked`: when it asked for the last time, so that this call to the person ends with it. */
  drop(id: string, askedAt?: number, asked?: number): Promise<void>;
  /** This page still works on a run that was answered: nobody else takes it up. */
  renew(id: string): Promise<void>;
  /** Calls the person to those that wait for one: once for each question, however often it is told. */
  ring(records: readonly Waiting[]): void;
  /** `open`: they wait. `left`: they were answered and never came to an end; whoever claims one goes on with it. */
  load(): Promise<{ open: Waiting[]; left: { record: Waiting; answer: unknown; claim(): Promise<boolean> }[] }>;
}

export interface Store {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  /** How many rows it changed. */
  execute(sql: string, params?: unknown[]): Promise<number>;
  migrate(migrations: { id: string; sql: string }[]): Promise<unknown>;
}

/** RightPlace's list of what a person must answer. */
export interface Bell {
  put(record: Waiting): Promise<unknown>;
  /** `askedAt`: which question of the run. */
  resolve(id: string, askedAt: number): Promise<unknown>;
}

const TABLE = "CREATE TABLE waiting (id TEXT PRIMARY KEY, workflow TEXT NOT NULL, asked_at INTEGER NOT NULL, record TEXT NOT NULL, answer TEXT, answered_at INTEGER)";
/** Which turn of the question the row has. An answer, and the next turn, count only for the one that was seen. */
const TURN = "COALESCE(json_extract(record, '$.question.to.turn'), 0)";
/** A page looks every five seconds, and a run ends 65 seconds after the answer at the latest. One that may take longer says so again and again (`renew`). */
export const LEFT_LOOKS = 15;

interface Row { id: string; record: string; answer: string | null; answered_at: number | null }

export function createKeeper({ store, bell, now = Date.now }: { store: Store; bell: Bell | null; now?: () => number }): Keeper {
  let ready: Promise<unknown> | null = null;
  const open = async () => {
    ready ??= store.migrate([{ id: "001", sql: TABLE }]);
    try {
      await ready;
    } catch (error) {
      ready = null;
      throw error;
    }
  };
  // Somebody who has switched the notifications off, or an older RightPlace, still has the list in the page.
  /** How often a row was seen as it is: answered then, and not touched since. */
  const looks = new Map<string, { at: number; times: number }>();
  /** What this one has called the person to, by the time of its question. */
  const rung = new Map<string, number>();
  /** What stands in the rows this one has answered or taken up. */
  const ours = new Map<string, number>();
  const ring = (record: Waiting) => {
    const { askedAt, to } = record.question;
    // Only what the person has to answer.
    if (!bell || to || rung.get(record.id) === askedAt) return;
    hush(record.id);
    rung.set(record.id, askedAt);
    void bell.put(record).catch(() => void (rung.get(record.id) === askedAt && rung.delete(record.id)));
  };
  const hush = (id: string, askedAt = rung.get(id)) => {
    if (rung.get(id) === askedAt) rung.delete(id);
    if (askedAt !== undefined) void bell?.resolve(id, askedAt).catch(() => undefined);
  };
  return {
    async save(record) {
      await open();
      await store.execute("INSERT OR REPLACE INTO waiting (id, workflow, asked_at, record, answer, answered_at) VALUES (?, ?, ?, ?, NULL, NULL)", [record.id, record.workflow, record.question.askedAt, JSON.stringify(record)]);
      ring(record);
    },
    async change(record) {
      await open();
      const { askedAt, to } = record.question;
      return (await store.execute(`UPDATE waiting SET record = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL AND ${TURN} = ?`, [JSON.stringify(record), record.id, askedAt, (to?.turn ?? 0) - 1])) === 1;
    },
    async take(id, { askedAt, turn = 0 }, answer) {
      await open();
      const at = now();
      const changed = await store.execute(`UPDATE waiting SET answer = ?, answered_at = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL AND ${TURN} = ?`, [JSON.stringify(answer), at, id, askedAt, turn]);
      if (changed === 1) ours.set(id, at);
      hush(id, askedAt);
      return changed === 1;
    },
    async drop(id, askedAt, asked) {
      if (askedAt === undefined) hush(id, asked);
      await open();
      if (askedAt === undefined) await store.execute("DELETE FROM waiting WHERE id = ?", [id]);
      else if ((await store.execute("DELETE FROM waiting WHERE id = ? AND asked_at = ? AND answered_at IS NULL", [id, askedAt])) === 1) hush(id, askedAt);
    },
    async renew(id) {
      const at = ours.get(id);
      if (at === undefined) return;
      const next = Math.max(now(), at + 1);
      if ((await store.execute("UPDATE waiting SET answered_at = ? WHERE id = ? AND answered_at = ?", [next, id, at])) === 1) ours.set(id, next);
    },
    ring: (records) => records.forEach(ring),
    async load() {
      await open();
      const rows = await store.query<Row>("SELECT id, record, answer, answered_at FROM waiting ORDER BY asked_at", []);
      const read = rows.map((row) => ({ row, record: JSON.parse(row.record) as Waiting }));
      const waiting = read.filter(({ row }) => row.answered_at === null).map(({ record }) => record);
      // Answered or gone in another window meanwhile.
      for (const [id, askedAt] of [...rung]) if (!waiting.some((one) => one.id === id && one.question.askedAt === askedAt)) hush(id);
      for (const id of [...looks.keys()]) if (!rows.some((row) => row.id === id && row.answered_at !== null)) looks.delete(id);
      for (const { id, answered_at: at } of rows) if (at !== null) looks.set(id, { at, times: looks.get(id)?.at === at ? looks.get(id)!.times + 1 : 1 });
      return {
        open: waiting,
        left: read.filter(({ row }) => row.answered_at !== null && looks.get(row.id)!.times >= LEFT_LOOKS).map(({ row, record }) => ({
          record,
          answer: JSON.parse(row.answer!) as unknown,
          claim: async () => {
            const at = Math.max(now(), row.answered_at! + 1);
            const isOurs = (await store.execute("UPDATE waiting SET answered_at = ? WHERE id = ? AND answered_at = ?", [at, row.id, row.answered_at])) === 1;
            if (isOurs) ours.set(row.id, at);
            return isOurs;
          },
        })),
      };
    },
  };
}
