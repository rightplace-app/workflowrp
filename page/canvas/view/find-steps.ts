/**
 * What "Everything by name" finds: the steps of the whole workflow, the steps one can add, and the commands.
 * The best hits stand first: what begins with the words, then a word that begins with them, then what has
 * them somewhere, and last what only has them in its line of the script or its note. Nothing here knows the page.
 *
 * The words of 2,000 steps are worked out once for each script. A letter only goes through them.
 */
import { find } from "../model/catalog.ts";
import type { CatalogStep } from "../model/catalog.ts";
import { numbersOf } from "../model/names.ts";
import { placeOfStep, textOf } from "../model/read.ts";
import { verbOf } from "../model/sentence.ts";
import type { Ctx } from "../model/sentence.ts";
import type { List, Part, Script, Step } from "../model/types.ts";
import { wordsOf } from "./list-rows.ts";

/** How good a hit is. The smaller the better. */
export const WHOLE = 0, WORD = 1, INSIDE = 2, ELSEWHERE = 3;
/** Who types the whole name of a command means the command, also when a step begins with the same word. */
export const NAME = -1;

export interface StepHit {
  id: string;
  /** Its number in its own part, from 1. A heading has none. */
  number: number | null;
  part: Part;
  icon: string;
  /** Its sentence. */
  text: string;
  worth: number;
}

interface Known { hit: Omit<StepHit, "worth">; low: string; more: string }

const known = new WeakMap<Script, { catalog: unknown; steps: Known[] }>();

/** All steps and headings, in the order of the script. */
function allOf(ctx: Ctx): Known[] {
  const { script, catalog } = ctx;
  const before = known.get(script);
  if (before?.catalog === catalog) return before.steps;
  const numbers = numbersOf(script);
  const steps: Known[] = [];
  const add = (hit: Known["hit"], more = "") => void steps.push({ hit, low: hit.text.toLowerCase(), more: more.toLowerCase() });
  const addStep = (part: Part, step: Step): void => {
    const number = numbers.get(step.id) ?? 0;
    const { all, icon } = wordsOf({ key: step.id, kind: "step", id: step.id, step, number, depth: 0, fold: step.ways.length > 0 ? "open" : null, use: null }, ctx);
    add({ id: step.id, number, part, icon, text: all }, [textOf(script, step.head), step.note?.text, step.result?.name].filter(Boolean).join("\n"));
  };
  const addAll = (part: Part, list: List): void => {
    for (const item of list.items) {
      if (item.type === "section") add({ id: item.id, number: null, part, icon: "Heading", text: item.text.replace(/\s+/g, " ") });
      if (item.type !== "step") continue;
      addStep(part, item);
      for (const way of item.ways) addAll(part, way.list);
    }
  };
  for (const part of script.parts) addAll(part, part.list);
  known.set(script, { catalog, steps });
  return steps;
}

const wordsIn = (typed: string): string[] => typed.trim().toLowerCase().split(/\s+/).filter(Boolean);

const isLetter = (letter: string | undefined): boolean => letter !== undefined && /[\p{L}\p{N}]/u.test(letter);

/** Whether a word in this text begins with it. */
function beginsIn(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) if (!isLetter(text[at - 1]) || !isLetter(word[0])) return true;
  return false;
}

/** How well a text fits to what is typed; `null` when it does not. Each word is looked for on its own. `more` is what one does not see. */
export function worthOf(low: string, words: readonly string[], more = ""): number | null {
  if (low.startsWith(words.join(" "))) return WHOLE;
  let worth = WORD;
  for (const word of words) {
    if (!low.includes(word)) {
      if (!more.includes(word)) return null;
      worth = ELSEWHERE;
    } else if (worth === WORD && !beginsIn(low, word)) worth = INSIDE;
  }
  return worth;
}

/** "174", "#174" and "step 174" are the number of a step. */
const numberIn = (typed: string): number | null => {
  const found = /^(?:#|step\s+)?(\d+)$/i.exec(typed.trim());
  return found ? Number(found[1]) : null;
};

/** The steps that fit, the best first; among equals those of the part that is shown, and then as they stand in the script. All of them when nothing is typed. */
export function findSteps(ctx: Ctx, typed: string, shown: string): StepHit[] {
  const words = wordsIn(typed);
  const wanted = numberIn(typed);
  // Its number names a step better than any words do.
  const levels: StepHit[][] = [[], [], [], [], []];
  const others: StepHit[][] = [[], [], [], [], []];
  for (const { hit, low, more } of allOf(ctx)) {
    const isIt = wanted !== null && hit.number === wanted;
    const worth = isIt ? WHOLE : worthOf(low, words, more);
    if (worth === null) continue;
    (hit.part.id === shown ? levels : others)[isIt ? 0 : worth + 1].push({ ...hit, worth });
  }
  return levels.flatMap((level, at) => [...level, ...others[at]]);
}

/** "in For each, If", and for a step elsewhere first where: "makeInvoice, in If". */
export function whereIs(ctx: Ctx, { id, part }: Pick<StepHit, "id" | "part">, shown: string): string {
  const around: string[] = [];
  for (let up = placeOfStep(ctx.script, id)?.up ?? null; up; up = placeOfStep(ctx.script, up.id)?.up ?? null) around.unshift(verbOf(up, ctx) || "a block");
  const inside = around.length > 0 ? `in ${around.join(", ")}` : "";
  const elsewhere = part.id === shown ? "" : part.kind === "on" ? `on ${part.name}` : part.name;
  return [elsewhere, inside].filter(Boolean).join(", ");
}

export interface AddHit { entry: CatalogStep; worth: number }

/** The steps one can add, in the order of the add list. */
export function findNew(ctx: Ctx, typed: string): AddHit[] {
  const words = wordsIn(typed);
  return find(ctx.catalog, typed).map((entry) => ({ entry, worth: Math.min(worthOf(entry.name.toLowerCase(), words) ?? ELSEWHERE, worthOf(entry.verb.toLowerCase(), words) ?? ELSEWHERE) }));
}

/** The commands that fit, the best first, and those that do not in their own order. */
export function sortCommands<Command extends { words: string; more?: string }>(commands: readonly Command[], typed: string): { hits: { command: Command; worth: number }[]; rest: Command[] } {
  const words = wordsIn(typed);
  if (words.length === 0) return { hits: [], rest: [...commands] };
  const found = commands.map((command) => {
    const low = command.words.toLowerCase();
    return { command, worth: low.replace(/ …$/, "") === words.join(" ") ? NAME : worthOf(low, words, command.more?.toLowerCase()) };
  });
  const hits = found.filter((one): one is { command: Command; worth: number } => one.worth !== null).sort((a, b) => a.worth - b.worth);
  return { hits, rest: found.filter((one) => one.worth === null).map((one) => one.command) };
}

/* -------------------------------------------------------------- the rows */

export type FoundRow<Command> = { key: string } & (
  | { kind: "step"; hit: StepHit }
  | { kind: "add"; entry: CatalogStep }
  | { kind: "do"; command: Command }
  /** So many more of this group are there. */
  | { kind: "more"; of: GroupId; count: number }
);
export type GroupId = "steps" | "add" | "do";
export interface FoundGroup<Command> { id: GroupId; rows: FoundRow<Command>[] }

export interface Asked<Command> {
  typed: string;
  /** The part that is shown. */
  shown: string;
  commands: { always: readonly Command[]; chosen: readonly Command[] };
  /** So many rows are shown at most, for each time "more" was pressed. */
  pages: Readonly<Record<GroupId, number>>;
  /** While the script can not be read there is no step to go to, and none can be added. */
  isLocked: boolean;
}

/** Before anything is typed each group only shows what it is about. */
const FIRST = { steps: 5, add: 4 }, MOST = { steps: 8, add: 6, do: 8 }, PAGE = 50;
/** So many commands stay in the list though they do not fit. */
const STAY = 4;

/** `hits`: how many rows fit to what is typed. The group with the best hit stands first; equal ones as steps, new steps, commands. */
export function groupsOf<Command extends { words: string; more?: string; about?: string }>(ctx: Ctx, { typed, shown, commands, pages, isLocked }: Asked<Command>): { groups: FoundGroup<Command>[]; hits: number } {
  const isTyped = typed.trim() !== "";
  const limit = (id: "steps" | "add") => (isTyped ? MOST : FIRST)[id] + pages[id] * PAGE;
  const cut = (id: GroupId, rows: FoundRow<Command>[], most: number): FoundRow<Command>[] =>
    rows.length <= most + 1 ? rows : [...rows.slice(0, most), { key: `more ${id}`, kind: "more", of: id, count: rows.length - most }];
  // A heading is a place one looks for by its words. Unasked it only stands in the way of the steps.
  const steps = isLocked ? [] : findSteps(ctx, typed, shown).filter(({ number }) => isTyped || number !== null);
  const news = isLocked ? [] : findNew(ctx, typed);
  const { hits, rest } = sortCommands([...commands.always, ...(isTyped ? commands.chosen : [])], typed);
  const doRow = (command: Command): FoundRow<Command> => ({ key: `do ${command.words} ${command.about ?? ""}`, kind: "do", command });
  const stay = isTyped ? rest.filter((one) => commands.always.includes(one)).slice(0, STAY) : rest;
  const groups: (FoundGroup<Command> & { worth: number })[] = [
    { id: "steps", worth: steps[0]?.worth ?? Infinity, rows: cut("steps", steps.map((hit) => ({ key: `step ${hit.id}`, kind: "step", hit })), limit("steps")) },
    { id: "add", worth: Math.min(Infinity, ...news.slice(0, MOST.add).map((one) => one.worth)), rows: cut("add", news.map(({ entry }) => ({ key: `add ${entry.id}`, kind: "add", entry })), limit("add")) },
    { id: "do", worth: hits[0]?.worth ?? Infinity, rows: [...cut("do", hits.map(({ command }) => doRow(command)), MOST.do + pages.do * PAGE), ...stay.map(doRow)] },
  ];
  return { groups: groups.filter(({ rows }) => rows.length > 0).sort((a, b) => (a.worth === b.worth ? 0 : a.worth - b.worth)), hits: steps.length + news.length + hits.length };
}
