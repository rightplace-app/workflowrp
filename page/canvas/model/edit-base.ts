/**
 * What every edit goes through.
 *
 * An edit is a list of replacements. `finish` carries them out, reads the new script and compares it
 * with the old one, step by step. Only what the edit says it changes may be different. If anything
 * else is, or if the script could not be read any more, nothing is written and the person reads why.
 *
 * "Read" means two things here. The reader of the canvas has to find every step again, and the program
 * that runs the workflow must not stop at a line that it could read before (`runner.ts`).
 */
import { entryOf, makeCatalog } from "./catalog.ts";
import type { Catalog } from "./catalog.ts";
import { applySplices, carrier, inTextOrder, joinSplices } from "./edit-splices.ts";
import { follow, movedIn, thingsOf, withIds, wordsOf } from "./identity.ts";
import type { Thing } from "./identity.ts";
import { isAsks, readScript } from "./read.ts";
import { stopsOf } from "./runner.ts";
import type { Stop } from "./runner.ts";
import { tokensOf } from "./tokens.ts";
import type { Edit, Script, Span, Splice, Step } from "./types.ts";
import { STEP_WORDS } from "./words.ts";

export type Done = Extract<Edit, { ok: true }>;
export type Turn = (now: Script) => Edit;

export const refuse = (why: string): Edit => ({ ok: false, why });

export const NO_STEP = "This step is not in the script any more. Nothing was changed.";
export const NO_PLACE = "This step could not be placed. Nothing was changed.";
export const OTHERS = "This would also change other steps. Nothing was changed.";

/** The edit that leaves everything as it is. */
export const unchanged = (script: Script, label: string): Done => ({ ok: true, text: script.text, splices: [], label, moved: [], made: [] });

/* ------------------------------------------------------------------- words */

let core: Catalog | null = null;

/** What a step is called in "Value of Log changed". */
export function called(step: Step): string {
  core ??= makeCatalog({});
  return entryOf(core, step)?.verb || STEP_WORDS[step.name]?.name || (step.kind === "code" ? "Step" : step.name || "Value");
}

/* ------------------------------------------------------------------- lines */

/** Where the line of this letter begins. */
export const lineStart = (text: string, at: number): number => (at <= 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1);

/** Behind the line break of this letter's line. */
export function lineEnd(text: string, at: number): number {
  const line = text.indexOf("\n", at);
  return line < 0 ? text.length : line + 1;
}

/** The white space the line of this letter begins with. */
export function indentAt(text: string, at: number): string {
  const from = lineStart(text, at);
  let to = from;
  while (text[to] === " " || text[to] === "\t") to++;
  return text.slice(from, to);
}

const isBlank = (text: string): boolean => /^[ \t\r\n]*$/.test(text);

/** The start of the empty lines directly above; `from` itself when there are none. */
export function blanksAbove(text: string, from: number, limit: number): number {
  while (from > limit) {
    const start = lineStart(text, from - 1);
    if (start < limit || !isBlank(text.slice(start, from))) break;
    from = start;
  }
  return from;
}

/** The end of the empty lines directly below. */
export function blanksBelow(text: string, to: number, limit: number): number {
  while (to < limit) {
    const end = Math.min(lineEnd(text, to), limit);
    if (!isBlank(text.slice(to, end))) break;
    to = end;
  }
  return to;
}

/** Some editors put a mark in front of a file. Nothing may be written before it. */
export const behindMark = (text: string, at: number): number => (at === 0 && text.charCodeAt(0) === 0xfeff ? 1 : at);

/** The starts of the lines whose white space is only the indentation. What a text, a `---` block or `think` holds is not. */
export function freeLines(text: string): number[] {
  const held = tokensOf(text).filter((token) => token.kind === "text" || token.kind === "fence" || token.kind === "lines");
  const starts: number[] = [];
  let next = 0;
  for (let at = 0; at < text.length; at = lineEnd(text, at)) {
    while (next < held.length && held[next].to <= at) next++;
    const around = held[next];
    const inside = around !== undefined && (around.kind === "lines" ? around.from <= at : around.from < at);
    if (!inside && !isBlank(text.slice(at, lineEnd(text, at)))) starts.push(behindMark(text, at));
  }
  return starts;
}

/**
 * Whole lines from one indentation to another. `offset` is where `text` begins in the script. A line
 * that stands further out than `from` stays as far out, seen from the others.
 */
export function shifts(text: string, offset: number, from: string, to: string): Splice[] {
  if (from === to) return [];
  const splices: Splice[] = [];
  for (const start of freeLines(text)) {
    let own = 0;
    while (own < from.length && text[start + own] === from[own]) own++;
    const wanted = to.slice(0, Math.max(to.length - (from.length - own), 0));
    let same = 0;
    while (same < own && same < wanted.length && from[same] === wanted[same]) same++;
    if (same === own && same === wanted.length) continue;
    splices.push({ span: { from: offset + start + same, to: offset + start + own }, text: wanted.slice(same) });
  }
  return splices;
}

export const shifted = (text: string, from: string, to: string): string => applySplices(text, shifts(text, 0, from, to));

/* ------------------------------------------------------------------ finish */

export interface Plan {
  label: string;
  splices: Splice[];
  /** Steps, headings and parts that may have other words afterwards. */
  changed?: readonly string[];
  /** Steps and headings that may be gone afterwards. */
  gone?: readonly string[];
  /** Steps and headings that may stand in another block, or in another way of it. */
  loose?: readonly string[];
  /** Kept text that may be read as something new, such as a note that stays as a heading. */
  other?: readonly Span[];
  moved?: readonly { from: number; to: number }[];
  /** Whether the new script says what was asked for. */
  proof?: (after: Script) => boolean;
  /** Whole steps as somebody wrote them, maybe with places that are still empty. The runner may stop at them until they are filled. */
  written?: boolean;
}

/** The last text that was read. An edit made of several turns asks for each of them twice. */
let lastRead: Script | null = null;
export const read = (text: string): Script => (lastRead?.text === text ? lastRead : (lastRead = readScript(text)));

export function finish(script: Script, plan: Plan): Edit {
  const locked = script.problems.find((problem) => problem.locks);
  if (locked) return refuse(`This has to be repaired in the code first: ${locked.text}`);
  const splices = inTextOrder(plan.splices);
  if (splices.some(({ span }, index) => index > 0 && splices[index - 1].span.to > span.from)) return refuse(OTHERS);
  const text = applySplices(script.text, splices);
  if (text === script.text) return unchanged(script, plan.label);
  const edit: Done = { ok: true, text, splices, label: plan.label, moved: [...(plan.moved ?? [])], made: [] };
  const after = follow(script, read(text), edit);
  const why = faultOf(script, after, plan, splices) ?? (plan.written ? null : halted(newStop(script.text, text, splices)));
  return why === null ? { ...edit, made: madeIn(script, after) } : refuse(why);
}

/** What a person reads when the runner would stop at the new script; `null` when it would not. */
export const halted = (stop: Stop | null): string | null => stop && `${stop.why} The script would not start any more. Nothing was changed.`;

/** The stops of the last two texts: every edit asks for the one it began with and the one it made. */
let lastStops: { text: string; stops: Stop[] }[] = [];
function stopsIn(text: string): Stop[] {
  const known = lastStops.find((one) => one.text === text);
  if (known) return known.stops;
  const stops = stopsOf(text);
  lastStops = [{ text, stops }, ...lastStops.slice(0, 1)];
  return stops;
}

/** The first statement that stops the runner now and did not before. One that was wrong already may be changed and moved like the others. */
export function newStop(before: string, after: string, splices: readonly Splice[]): Stop | null {
  const now = stopsIn(after);
  if (now.length === 0) return null;
  const carry = carrier(splices);
  const old = stopsIn(before);
  const places = new Set(old.map(({ from }) => carry(from)?.at));
  const texts = new Set(old.map((stop) => lineOf(before, stop)));
  return now.find((stop) => !places.has(stop.from) && !texts.has(lineOf(after, stop))) ?? null;
}

const lineOf = (text: string, { from }: Stop): string => text.slice(from, lineEnd(text, from)).replace(/\s+/g, " ").trim();

/** What went wrong, or `null`. */
function faultOf(before: Script, after: Script, plan: Plan, splices: readonly Splice[]): string | null {
  const lock = after.problems.find((problem) => problem.locks);
  if (lock) return `The script could not be read any more after this. ${lock.text} Nothing was changed.`;
  const [changed, gone, loose] = [new Set(plan.changed), new Set(plan.gone), new Set(plan.loose)];
  const now = new Map(thingsOf(after).map((thing) => [thing.id, thing]));
  const known = new Set<string>();
  for (const old of thingsOf(before)) {
    known.add(old.id);
    if (gone.has(old.id)) continue;
    const next = now.get(old.id);
    // Two cards of what the workflow asks for that come to stand together are one, with the lines of both.
    if (isAskCard(old) && isStillAsked(before, old, after)) continue;
    if (!next) return OTHERS;
    if (!changed.has(old.id)) {
      if (wordsOf(before, old.node) !== wordsOf(after, next.node)) return OTHERS;
    } else if (kindOf(next) === "code" && kindOf(old) !== "code") return "This could not be read as a step. Nothing was changed.";
    if (loose.has(old.id)) continue;
    if (old.up?.id !== next.up?.id || (old.way !== next.way && !(old.up && changed.has(old.up.id)))) return OTHERS;
  }
  // Text that was there before may not turn into a step or a heading.
  const carry = carrier(splices);
  const fresh: Span[] = (plan.other ?? []).map(({ from, to }) => ({ from: carry(from)?.at ?? 0, to: carry(to)?.at ?? 0 }));
  let grown = 0;
  for (const { span, text } of splices) {
    fresh.push({ from: span.from + grown, to: span.from + grown + text.length });
    grown += text.length - (span.to - span.from);
  }
  for (const [id, thing] of now) if (!known.has(id) && !fresh.some(({ from, to }) => from <= thing.at && thing.at < to)) return OTHERS;
  return plan.proof && !plan.proof(after) ? "This can not be written here. Nothing was changed." : null;
}

const isAskCard = ({ node }: Thing): boolean => "ways" in node && isAsks(node as Step);
const askLines = (script: Script, { from, to }: Span): string[] => script.text.slice(from, to).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
function isStillAsked(before: Script, card: Thing, after: Script): boolean {
  const all = thingsOf(after).filter(isAskCard).flatMap(({ node }) => askLines(after, (node as Step).text));
  return askLines(before, (card.node as Step).text).every((line) => all.includes(line));
}

const kindOf = (thing: Thing): string => ("kind" in thing.node ? thing.node.kind : "section");

/** Where the new steps and parts begin, without those that stand in a new one. */
function madeIn(before: Script, after: Script): number[] {
  const known = new Set(thingsOf(before).map((thing) => thing.id));
  return thingsOf(after).filter((thing) => thing.type !== "section" && !known.has(thing.id) && !(thing.up && !known.has(thing.up.id))).map((thing) => thing.lines.from);
}

/**
 * Several edits as one, each made on what the one before it left. A step keeps its id through all of
 * them, so the turns may speak of it by its id. `same` says which new things are really old ones that
 * were put back: from the id they have in the last script to the id they had; `null` stops everything.
 */
export function inTurn(script: Script, label: string, turns: readonly Turn[], same?: (now: Script) => Map<string, string> | null): Edit {
  let now = script;
  let splices: Splice[] = [];
  for (const turn of turns) {
    const edit = turn(now);
    if (!edit.ok) return edit;
    if (edit.text === now.text) continue;
    splices = joinSplices(script.text.length, splices, edit.splices);
    now = follow(now, read(edit.text), edit);
  }
  if (same) {
    const ids = same(now);
    if (!ids) return refuse(OTHERS);
    now = withIds(now, ids);
  }
  if (now.text === script.text) return unchanged(script, label);
  return { ok: true, text: now.text, splices, label, moved: movedIn(script, now, splices), made: madeIn(script, now) };
}

/* ------------------------------------------------------------------- trial */

export interface Trial {
  step: Step;
  /** The text of a place in it. */
  say: (span: Span) => string;
  /** Whether the runner can read it, together with what stands around it on its lines. */
  runs: () => boolean;
}

/** A statement as it would be after these replacements, read on its own; `null` when it would not be one step any more. */
export function trial(script: Script, step: Step, splices: readonly Splice[]): Trial | null {
  const { from, to } = step.text;
  const lead = script.text.slice(lineStart(script.text, from), from);
  const indent = isBlank(lead) ? lead : "";
  const own = inTextOrder(splices).map(({ span, text }) => ({ span: { from: span.from - from, to: span.to - from }, text }));
  const text = indent + applySplices(script.text.slice(from, to), own);
  const alone = readScript(text);
  const [first, more] = alone.parts[0].list.items;
  if (first?.type !== "step" || more || first.note || first.text.to < text.trimEnd().length || alone.problems.some((problem) => problem.locks)) return null;
  // Behind a value may come `then`, `else` or a comment. An empty place gets a 0, or it would hide what
  // is wrong with the place that was filled. What was wrong before in the steps inside does not count.
  const runs = (): boolean => {
    const [start, end] = [lineStart(script.text, from), lineEnd(script.text, to)];
    const whole = (statement: string) => script.text.slice(start, from) + statement + script.text.slice(to, end);
    const [before, after] = [whole(script.text.slice(from, to)), whole(filled(text, first))];
    const known = new Set(stopsOf(before).map((stop) => lineOf(before, stop)));
    return stopsOf(after).every((stop) => known.has(lineOf(after, stop)));
  };
  return { step: first, say: (span) => text.slice(span.from, span.to), runs };
}

/** The statement with a 0 in each of its empty places. */
function filled(text: string, step: Step): string {
  const gaps = [...step.slots, ...step.ways.flatMap((way) => way.cond ?? [])].filter(({ key, span }) => key !== "text" && span.from === span.to).map(({ span }) => ({ span, text: " 0 " }));
  return applySplices(text, inTextOrder(gaps)).slice(step.text.from);
}
