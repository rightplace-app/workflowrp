/** What came of the saved runs, on this computer: a run belongs to the computer it ran on, as its log does. */
import { readKey } from "../saved-runs.ts";
import type { RunValue } from "../saved-runs.ts";
import type { Store } from "./keeper.ts";
import { spotOf } from "./spot.ts";
import type { Run } from "./types.ts";

/** A run that is over. `saved`: whose it is. */
export type Past = Pick<Run, "id" | "state" | "startedAt" | "endedAt" | "result" | "problem" | "spot" | "by"> & { saved: string; values: readonly RunValue[] };
/** With its log. */
export type PastWhole = Past & Pick<Run, "lines" | "hidden">;

export interface History {
  /** Keeps it when it is one of a saved run and has begun. */
  add(run: Run): Promise<void>;
  /** The newest first, without their logs. */
  of(saved: string): Promise<Past[]>;
  /** The newest one of each saved run. */
  last(): Promise<Map<string, Past>>;
  whole(id: string): Promise<PastWhole | null>;
  forget(saved: string): Promise<void>;
}

const LINES_MAX = 300;
const TEXT_MAX = 100_000;

/** The end of the log, as much of it as is kept. */
export function endOfLog({ lines, hidden }: Pick<Run, "lines" | "hidden">): Pick<Run, "lines" | "hidden"> {
  let from = lines.length;
  for (let length = 0; from > 0 && lines.length - from < LINES_MAX; from--) if ((length += lines[from - 1].text.length) > TEXT_MAX) break;
  return { lines: lines.slice(from), hidden: hidden + from };
}

export function createHistory(store: Store): History {
  const read = async <T>(sql: string, params: unknown[]): Promise<T[]> => (await store.query<{ record: string }>(sql, params)).map(({ record }) => JSON.parse(record) as T);
  return {
    async add(run) {
      const { saved } = readKey(run.workflow);
      if (saved === null || run.endedAt === null || run.state === "refused") return;
      const { id, state, startedAt, endedAt, result, problem, by, values = [] } = run;
      const kept: PastWhole = { id, saved, state, startedAt, endedAt, result, problem, spot: spotOf(run.script, problem), by, values, ...endOfLog(run) };
      await store.execute("INSERT OR REPLACE INTO history (id, saved, ended_at, record) VALUES (?, ?, ?, ?)", [id, saved, endedAt, JSON.stringify(kept)]);
      await store.execute("DELETE FROM history WHERE saved = ? AND id NOT IN (SELECT id FROM history WHERE saved = ? ORDER BY ended_at DESC LIMIT 100)", [saved, saved]);
    },
    of: (saved) => read<Past>("SELECT json_remove(record, '$.lines') AS record FROM history WHERE saved = ? ORDER BY ended_at DESC", [saved]),
    last: async () => new Map((await read<Past>("SELECT json_remove(record, '$.lines') AS record FROM history AS one WHERE ended_at = (SELECT MAX(ended_at) FROM history WHERE saved = one.saved)", [])).map((one) => [one.saved, one])),
    whole: async (id) => (await read<PastWhole>("SELECT record FROM history WHERE id = ?", [id]))[0] ?? null,
    forget: async (saved) => void (await store.execute("DELETE FROM history WHERE saved = ?", [saved])),
  };
}
