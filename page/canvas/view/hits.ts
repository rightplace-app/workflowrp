/**
 * What the search field of the step list has found, for the canvas, its map and the picture of the whole
 * part. It is kept beside the editor and not in it: looking for something changes nothing in the workflow.
 */
import { useSyncExternalStore } from "react";
import { walk } from "../model/read.ts";
import type { Step } from "../model/types.ts";
import type { Found, Use } from "./list-rows.ts";

/** What a step has to do with it: it makes or reads the name that is looked for, or it has the words. */
export type HitUse = Use | "words";

export interface Hits {
  uses: ReadonlyMap<string, HitUse>;
  /** The one name that is looked for; `null` for words, and for letters with which several names begin. */
  name: string | null;
}

export interface HitStore {
  get(): Hits | null;
  set(hits: Hits | null): void;
  subscribe(listener: () => void): () => void;
}

export function createHits(): HitStore {
  let now: Hits | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set(hits) {
      if (hits === now || (hits && now && isSame(hits, now))) return;
      now = hits;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const isSame = (a: Hits, b: Hits): boolean => a.name === b.name && a.uses.size === b.uses.size && [...a.uses].every(([id, use]) => b.uses.get(id) === use);

const NOBODY = createHits();
export const useHits = (store: HitStore = NOBODY): Hits | null => useSyncExternalStore(store.subscribe, store.get);

export function hitsOf({ rows, name }: Found): Hits {
  const uses = new Map<string, HitUse>();
  for (const row of rows) if (row.kind === "step" || row.kind === "draft") uses.set(row.id, row.kind === "step" && row.use ? row.use : "words");
  return { uses, name: name?.name ?? null };
}

/** How many of them stand in a folded block, or in one of its ways. The block itself is not counted: one sees it. */
export function hitsInside(step: Step, way: string | null, hits: Hits | null): number {
  if (!hits || hits.uses.size === 0) return 0;
  let count = 0;
  for (const one of step.ways) if (way === null || one.id === way) walk(one.list, ({ id }) => void (hits.uses.has(id) && count++));
  return count;
}

export const foundInside = (count: number): string => (count === 1 ? "1 found inside" : `${count} found inside`);
