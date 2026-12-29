/**
 * The rows of the step list: the part that is shown, one line for each step, a block before the steps in
 * it. The list says the same sentences as the canvas and folds the same blocks, because it asks the same
 * functions. Here is also what the search field finds. Nothing in this file knows the page.
 *
 * A row only says which step it is. Its words are worked out by `wordsOf` when the row is drawn: of 2,000
 * steps no more than 40 are in sight.
 */
import { entryOf } from "../model/catalog.ts";
import { makesOf, numbersOf, readsOf } from "../model/names.ts";
import { countSteps, listsOf, textOf } from "../model/read.ts";
import { draftSentence, foldedSentence, say, sentence, tell, waySentence } from "../model/sentence.ts";
import type { Atom, Ctx } from "../model/sentence.ts";
import type { Part, Script, Step, Way } from "../model/types.ts";
import { hiddenIn, runOf } from "../layout/order.ts";
import { isOff } from "../model/off.ts";
import type { Run } from "../layout/order.ts";
import type { Unfinished } from "../state/types.ts";

/** What a step does with the name that is looked for. */
export type Use = "made" | "read" | "both";

export type ListRow = { key: string } & (
  /** `fold`: null for a step that is no block. */
  | { kind: "step"; id: string; step: Step; number: number; depth: number; fold: "open" | "folded" | null; use: Use | null }
  | { kind: "draft"; id: string; draft: Unfinished; depth: number }
  | { kind: "section"; id: string; text: string }
  /** A way of a block. The steps below it are only there when it is not folded. */
  | { kind: "way"; id: string; block: string; text: string; depth: number; folded: boolean }
  | { kind: "words"; text: string; depth: number }
);

/** The heights of the mockup. The list has to know them: it draws only the rows in sight. */
export const ROW = 27;
export const ROW_SECTION = 32;
export const heightOf = (row: ListRow): number => (row.kind === "section" ? ROW_SECTION : ROW);

const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);

/** "Then" and "Try" say nothing the line above did not say. */
function wayText(step: Step, way: Way, ctx: Ctx): string {
  const text = say(waySentence(step, way, ctx));
  return way === step.ways[0] && (text === "Then" || text === "Try") ? "" : text;
}

export function listRows(ctx: Ctx, part: Part, folds: ReadonlySet<string>, unfinished: readonly Unfinished[]): ListRow[] {
  const rows: ListRow[] = [];
  const numbers = numbersOf(ctx.script);
  const look = { hidden: hiddenIn(part), unfinished, adding: null, joins: () => false };
  const go = (run: Run, depth: number): void => {
    for (const piece of run.pieces) {
      if (piece.kind === "section") rows.push({ key: piece.section.id, kind: "section", id: piece.section.id, text: piece.section.text });
      if (piece.kind === "stop") rows.push({ key: `stop ${piece.after}`, kind: "words", text: "Never reached", depth });
      if (piece.kind === "draft") {
        rows.push({ key: piece.draft.id, kind: "draft", id: piece.draft.id, draft: piece.draft, depth });
        go(piece.inside ?? runOf({ id: piece.draft.id, items: [] }, look), depth + 1);
      }
      if (piece.kind !== "step") continue;
      const { step } = piece;
      const isFolded = folds.has(step.id);
      rows.push({ key: step.id, kind: "step", id: step.id, step, number: numbers.get(step.id) ?? 0, depth, fold: step.ways.length === 0 ? null : isFolded ? "folded" : "open", use: null });
      if (isFolded) continue;
      for (const way of step.ways) {
        const text = wayText(step, way, ctx);
        const isWayFolded = step.ways.length > 1 && folds.has(way.id);
        if (isWayFolded) rows.push({ key: way.id, kind: "way", id: way.id, block: step.id, depth: depth + 1, folded: true, text: `${text || "Then"}: ${nSteps(countSteps(way.list))}` });
        else {
          if (text) rows.push({ key: way.id, kind: "way", id: way.id, block: step.id, depth: depth + 1, folded: false, text });
          go(runOf(way.list, look), depth + 1);
        }
      }
    }
  };
  go(runOf(part.list, look), 0);
  return rows;
}

/* ------------------------------------------------------------- the words */

export interface RowWords {
  atoms: Atom[];
  /** What stands below the sentence on the card, behind it here: a long text, or the first values. */
  more: string;
  /** All of it, for the tooltip and for screen readers. */
  all: string;
  icon: string;
  result: string | null;
  isOff: boolean;
}

/** The words of a step do not change as long as the script does not. */
const known = new WeakMap<Script, { catalog: unknown; words: Map<string, RowWords> }>();

export function wordsOf(row: Extract<ListRow, { kind: "step" | "draft" }>, ctx: Ctx): RowWords {
  if (row.kind === "draft") {
    const entry = ctx.catalog.byId.get(row.draft.entry);
    const said = entry ? draftSentence(entry, row.draft.values, row.draft.result) : { atoms: [{ t: "b" as const, s: row.draft.entry }], icon: "Box", result: null };
    return { atoms: said.atoms, more: "", all: `${say(said.atoms)}. Not finished`, icon: said.icon, result: row.draft.result, isOff: false };
  }
  let kept = known.get(ctx.script);
  if (kept?.catalog !== ctx.catalog) known.set(ctx.script, (kept = { catalog: ctx.catalog, words: new Map() }));
  const key = `${row.id} ${row.fold === "folded"}`;
  let words = kept!.words.get(key);
  if (!words) {
    const { step } = row;
    const said = sentence(step, ctx);
    const folded = row.fold === "folded" ? foldedSentence(step, ctx) : null;
    const atoms = folded?.atoms ?? said.atoms;
    const title = step.marks.find((mark) => mark.name === "title")?.text;
    const all = tell(said);
    words = {
      // Its own title leads, as on the card.
      atoms: title ? [{ t: "b", s: title }] : atoms,
      // The entries of an object say nothing without their names, the values of a call do.
      more: folded || title ? "" : step.kind === "set" ? all.slice(say(said.atoms).length).replace(/^: /, " ") : said.body ? ` ${said.body.replace(/\s+/g, " ").trim()}` : (said.rows ?? []).slice(0, 3).map(({ atom }) => ` ${atom.s}`).join(""),
      all: [title, folded ? `${say(folded.atoms)}. ${folded.words}` : all].filter(Boolean).join(": "),
      icon: said.icon, result: said.result?.s ?? null, isOff: isOff(step),
    };
    kept!.words.set(key, words);
  }
  return words;
}

/* ------------------------------------------------------------ the search */

export interface Found {
  rows: ListRow[];
  /** How many steps, headings not counted. */
  count: number;
  /** How many headings have the words themselves. */
  headings: number;
  /** The one name that is looked for, and how many steps do what with it. The three add up to `count`. */
  name: { name: string; made: number; read: number; both: number } | null;
}

const bare = (name: string): string => /^\$\w+/.exec(name)?.[0] ?? name;

/** The names of the part that begin with these letters; only the one itself when it is written out. */
function namesFrom(typed: string, all: Iterable<string>): Set<string> {
  const names = new Set(all);
  if (names.has(typed)) return new Set([typed]);
  const start = typed.toLowerCase();
  return new Set([...names].filter((name) => name.toLowerCase().startsWith(start)));
}

/**
 * The steps that have what was typed, each below its heading, also those in a folded block. Words are
 * looked for in what a step says and in its line of the script, each on its own: "read order" finds
 * `Read the file "orders/today.json"`. With "$" it is a name, and what counts is who makes and reads it.
 */
export function findRows(ctx: Ctx, part: Part, unfinished: readonly Unfinished[], typed: string): Found {
  const query = typed.trim();
  const all = listRows(ctx, part, new Set(), unfinished);
  const steps = all.filter((row) => row.kind === "step");
  const name = /^\$\w*/.test(query) ? bare(query) : null;
  let test: (row: ListRow) => ListRow | null;
  let one: string | null = null;
  if (name !== null) {
    const does = new Map(steps.map((row) => [row.id, { makes: makesOf(row.step).map(bare), reads: readsOf(ctx.script, row.step).map(bare) }]));
    const names = namesFrom(name, [...does.values()].flatMap(({ makes, reads }) => [...makes, ...reads]));
    if (names.size === 1) [one] = names;
    test = (row) => {
      const it = row.kind === "step" ? does.get(row.id) : undefined;
      if (!it || row.kind !== "step") return null;
      const [makes, reads] = [it.makes.some((other) => names.has(other)), it.reads.some((other) => names.has(other))];
      return makes || reads ? { ...row, use: makes && reads ? "both" : makes ? "made" : "read" } : null;
    };
  } else {
    const words = query.toLowerCase().split(/\s+/);
    const has = (text: string): boolean => words.every((word) => text.toLowerCase().includes(word));
    test = (row) => {
      if (row.kind === "draft") return has(wordsOf(row, ctx).all) ? row : null;
      if (row.kind !== "step") return null;
      const { step } = row;
      const own = [wordsOf(row, ctx).all, step.note?.text, step.name, textOf(ctx.script, step.head), ...step.ways.map((way) => say(waySentence(step, way, ctx))), step.result?.name];
      return has(own.filter(Boolean).join("\n")) ? row : null;
    };
    // A heading that has the words is found, too, with nothing below it.
    const plain = test;
    test = (row) => (row.kind === "section" && has(row.text) ? row : plain(row));
  }

  const rows: ListRow[] = [];
  let heading: ListRow | null = null;
  const counts = { made: 0, read: 0, both: 0 };
  let [count, headings] = [0, 0];
  for (const row of all) {
    const hit = test(row);
    if (row.kind === "section") heading = row;
    if (!hit) continue;
    if (heading && rows.findLast((other) => other.kind === "section") !== heading) rows.push(heading);
    if (hit.kind === "section") {
      headings++;
      continue;
    }
    // What is found stands in one line below its heading, however deep it is in the script.
    rows.push({ ...hit, depth: 0, ...(hit.kind === "step" && hit.fold ? { fold: "open" } : {}) } as ListRow);
    count++;
    if (hit.kind === "step" && hit.use) counts[hit.use]++;
  }
  return { rows, count, headings, name: one === null ? null : { name: one, ...counts } };
}

/** Cuts a text at the places that were looked for, to mark them: every second piece is a hit. */
export function cutAt(text: string, looked: string): string[] {
  const query = looked.trim();
  if (query === "") return [text];
  const plain = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const search = query.startsWith("$") ? `${plain(bare(query))}(?!\\w)(?:[.[][\\w.\\][]*\\w\\]?)?` : query.split(/\s+/).map(plain).join("|");
  return text.split(new RegExp(`(${search})`, "i" + "g"));
}

/** The row of a step, or of what hides it: a folded block or way. -1 when it is not in this list. */
export function rowOf(rows: readonly ListRow[], script: Script, id: string): number {
  const lists = listsOf(script);
  const isIt = (wanted: string) => rows.findIndex((row) => row.kind !== "words" && row.id === wanted);
  const at = isIt(id);
  if (at >= 0) return at;
  for (const [, { list, up, way }] of lists) if (up && way && list.items.some((item) => item.id === id)) return Math.max(isIt(way.id), rowOf(rows, script, up.id));
  return -1;
}
