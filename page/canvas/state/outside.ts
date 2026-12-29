/**
 * What somebody else did to the workflow while it was open here: which steps say something else, are new,
 * stand in another place or are gone, and what they said before. The steps carry a mark until one has
 * looked at them. Only in memory: whoever opens the workflow again sees it as it is.
 */
import { wordsOf } from "../model/identity.ts";
import { walk } from "../model/read.ts";
import { sentence, tell } from "../model/sentence.ts";
import type { Ctx } from "../model/sentence.ts";
import type { List, Script, Step } from "../model/types.ts";

/** `tab`: this app in another tab or window. `agent`: anything else that can write a workflow, nearly always an agent. */
export type Who = "agent" | "tab" | "both";

export interface Change {
  what: "changed" | "new" | "moved" | "gone";
  who: Who;
  /** When it was changed last. */
  at: number;
  /** One sentence: what it said before, or what was done to it. */
  was: string;
  /** Its own words in the script before. When they are back, nothing has changed. */
  words: string;
  /** One has looked at it, or it stands in a new block that has the mark. */
  seen: boolean;
}

export interface Elsewhere {
  /** When the last of it came. */
  at: number;
  who: Who;
  /** By the id of the step. Empty when only something else in the script is another one, or when it cannot be read. */
  steps: ReadonlyMap<string, Change>;
}

/* ------------------------------------------------------------ comparing */

interface Known { step: Step; list: string; up: string | null }

function stepsIn(script: Script): { known: Map<string, Known>; lists: Map<string, string[]> } {
  const known = new Map<string, Known>();
  const lists = new Map<string, string[]>();
  const go = (list: List, up: string | null): void => {
    const steps = list.items.filter((item) => item.type === "step");
    lists.set(list.id, steps.map((step) => step.id));
    for (const step of steps) {
      known.set(step.id, { step, list: list.id, up });
      for (const way of step.ways) go(way.list, step.id);
    }
  };
  for (const part of script.parts) go(part.list, null);
  return { known, lists };
}

/** Those that have to go so that the others stand in the order they had: the fewest there can be. */
function outOfOrder(before: readonly string[], after: readonly string[]): Set<string> {
  const place = new Map(before.map((id, index) => [id, index]));
  const both = after.filter((id) => place.has(id));
  // The last one of the best row of each length, and for each step the one before it in its row.
  const ends: string[] = [];
  const above = new Map<string, string | undefined>();
  for (const id of both) {
    let low = 0;
    for (let high = ends.length; low < high; ) {
      const middle = (low + high) >> 1;
      if (place.get(ends[middle])! < place.get(id)!) low = middle + 1;
      else high = middle;
    }
    above.set(id, ends[low - 1]);
    ends[low] = id;
  }
  const kept = new Set<string>();
  for (let id = ends.at(-1); id !== undefined; id = above.get(id)) kept.add(id);
  return new Set(both.filter((id) => !kept.has(id)));
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

function wasWords(before: Ctx, old: Step, after: Ctx, step: Step): string {
  const said = tell(sentence(old, before));
  if (said !== tell(sentence(step, after))) return `It said: ${said}`;
  if ((old.note?.text ?? "") !== (step.note?.text ?? "")) return old.note ? `Its note was: ${oneLine(old.note.text)}` : "It has a note now";
  return "It says the same, only written in another way";
}

/** What is not the same in the two scripts. Both can be read. */
function changesIn(before: Ctx, after: Ctx, by: Pick<Change, "who" | "at">): Map<string, Change> {
  const [was, now] = [stepsIn(before.script), stepsIn(after.script)];
  const moved = new Set([...now.lists].flatMap(([list, ids]) => [...outOfOrder(was.lists.get(list) ?? [], ids)]));
  const found = new Map<string, Change>();
  for (const [id, { step, list, up }] of now.known) {
    const old = was.known.get(id);
    if (!old) {
      found.set(id, { ...by, what: "new", was: "It is new", words: "", seen: up !== null && found.get(up)?.what === "new" });
      continue;
    }
    const words = wordsOf(before.script, old.step);
    if (words !== wordsOf(after.script, step)) found.set(id, { ...by, what: "changed", was: wasWords(before, old.step, after, step), words, seen: false });
    else if (old.list !== list || moved.has(id)) found.set(id, { ...by, what: "moved", was: "It stood in another place", words, seen: false });
  }
  for (const [id, { step }] of was.known) if (!now.known.has(id)) found.set(id, { ...by, what: "gone", was: "", words: wordsOf(before.script, step), seen: true });
  return found;
}

/* -------------------------------------------------------- keeping the marks */

const isMarked = (one: Change): boolean => !one.seen;
const marksIn = (one: Elsewhere): boolean => [...one.steps.values()].some(isMarked);

const bothOf = (one: Who, other: Who): Who => (one === other ? one : "both");

/** Who did it and when, for a script that cannot be read: nobody can tell its steps apart. */
export const touched = (old: Elsewhere | null, who: Who, at: number): Elsewhere => ({ at, who: old ? bothOf(old.who, who) : who, steps: old?.steps ?? new Map() });

/** One more change by somebody else. What came before and was not looked at stays, with the words one has seen last. */
export function joined(old: Elsewhere | null, before: Ctx, after: Ctx, who: Who, at: number): Elsewhere | null {
  const steps = new Map(old?.steps);
  const { known } = stepsIn(after.script);
  for (const [id, change] of changesIn(before, after, { who, at })) {
    const one = steps.get(id);
    if (!one || (one.seen && one.what !== "new")) steps.set(id, change);
    else if (one.what === "new") change.what === "gone" ? steps.delete(id) : null;
    else if (change.what === "gone") steps.set(id, { ...change, words: one.words });
    // Back to what it said before: there is nothing to look at any more.
    else if (one.what === "changed" && one.words === wordsOf(after.script, known.get(id)!.step)) steps.delete(id);
    else if (one.what === "moved") steps.set(id, change);
    else steps.set(id, { ...one, at, who: bothOf(one.who, who) });
  }
  const next = { ...touched(old, who, at), steps };
  // The same steps in the same words: a comment or an empty line, or something that was taken back, or repaired.
  const isBack = (old !== null && old.steps.size > 0) || before.script.text === after.script.text;
  return isBack && steps.size === 0 ? null : next;
}

/** After something was done here. Without a mark there is nothing left to look at, and one goes on working. */
export function settled(one: Elsewhere | null, script: Script | null): Elsewhere | null {
  if (!one || !script) return one;
  const there = new Set<string>();
  for (const part of script.parts) walk(part, (step) => void there.add(step.id));
  const gone = [...one.steps].filter(([id, change]) => isMarked(change) && !there.has(id));
  const next = gone.length === 0 ? one : { ...one, steps: new Map([...one.steps].map(([id, change]) => [id, there.has(id) ? change : { ...change, seen: true }])) };
  return marksIn(next) ? next : null;
}

/** One has looked at this step, or with `null` at all of them. With the last mark all of it goes. */
export function looked(one: Elsewhere | null, id: string | null): Elsewhere | null {
  if (!one || (id !== null && one.steps.get(id)?.seen !== false)) return one;
  const next = { ...one, steps: new Map([...one.steps].map(([step, change]) => [step, id === null || step === id ? { ...change, seen: true } : change])) };
  return marksIn(next) ? next : null;
}

/** What was there before the change that is taken back now. What one has looked at meanwhile does not get its mark again. */
export function resumed(before: Elsewhere | null, now: Elsewhere | null): Elsewhere | null {
  if (!before || !now) return null;
  const next = { ...before, steps: new Map([...before.steps].map(([id, change]) => [id, { ...change, seen: change.seen || now.steps.get(id)?.seen === true }])) };
  return marksIn(next) ? next : null;
}

/* ------------------------------------------------------------ in words */

/** The mark of a step: a word for its card, and a sentence for whoever points at it. */
export const markOf = (one: Elsewhere | null, id: string): Change | null => {
  const change = one?.steps.get(id);
  return change && isMarked(change) ? change : null;
};

/** The marked steps, in the order in which one reads. */
export function markedIn(one: Elsewhere | null, script: Script): string[] {
  const ids: string[] = [];
  if (one) for (const part of script.parts) walk(part, (step) => void (markOf(one, step.id) && ids.push(step.id)));
  return ids;
}

const WHO: Record<Who, string> = { agent: "An agent", tab: "Another tab", both: "An agent and another tab" };

/** "An agent changed 2 steps", "Another tab changed 1 step, deleted 3". The footer has room for 48 letters, with the time. */
export function outsideWords({ who, steps }: Elsewhere): string {
  const count = (...what: Change["what"][]) => [...steps.values()].filter((one) => what.includes(one.what)).length;
  const done = ([["changed", count("changed", "moved")], ["added", count("new")], ["deleted", count("gone")]] as const).filter(([, many]) => many > 0);
  if (done.length === 0) return `${WHO[who]} changed the script`;
  const [first, ...more] = done;
  // All three do not fit with "steps" between them.
  const what = more.length > 1 ? "" : first[1] === 1 ? " step" : " steps";
  return [`${WHO[who]} ${first[0]} ${first[1]}${what}`, ...more.map(([word, many]) => `${word} ${many}`)].join(", ");
}
