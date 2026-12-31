/**
 * Keeps the runs that wait for a person, on this computer, and calls the person for them.
 *
 * They are in a database of the Resource that is never synchronized: a run belongs to the computer it was
 * started on. A row goes through this: asked (`answered_at` empty), answered, gone. It stays while the run goes on
 * after the answer, so that nothing is lost when RightPlace is closed in that moment.
 *
 * Only the page can answer. There is no method for it, so that no agent can approve in the person's name.
 */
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
  open: Pick<PastCall, "mark" | "clock">;
  question: Question;
  lines: readonly LogLine[];
  hidden: number;
}

export interface Keeper {
  save(record: Waiting): Promise<void>;
  /** Writes the answer to this question. False when somebody else did, or when the run is gone. */
  take(id: string, askedAt: number, yes: boolean): Promise<boolean>;
  drop(id: string): Promise<void>;
  /** `open`: they wait. `left`: they were answered and never came to an end; whoever claims one goes on with it. */
  load(): Promise<{ open: Waiting[]; left: { record: Waiting; yes: boolean; claim(): Promise<boolean> }[] }>;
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
  resolve(id: string): Promise<unknown>;
}

const TABLE = "CREATE TABLE waiting (id TEXT PRIMARY KEY, workflow TEXT NOT NULL, asked_at INTEGER NOT NULL, record TEXT NOT NULL, answer INTEGER, answered_at INTEGER)";
/** A run may take a minute after the answer. After so long nobody works on it any more. */
export const LEFT_MS = 120_000;

interface Row { id: string; record: string; answer: number | null; answered_at: number | null }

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
  const ring = (record: Waiting) => void bell?.put(record).catch(() => undefined);
  const hush = (id: string) => void bell?.resolve(id).catch(() => undefined);
  return {
    async save(record) {
      await open();
      await store.execute("INSERT OR REPLACE INTO waiting (id, workflow, asked_at, record, answer, answered_at) VALUES (?, ?, ?, ?, NULL, NULL)", [record.id, record.workflow, record.question.askedAt, JSON.stringify(record)]);
      ring(record);
    },
    async take(id, askedAt, yes) {
      await open();
      const changed = await store.execute("UPDATE waiting SET answer = ?, answered_at = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL", [yes ? 1 : 0, now(), id, askedAt]);
      hush(id);
      return changed === 1;
    },
    async drop(id) {
      hush(id);
      await open();
      await store.execute("DELETE FROM waiting WHERE id = ?", [id]);
    },
    async load() {
      await open();
      const rows = await store.query<Row>("SELECT id, record, answer, answered_at FROM waiting ORDER BY asked_at", []);
      const read = rows.map((row) => ({ row, record: JSON.parse(row.record) as Waiting }));
      const waiting = read.filter(({ row }) => row.answered_at === null).map(({ record }) => record);
      waiting.forEach(ring);
      return {
        open: waiting,
        left: read.filter(({ row }) => row.answered_at !== null && row.answered_at < now() - LEFT_MS).map(({ row, record }) => ({
          record,
          yes: row.answer === 1,
          claim: async () => (await store.execute("UPDATE waiting SET answered_at = ? WHERE id = ? AND answered_at = ?", [now(), row.id, row.answered_at])) === 1,
        })),
      };
    },
  };
}
