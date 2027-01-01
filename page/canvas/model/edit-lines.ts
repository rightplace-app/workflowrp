/**
 * Whole steps: put in, taken out, moved, copied.
 *
 * "The lines of a step" are its note, its `@` lines and its statement to the last line. They always go
 * together. Around them only empty lines are touched: one is added where a comment would otherwise
 * become the note of the next step, and one is taken away where two would be left.
 */
import { blanksAbove, blanksBelow, behindMark, called, finish, indentAt, inTurn, lineEnd, lineStart, NO_PLACE, NO_STEP, read, refuse, shifted, shifts, unchanged } from "./edit-base.ts";
import type { Turn } from "./edit-base.ts";
import { insideOf, isBare, openings, ownLine } from "./edit-open.ts";
import { applySplices } from "./edit-splices.ts";
import { thingsOf, wordsOf } from "./identity.ts";
import type { Thing } from "./identity.ts";
import { doneTo } from "./names.ts";
import { findStep, isAsks, listsOf, placeOfStep, stepsOf, textOf } from "./read.ts";
import type { Edit, Item, List, Place, Script, Span, Splice, Step } from "./types.ts";

const LOOSE_MARKS = 'The lines with "@" there belong to no step yet and would go to the next one. Nothing was changed.';

/* ------------------------------------------------------------------- which */

/** The chosen steps in the order of the text. A block covers what is in it, so nothing is there twice. */
export function rootsOf(script: Script, stepIds: readonly string[]): Step[] {
  const wanted = new Set(stepIds);
  const covered = new Set<Thing>();
  const roots: Step[] = [];
  for (const thing of thingsOf(script)) {
    if (thing.up && covered.has(thing.up)) covered.add(thing);
    else if (thing.type === "step" && wanted.has(thing.id)) {
      covered.add(thing);
      roots.push(thing.node as Step);
    }
  }
  return roots;
}

/** These steps or parts and everything in them. */
export function withInside(script: Script, roots: readonly { id: string }[]): string[] {
  const ids = new Set(roots.map((root) => root.id));
  for (const thing of thingsOf(script)) if (thing.up && ids.has(thing.up.id)) ids.add(thing.id);
  return [...ids];
}

/** `@` lines at the end of a list with no step below them. They would go to whatever is put there. Those that say what the workflow asks for stay what they are. */
export const isLoose = (script: Script, item: Item): boolean => item.type === "step" && item.kind === "code" && !isAsks(item) && /^@(?!\w+\/)/.test(textOf(script, item.text));

/** What has to happen before each of these steps has lines of its own. */
const freeing = (script: Script, roots: readonly Step[]): Turn[] => roots.flatMap((root) => ownLine(script, root.id));

/* -------------------------------------------------------------------- copy */

/** The lines of the steps, each with the indentation of its first line taken away. */
function linesOf(script: Script, roots: readonly Step[]): string {
  const { text, eol } = script;
  let out = "";
  let last: { list: List; index: number; to: number } | null = null;
  for (const root of roots) {
    const { list, index } = placeOfStep(script, root.id)!;
    const { from, to } = root.lines;
    // Empty lines between two steps that follow each other are a part of what was chosen.
    if (last && last.list === list && last.index + 1 === index) out += text.slice(last.to, from);
    const inline = listsOf(script).get(list.id)?.way?.inline === true;
    out += shifted(text.slice(behindMark(text, from), to), inline ? "" : indentAt(text, root.text.from), "");
    if (!out.endsWith("\n")) out += eol;
    last = { list, index, to };
  }
  return out;
}

/** The steps as text for the clipboard. `insert` takes it back. */
export const copyText = (script: Script, stepIds: readonly string[]): string => linesOf(script, rootsOf(script, stepIds));

/* --------------------------------------------------------------------- put */

/**
 * Puts whole lines into a list that has room for them. `lines` ends with a line break and has any
 * indentation of its own.
 */
export function putIn(script: Script, place: Place, lines: string, label: string): Edit {
  const target = listsOf(script).get(place.list);
  if (!target || place.at < 0 || place.at > target.list.items.length) return refuse(NO_PLACE);
  const { list } = target;
  const main = list.id === "main";
  const added = read(lines);
  const lock = added.problems.find((problem) => problem.locks);
  if (lock) return refuse(`This text can not be read. ${lock.text}`);
  const { items, indent } = added.parts[0].list;
  if (items.length === 0) return refuse("There is nothing to put in.");
  const [first, last] = [items[0], items[items.length - 1]];
  if (isLoose(added, last)) return refuse(LOOSE_MARKS);
  if (!main && added.parts.length > 1) return refuse("A function or an event can only stand in the main list, not inside a block or another function.");
  const twice = added.parts.find((part) => part.kind === "def" && script.parts.some((other) => other.kind === "def" && other.name === part.name));
  if (twice) return refuse(`There is a function "${twice.name}" already.`);

  const { text, eol } = script;
  let body = applySplices(lines, shifts(lines, 0, indent, list.indent));
  // An empty block holds an empty line at most. It makes room.
  if (list.items.length === 0) return finish(script, { label, written: true, splices: [{ span: { from: behindMark(text, list.inside.from), to: list.inside.to }, text: body }] });

  const above = list.items[place.at - 1] as Item | undefined;
  const below = list.items[place.at] as Item | undefined;
  // Directly behind the step above, so that it stays in its group. A heading keeps its empty line.
  const behind = above !== undefined && (above.type === "step" || below === undefined);
  if (behind && isLoose(script, above)) return refuse(LOOSE_MARKS);
  const at = behind ? above.lines.to : behindMark(text, below!.lines.from);
  const open = behind && text[at - 1] !== "\n"; // the last line of the script has no line break
  let lead = open ? eol : "";
  if (behind ? above.type !== "step" || first.type !== "step" : above && first.type !== "step" && text.slice(lineStart(text, at - 1), at).trim() !== "") lead += eol;
  const next = text.slice(at, lineEnd(text, at));
  const touches = last.type !== "step" && next.trim() !== "" && (below !== undefined || next.trimStart().startsWith("#"));
  if (touches) body += eol;
  else if (open) body = body.slice(0, body.length - eol.length);
  return finish(script, { label, written: true, splices: [{ span: { from: at, to: at }, text: lead + body }] });
}

/** The text as whole lines, without empty ones around it. */
function tidy(text: string, eol: string): string {
  const kept = text.replace(/^\uFEFF/, "").replace(/\r?\n/g, eol).replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
  if (kept.trim() === "") return "";
  // Marked from the middle of a line on: only the first line has lost its indentation.
  const lines = kept + eol;
  const [first, second] = read(lines).parts[0].list.items;
  const next = first?.type === "step" && first.end && first.end.from > first.head.to ? first.end.from : second?.lines.from;
  const indent = first && next !== undefined && indentAt(lines, first.lines.from) === "" ? indentAt(lines, next) : "";
  return shifted(lines, indent, "");
}

function addedLabel(lines: string): string {
  const { list } = read(lines).parts[0];
  const steps = stepsOf(list);
  if (steps.length > 0) return `Added ${steps.length === 1 ? `“${called(steps[0])}”` : `${steps.length} steps`}`;
  return list.items[0]?.type === "definition" ? "Function added" : "Heading added";
}

/** One or several statements at a place, also what `copyText` gave: paste. */
export function insert(script: Script, place: Place, text: string): Edit {
  const lines = tidy(text, script.eol);
  if (lines === "") return refuse("There is nothing to put in.");
  const label = addedLabel(lines);
  const put = (now: Script) => putIn(now, place, lines, label);
  const turns = openings(script, place.list);
  return turns.length > 0 ? inTurn(script, label, [...turns, put]) : put(script);
}

/* -------------------------------------------------------------------- take */

/**
 * The replacements that take these lines out of what stands between the first and the last line of a
 * block. An empty block keeps one empty line: a "for" with nothing in it cannot be read at all.
 */
export function without(text: string, inside: Span, runs: readonly Span[], eol: string | null): Splice[] {
  return runs.map((run) => {
    let { from, to } = run;
    const above = blanksAbove(text, from, inside.from);
    const below = blanksBelow(text, to, inside.to);
    const [first, last] = [above === inside.from, below === inside.to];
    if (first && last) return { span: { from: behindMark(text, above), to: below }, text: eol ?? "" };
    if (below > to && (above < from || first)) to = below;
    else if (last && !text.slice(inside.to, lineEnd(text, inside.to)).trimStart().startsWith("#")) from = above;
    // A script whose last line has no line break still has none afterwards.
    if (to === text.length && !text.endsWith("\n") && text[from - 1] === "\n") from -= text[from - 2] === "\r" ? 2 : 1;
    return { span: { from: behindMark(text, from), to }, text: "" };
  });
}

/** Takes out steps that have lines of their own. */
export function cutOut(script: Script, roots: readonly Step[], label: string): Edit {
  const { text, eol } = script;
  const groups = new Map<number, { inside: Span; main: boolean; runs: Span[] }>();
  const changed: string[] = [];
  for (const root of roots) {
    const { list } = placeOfStep(script, root.id)!;
    const { way, up } = listsOf(script).get(list.id)!;
    let { inside } = list;
    if (way && up && isBare(way)) {
      inside = insideOf(text, up);
      changed.push(up.id);
    }
    const group = groups.get(inside.from) ?? { inside, main: list.id === "main", runs: [] };
    groups.set(inside.from, group);
    const before = group.runs[group.runs.length - 1];
    if (before && text.slice(before.to, root.lines.from).trim() === "") before.to = root.lines.to;
    else group.runs.push({ ...root.lines });
  }
  const splices = [...groups.values()].flatMap(({ inside, main, runs }) => without(text, inside, runs, main ? null : eol));
  return finish(script, { label, splices, changed, gone: withInside(script, roots) });
}

/** Takes the steps out, each with its note and its `@` lines. */
export function remove(script: Script, stepIds: readonly string[]): Edit {
  const roots = rootsOf(script, stepIds);
  if (roots.length === 0) return refuse(NO_STEP);
  const label = doneTo(script, roots, "Deleted");
  const turns = freeing(script, roots);
  return turns.length > 0 ? inTurn(script, label, [...turns, (now) => cutOut(now, rootsOf(now, stepIds), label)]) : cutOut(script, roots, label);
}

/* -------------------------------------------------------------------- move */

/** Notes for each id in `now` which old step it is. False when the two are not the same after all. */
function pairUp(before: Script, old: Item, now: Script, next: Item, ids: Map<string, string>): boolean {
  if (old.type !== next.type) return false;
  ids.set(next.id, old.id);
  if (old.type === "section" && next.type === "section") return old.text === next.text;
  if (old.type === "definition" && next.type === "definition") {
    const [a, b] = [before.parts.find((part) => part.id === old.part)!, now.parts.find((part) => part.id === next.part)!];
    ids.set(b.id, a.id);
    return wordsOf(before, a) === wordsOf(now, b) && pairLists(before, a.list, now, b.list, ids);
  }
  if (old.type !== "step" || next.type !== "step") return false;
  if (wordsOf(before, old) !== wordsOf(now, next) || old.ways.length !== next.ways.length) return false;
  return old.ways.every((way, index) => {
    ids.set(next.ways[index].id, way.id);
    return pairLists(before, way.list, now, next.ways[index].list, ids);
  });
}

const pairLists = (before: Script, old: List, now: Script, next: List, ids: Map<string, string>): boolean =>
  old.items.length === next.items.length && old.items.every((item, index) => pairUp(before, item, now, next.items[index], ids));

/** Moves the steps to a place, in their order. The place is told in the script as it is now. */
export function move(script: Script, stepIds: readonly string[], place: Place): Edit {
  const roots = rootsOf(script, stepIds);
  if (roots.length === 0) return refuse(NO_STEP);
  const target = listsOf(script).get(place.list);
  if (!target || place.at < 0 || place.at > target.list.items.length) return refuse(NO_PLACE);
  for (let up = target.up; up; up = placeOfStep(script, up.id)!.up) if (roots.includes(up)) return refuse("A block can not be moved into itself.");
  if (roots.some((root) => isLoose(script, root))) return refuse(LOOSE_MARKS);
  const label = doneTo(script, roots, "Moved");
  const places = roots.map((root) => placeOfStep(script, root.id)!);
  const first = places[0].index;
  if (places.every(({ list }, index) => list === target.list && places[index].index === first + index) && place.at >= first && place.at <= first + roots.length) return unchanged(script, label);

  let old: Script = script;
  let moved: Step[] = [];
  let lines = "";
  let at = place.at;
  const cut = (now: Script): Edit => {
    old = now;
    moved = rootsOf(now, stepIds);
    lines = linesOf(now, moved);
    const items = listsOf(now).get(place.list)?.list.items ?? [];
    at = place.at - moved.filter((step) => items.indexOf(step) >= 0 && items.indexOf(step) < place.at).length;
    return cutOut(now, moved, label);
  };
  const put = (now: Script): Edit => {
    // Where the steps between them went away, two cards of what the workflow asks for are one, and all below stands one higher.
    const [before, after] = [listsOf(old).get(place.list)?.list.items ?? [], listsOf(now).get(place.list)?.list.items ?? []];
    const gone = before.filter((item) => moved.includes(item as Step)).length;
    const from = before.findIndex((item) => moved.includes(item as Step));
    if (from >= 0 && from < place.at) at -= Math.max(0, before.length - gone - after.length);
    return putIn(now, { list: place.list, at }, lines, label);
  };
  const same = (now: Script): Map<string, string> | null => {
    const items = listsOf(now).get(place.list)?.list.items ?? [];
    const ids = new Map<string, string>();
    let next = at;
    return moved.every((step) => {
      const above = items[next - 1];
      // It stands with the card above it now, and is a part of that.
      if (isAsks(step) && above?.type === "step" && isAsks(above) && textOf(now, above.text).includes(textOf(old, step.text))) return true;
      const item = items[next++];
      return item !== undefined && (pairUp(old, step, now, item, ids) || (isAsks(step) && item.type === "step" && isAsks(item) && textOf(now, item.text).startsWith(textOf(old, step.text))));
    }) ? ids : null;
  };
  return inTurn(script, label, [...openings(script, place.list), ...freeing(script, roots), cut, put], same);
}

/* --------------------------------------------------------------- duplicate */

/** Puts a copy behind the steps; of steps in several lists, one behind those of each list. */
export function duplicate(script: Script, stepIds: readonly string[]): Edit {
  const roots = rootsOf(script, stepIds);
  if (roots.length === 0) return refuse(NO_STEP);
  if (roots.some((root) => isLoose(script, root))) return refuse(LOOSE_MARKS);
  if (roots.some(isAsks)) return refuse("What the workflow asks for is there once. Nothing was changed.");
  const label = doneTo(script, roots, "Duplicated");
  const groups = new Map<string, string[]>();
  for (const root of roots) {
    const { id } = placeOfStep(script, root.id)!.list;
    groups.set(id, [...(groups.get(id) ?? []), root.id]);
  }
  const turns = [...groups].flatMap(([list, ids]): Turn[] => [
    ...openings(script, list),
    (now) => {
      const steps = ids.map((id) => findStep(now, id)!);
      const last = placeOfStep(now, ids[ids.length - 1])!;
      return putIn(now, { list: last.list.id, at: last.index + 1 }, linesOf(now, steps), label);
    },
  ]);
  return inTurn(script, label, turns);
}

