/**
 * Headings, functions and events: what stands in a list but is no step.
 */
import { behindMark, finish, indentAt, inTurn, NO_PLACE, NO_STEP, read, refuse, shifted, unchanged } from "./edit-base.ts";
import { insert, isLoose, putIn, rootsOf, withInside, without } from "./edit-lines.ts";
import { callsOf, counted, NO_PART, touchedBy } from "./edit-names.ts";
import type { Spot, Use } from "./edit-names.ts";
import { commentLines } from "./edit-notes.ts";
import { isBare, ownLine } from "./edit-open.ts";
import { asName, asText, BAD_NAME, isPlainName, whyNoPlainName } from "./edit-text.ts";
import { follow, itemOf, thingsOf, wordsOf } from "./identity.ts";
import { doneTo, makesOf, missing, readsOf } from "./names.ts";
import { listsOf, placeOfStep, stepsOf, textOf } from "./read.ts";
import { tradeOf } from "./trade.ts";
import type { Trade } from "./trade.ts";
import type { Edit, Item, Part, Place, Script, Section, Span, Step } from "./types.ts";

/* ---------------------------------------------------------------- headings */

const NO_SECTION = "This heading is not in the script any more. Nothing was changed.";
const NO_TEXT = "Write what the heading says first.";

/** What the workflow is for, in the first words of its script; `null` when it begins with something else. No heading can stand there. */
export function purposeOf(script: Script): Section | null {
  const [first] = script.parts[0].list.items;
  return first?.type === "section" ? first : null;
}

/** Takes these first words away. */
export function removePurpose(script: Script): Edit {
  const purpose = purposeOf(script);
  if (!purpose) return refuse(NO_SECTION);
  const edit = removeSection(script, purpose.id);
  if (!edit.ok) return edit;
  const next = purposeOf(read(edit.text));
  return { ...edit, label: "Purpose of the workflow removed", ...(next ? { hint: `The heading “${next.text.split("\n")[0]}” comes first in the script now, so it says what the workflow is for` } : {}) };
}

/** A heading at a place, with the empty line that makes it one. */
export function addSection(script: Script, place: Place, text: string): Edit {
  const lines = commentLines(text);
  if (lines.length === 0) return refuse(NO_TEXT);
  const edit = insert(script, place, lines.join(script.eol));
  if (!edit.ok) return edit;
  const known = new Set(thingsOf(script).map((thing) => thing.id));
  const after = follow(script, read(edit.text), edit);
  const purpose = purposeOf(after);
  const isFirst = purpose !== null && !known.has(purpose.id);
  return { ...edit, made: thingsOf(after).filter((thing) => !known.has(thing.id)).map((thing) => thing.lines.from), ...(isFirst ? { label: "Purpose of the workflow added", hint: "The first words of a script are no heading: they say on the first card what the workflow is for" } : {}) };
}

function sectionOf(script: Script, id: string): Section | null {
  const item = itemOf(script, id)?.item;
  return item?.type === "section" ? item : null;
}

export function setSection(script: Script, id: string, text: string): Edit {
  const section = sectionOf(script, id);
  if (!section) return refuse(NO_SECTION);
  const lines = commentLines(text);
  if (lines.length === 0) return refuse(NO_TEXT);
  const label = "Heading changed";
  const wanted = lines.map((line) => line.slice(2)).join("\n");
  if (wanted === section.text) return unchanged(script, label);
  const { at } = thingsOf(script).find((thing) => thing.id === id)!;
  const span: Span = { from: at, to: section.lines.from + textOf(script, section.lines).trimEnd().length };
  return finish(script, { label, splices: [{ span, text: lines.join(script.eol + indentAt(script.text, at)) }], changed: [id], proof: (after) => sectionOf(after, id)?.text === wanted });
}

/** Takes a heading away. The steps below it stay. */
export function removeSection(script: Script, id: string): Edit {
  const found = itemOf(script, id);
  if (found?.item.type !== "section") return refuse(NO_SECTION);
  const { list, item } = found;
  return finish(script, { label: "Heading deleted", splices: without(script.text, list.inside, [item.lines], list === script.parts[0].list ? null : script.eol), gone: [id] });
}

/* ------------------------------------------------------ functions, events */

/** Steps of the language itself. A function with one of these names would take their place in the whole workflow. */
const TAKEN = new Set(
  ("log say type getType obj print wait add subtract multiply divide clear range array keys values entries merge clone get empty isNull isDefined " +
    "toNumber toString toBoolean repeat has fallback forget").toLowerCase().split(" "),
);
const WORD = { def: "Function", on: "Event" } as const;

const partOf = (script: Script, id: string): (Part & { kind: "def" | "on"; nameSpan: Span }) | null =>
  (script.parts.find((part) => part.id === id && part.kind !== "main") as (Part & { kind: "def" | "on"; nameSpan: Span }) | undefined) ?? null;

/** Why a function or an event can not have this name; `null` when it can. */
function whyNoName(script: Script, kind: "def" | "on", name: string): string | null {
  if (name === "") return "A name is missing here.";
  if (kind === "on") return null;
  if (!isPlainName(name)) return whyNoPlainName(name);
  if (TAKEN.has(name.toLowerCase())) return `"${name}" is a step already.`;
  return script.parts.some((part) => part.kind === "def" && part.name === name) ? `There is a function "${name}" already.` : null;
}

/** The names a function gets, or why they can not be that. */
function inputsOf(typed: readonly string[]): string[] | string {
  const names = typed.map((name) => asName(name));
  if (names.some((name) => name === null)) return BAD_NAME;
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  return twice ? `${twice} is there twice.` : (names as string[]);
}

/** What has to stay at the very top of a script: other files it takes in, and a `---` block. */
const isTop = (script: Script, item: Item): boolean => item.type === "step" && (item.kind === "import" || (item.kind === "code" && script.text.startsWith("---", item.text.from)));

/** Behind that, and behind the heading that says what the script is for. */
function topOf(script: Script, items: readonly Item[]): number {
  let at = items[0]?.type === "section" ? 1 : 0;
  for (let index = 0; index < items.length && (items[index].type === "section" || isTop(script, items[index])); index++) if (items[index].type !== "section") at = index + 1;
  return at;
}

/**
 * Where a new part stands in the main list. The language knows a function and an event from their line
 * on, so it comes behind the last one of its kind, or above all steps; but always above the first step
 * that calls it already.
 */
function placeOfNew(script: Script, kind: "def" | "on", name: string): number {
  const { items } = script.parts[0].list;
  const { calls, events } = callsOf(script);
  const callers = (kind === "def" ? calls : events).filter((spot) => spot.name === name).map((spot) => spot.span.from);
  const first = items.findIndex((item) => item.type === "step" && callers.some((at) => item.lines.from <= at && at < item.lines.to));
  const kindOf = (item: Item) => (item.type === "definition" ? script.parts.find((part) => part.id === item.part)?.kind : null);
  const open = items.slice(0, first < 0 ? items.length : first);
  const own = open.findLastIndex((item) => kindOf(item) === kind);
  const other = kind === "on" && own < 0 ? open.findLastIndex((item) => kindOf(item) === "def") : -1;
  return Math.max(own, other) + 1 || topOf(script, open);
}

/** A new function or event, still empty. */
export function addPart(script: Script, kind: "def" | "on", name: string, params: readonly string[] = []): Edit {
  const wanted = name.trim();
  const why = whyNoName(script, kind, wanted);
  if (why) return refuse(why);
  const inputs = inputsOf(params);
  if (typeof inputs === "string") return refuse(inputs);
  if (kind === "on" && inputs.length > 0) return refuse("An event has no list of what it gets.");
  const place = { list: script.parts[0].list.id, at: placeOfNew(script, kind, wanted) };
  const head = kind === "def" ? ["def", wanted, ...inputs].join(" ") : `on ${asText(wanted)}`;
  return putIn(script, place, [head, "", kind === "def" ? "enddef" : "endon", ""].join(script.eol), `${WORD[kind]} "${wanted}" added`);
}

/**
 * Puts steps that follow each other into a new function, and one step in their place that calls it. A
 * function knows only what it gets: so the names the steps read become what it gets, and the name that is
 * read behind them becomes what it returns. What is written above, beside and between the steps goes along.
 */
export function intoFunction(script: Script, stepIds: readonly string[], name: string): Edit {
  const wanted = name.trim();
  const why = whyNoName(script, "def", wanted);
  if (why) return refuse(why);
  const roots = rootsOf(script, stepIds);
  if (roots.length === 0) return refuse(NO_STEP);
  const label = `${doneTo(script, roots, "Put")} into the function "${wanted}"`;
  const free = ownLine(script, roots[0].id);

  let old = script;
  let items: Item[] = [];
  let traded: Trade = { gets: [], gives: null };
  /** The function, above whatever the steps stand in: there it is known in time, also when they stand in another function. */
  const put = (now: Script): Edit => {
    old = now;
    const steps = rootsOf(now, stepIds);
    const places = steps.map((step) => placeOfStep(now, step.id)!);
    const { list } = places[0];
    items = places.every((place) => place.list === list) ? list.items.slice(places[0].index, places[places.length - 1].index + 1) : [];
    if (items.length === 0 || items.some((item) => item.type === "step" && !steps.includes(item))) return refuse("Only steps that follow each other in one list can go into a function.");
    if (items.some((item) => isLoose(now, item))) return refuse('The lines with "@" there belong to no step. Nothing was changed.');
    const trade = tradeOf(now, items, wanted);
    if ("why" in trade) return refuse(trade.why);
    traded = trade;
    const { text, eol, unit } = now;
    const { from, to } = linesOf(now, items);
    const lines = shifted(text.slice(from, to), indentAt(text, steps[0].text.from), unit);
    const body = lines.endsWith("\n") ? lines : lines + eol;
    const main = now.parts[0].list;
    const top = main.items.findIndex((item) => item.lines.from <= from && from < item.lines.to);
    const open = main.items.slice(0, Math.max(top, 0));
    const at = open.findLastIndex((item) => item.type === "definition" && now.parts.some((part) => part.id === item.part && part.kind === "def")) + 1 || topOf(now, open);
    return putIn(now, { list: main.id, at }, [["def", wanted, ...trade.gets].join(" "), body + (trade.gives ? `${unit}return ${trade.gives}${eol}` : "") + "enddef", ""].join(eol), label);
  };
  /** The step that calls it, where they stood. */
  const call = (now: Script): Edit => {
    const { gets, gives } = traded;
    const here = items.map((item) => itemOf(now, item.id)!.item);
    const { from, to } = linesOf(now, here);
    const [first] = here as Step[];
    const { up, way } = listsOf(now).get(placeOfStep(now, first.id)!.list.id)!;
    const text = indentAt(now.text, first.text.from) + [wanted, ...gets].join(" ") + (gives ? ` into ${gives}` : "") + (now.text[to - 1] === "\n" ? now.eol : "");
    const gone = withInside(now, here);
    const lacks = (one: Script, ids: readonly string[]) => new Set(ids.flatMap((id) => missing(one).get(id) ?? []));
    // It is read once more: the step says what was worked out, and no name is missing in the function that was there before.
    const proof = (after: Script): boolean => {
      const made = after.parts.find((part) => part.kind === "def" && part.name === wanted);
      const caller = stepsOf(listsOf(after).get(placeOfStep(now, first.id)!.list.id)!.list).find((step) => step.kind === "call" && step.name === wanted);
      if (!made || !caller || readsOf(after, caller).join() !== gets.join() || makesOf(caller).join() !== (gives ?? "")) return false;
      const before = lacks(old, gone);
      return [...lacks(after, withInside(after, [made]))].every((name) => before.has(name));
    };
    return finish(now, { label, splices: [{ span: { from, to }, text }], gone, changed: up && way && isBare(way) ? [up.id] : [], proof });
  };
  /** They are the same steps as before, only in the function. */
  const same = (now: Script): Map<string, string> | null => {
    const part = now.parts.find((one) => one.kind === "def" && one.name === wanted);
    const inner = part && new Set(withInside(now, [part]));
    if (!part || !inner) return null;
    const inside = (one: Script, ids: readonly string[]) => thingsOf(one).filter((thing) => ids.includes(thing.id));
    const is = inside(now, [...inner]).slice(1);
    const were = inside(old, withInside(old, items));
    if (is.length !== were.length + (traded.gives ? 1 : 0)) return null;
    const ids = new Map<string, string>();
    for (const [index, thing] of were.entries()) {
      const next = is[index];
      if (next.type !== thing.type || wordsOf(old, thing.node) !== wordsOf(now, next.node)) return null;
      ids.set(next.id, thing.id);
      // The step that calls it stands where the first of them stood, and was taken for it.
      if (now.text !== old.text && !inner.has(thing.id) && itemOf(now, thing.id)) ids.set(thing.id, next.id);
      if (thing.type === "step") (next.node as Step).ways.forEach((way, at) => ids.set(way.id, (thing.node as Step).ways[at].id));
    }
    return ids;
  };
  return inTurn(script, label, [...free, put, call], same);
}

/** From the first to the last line of items that follow each other. */
const linesOf = (script: Script, items: readonly Item[]): Span => ({ from: behindMark(script.text, items[0].lines.from), to: items[items.length - 1].lines.to });

/** Every place that calls the function or sends the event. */
function callersOf(script: Script, part: Part): Spot[] {
  const { calls, events } = callsOf(script);
  return (part.kind === "def" ? calls : events).filter((spot) => spot.name === part.name);
}

/** The steps that call the function or send the event. */
export function usesOfPart(script: Script, partId: string): Use[] {
  const part = partOf(script, partId);
  return part ? counted(callersOf(script, part)) : [];
}

/** Another name for a function with all its calls, or for an event with all steps that send it. `alone`: only here. */
export function renamePart(script: Script, partId: string, name: string, options: { alone?: boolean } = {}): Edit {
  const part = partOf(script, partId);
  if (!part) return refuse(NO_PART);
  const wanted = name.trim();
  const label = `${WORD[part.kind]} "${part.name}" renamed to "${wanted}"`;
  if (wanted === part.name) return unchanged(script, label);
  const why = whyNoName(script, part.kind, wanted);
  if (why) return refuse(why);
  if (part.kind === "on" && !options.alone) {
    if (script.parts.some((other) => other !== part && other.kind === "on" && other.name === part.name)) return refuse(`The script waits for "${part.name}" in several places. Nothing was changed.`);
    if (script.parts.some((other) => other.kind === "on" && other.name === wanted) || callsOf(script).events.some((spot) => spot.name === wanted)) return refuse(`There is an event "${wanted}" already. The two would become one. Nothing was changed.`);
  }
  /** An event keeps its quotes. Without them it can be one word only. */
  const written = (span: Span): string => {
    const quote = textOf(script, span)[0];
    if (part.kind === "def") return wanted;
    if (quote === '"' || quote === "'" || quote === "`") return asText(wanted, quote);
    return isPlainName(wanted) ? wanted : asText(wanted);
  };
  const spans = [part.nameSpan, ...(options.alone ? [] : callersOf(script, part).map((spot) => spot.span))];
  const splices = spans.map((span) => ({ span, text: written(span) }));
  const count = options.alone ? 0 : spans.length - 1;
  const proof = (after: Script) => partOf(after, partId)?.name === wanted && (options.alone === true || callersOf(after, partOf(after, partId)!).length >= count);
  return finish(script, { label, splices, changed: touchedBy(script, splices), proof });
}

/** What a function gets, in this order. The steps that call it stay as they are: `usesOfPart` tells which. */
export function setParams(script: Script, partId: string, params: readonly string[]): Edit {
  const part = partOf(script, partId);
  if (!part) return refuse(NO_PART);
  if (part.kind !== "def") return refuse("An event has no list of what it gets.");
  const inputs = inputsOf(params);
  if (typeof inputs === "string") return refuse(inputs);
  const label = `Inputs of "${part.name}" changed`;
  const names = (one: Part): string => one.params.map((param) => param.name + param.path).join(" ");
  const wanted = inputs.join(" ");
  if (names(part) === wanted) return unchanged(script, label);
  const from = part.nameSpan.to;
  const to = part.params.length > 0 ? part.params[part.params.length - 1].span.to : from;
  return finish(script, { label, splices: [{ span: { from, to }, text: wanted === "" ? "" : ` ${wanted}` }], changed: [partId], proof: (after) => names(partOf(after, partId)!) === wanted });
}

/** Deletes a function or an event with its steps. While others still call it, `lose` has to say that this is meant. */
export function removePart(script: Script, partId: string, options: { lose?: boolean } = {}): Edit {
  const part = partOf(script, partId);
  const found = itemOf(script, partId);
  if (!part) return refuse(NO_PART);
  if (!found) return refuse(NO_PLACE);
  const gone = withInside(script, [part]);
  const left = usesOfPart(script, partId).filter((use) => !gone.includes(use.id)).length;
  if (left > 0 && !options.lose) return refuse(`${left === 1 ? "One step" : `${left} steps`} still ${part.kind === "def" ? (left === 1 ? "calls" : "call") : left === 1 ? "sends" : "send"} "${part.name}". Nothing was changed.`);
  const splices = without(script.text, found.list.inside, [found.item.lines], found.list === script.parts[0].list ? null : script.eol);
  return finish(script, { label: `${WORD[part.kind]} "${part.name}" deleted`, splices, gone });
}
