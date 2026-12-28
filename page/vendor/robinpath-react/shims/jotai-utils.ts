// The three helpers the copied source takes from `jotai/utils`, which the kit
// does not provide (it provides `jotai`).
import { atom, type Atom, type WritableAtom } from "jotai";
import { localStorage } from "./storage";

type Update<T> = T | ((now: T) => T);

export function atomWithStorage<T>(key: string, initial: T): WritableAtom<T, [Update<T>], void> {
  const written = atom<{ value: T } | null>(null);
  const self: WritableAtom<T, [Update<T>], void> = atom(
    (get) => {
      const now = get(written);
      if (now) return now.value;
      const kept = localStorage.getItem(key);
      return kept === null ? initial : (JSON.parse(kept) as T);
    },
    (get, set, update: Update<T>) => {
      const value = typeof update === "function" ? (update as (now: T) => T)(get(self)) : update;
      localStorage.setItem(key, JSON.stringify(value));
      set(written, { value });
    },
  );
  return self;
}

/** A part of an atom's value. The last part is handed out again while it is equal, so readers do not render again. */
export function selectAtom<T, S>(source: Atom<T>, select: (value: T) => S, equal: (a: S, b: S) => boolean = Object.is): Atom<S> {
  const last = atom(() => ({}) as { kept?: { part: S } });
  return atom((get) => {
    const box = get(last);
    const part = select(get(source));
    if (box.kept && equal(box.kept.part, part)) return box.kept.part;
    box.kept = { part };
    return part;
  });
}

export type Loadable<T> = { state: "loading" } | { state: "hasData"; data: T } | { state: "hasError"; error: unknown };

/** An async atom as a value that never suspends. */
export function loadable<T>(source: Atom<Promise<T>>): Atom<Loadable<T>> {
  const settled = new WeakMap<Promise<T>, Loadable<T>>();
  const tick = atom(0);
  return atom(
    (get, { setSelf }) => {
      get(tick);
      const promise = get(source);
      const done = settled.get(promise);
      if (done) return done;
      const settle = (result: Loadable<T>) => {
        settled.set(promise, result);
        setSelf();
      };
      promise.then((data) => settle({ state: "hasData", data }), (error) => settle({ state: "hasError", error }));
      return { state: "loading" } as Loadable<T>;
    },
    (_get, set) => set(tick, (n) => n + 1),
  );
}
