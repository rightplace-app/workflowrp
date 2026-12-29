/**
 * Which names are marked: where the chosen step gets its values from, and who uses what it makes. Only
 * the steps that really make or read that value are marked, not every step with a name spelled the same.
 */
import { makersOf, makesOf, readsOf, usersOf } from "../../model/names.ts";
import { findStep } from "../../model/read.ts";
import type { Script } from "../../model/types.ts";

/** The names to mark on one step, each with a blank before and behind it; "" for none. A plain text, so that it is quickly compared. */
export interface Marked {
  made: string;
  read: string;
  /** What the pointer shows here: for the word at this place, or without one for the whole step. */
  tip?: string;
  at?: string;
}

export const NONE: Marked = { made: "", read: "" };

/** Gives for a step, or for the card a function begins with, what is marked on it. */
export type Marks = (id: string) => Marked;

export const joined = (names: Iterable<string> | undefined): string => {
  const all = [...new Set(names)];
  return all.length > 0 ? ` ${all.join(" ")} ` : "";
};

/** `finding`: a name that is looked for. Then all steps that make or read it are marked, whatever is chosen. */
export function marksOf(script: Script, chosen: readonly string[], finding: string | null): Marks {
  if (finding !== null) {
    return (id) => {
      const step = findStep(script, id);
      if (!step) return NONE;
      return { made: joined(makesOf(step).filter((name) => name === finding)), read: joined(readsOf(script, step).filter((name) => name === finding)) };
    };
  }
  if (chosen.length !== 1) return () => NONE;
  const [id] = chosen;
  const made = new Map<string, string[]>();
  const read = new Map<string, string[]>();
  const note = (map: Map<string, string[]>, step: string, name: string) => {
    if (step !== id) map.set(step, [...(map.get(step) ?? []), name]);
  };
  for (const { name, by } of makersOf(script, id)) for (const maker of by) note(made, maker.id, name);
  for (const { id: user, name } of usersOf(script, id)) note(read, user, name);
  return (step) => (made.has(step) || read.has(step) ? { made: joined(made.get(step)), read: joined(read.get(step)) } : NONE);
}

/** The places where a step gives a name to something. Everywhere else a name is read. */
const MAKES = /^(name|key|error|result|\d+:name:\d+|\d+:result)$/;

export const isMadeAt = (key: string): boolean => MAKES.test(key);

/** Whether this value is marked, and as what. `inputs`: it stands on the first card of a function, where all names are what it gets. */
export function markOf(word: { t: string; s: string; full?: string; code?: string; key?: string }, { made, read }: Marked, inputs = false): "" | "made" | "read" {
  if (made === "" && read === "") return "";
  if (word.t !== "n" && word.t !== "v") return "";
  const names = (word.code ?? word.full ?? word.s).match(/\$[A-Za-z_]\w*/g) ?? [];
  const isIn = (all: string) => names.some((name) => all.includes(` ${name} `));
  if (word.t === "n" && (inputs || MAKES.test(word.key ?? ""))) return isIn(made) ? "made" : "";
  return isIn(read) ? "read" : "";
}
