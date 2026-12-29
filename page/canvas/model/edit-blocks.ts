/**
 * Blocks around steps, and the ways through a block: "If", "Otherwise if", "Otherwise", "If it fails",
 * the lanes of "At the same time".
 */
import { behindMark, blanksAbove, blanksBelow, called, finish, indentAt, inTurn, lineEnd, lineStart, NO_STEP, refuse, shifts, unchanged } from "./edit-base.ts";
import type { Turn } from "./edit-base.ts";
import { isLoose, remove, rootsOf, withInside, without } from "./edit-lines.ts";
import { around, expand, insideOf, isBare, openings, ownLine } from "./edit-open.ts";
import { asName, BAD_NAME, whyNot } from "./edit-text.ts";
import { readValue } from "./expr.ts";
import { findStep, listsOf, placeOfStep, textOf } from "./read.ts";
import type { Edit, Item, Script, Span, Splice, Step, Way } from "./types.ts";

/* -------------------------------------------------------------------- wrap */

export type WrapKind = "if" | "for" | "count" | "while" | "repeat" | "group" | "try" | "together";

export interface Wrapping {
  kind: WrapKind;
  /**
   * What the head says, as the script writes it, by the keys of the catalog: `cond` for if and while;
   * `item`, `list`, `key` for for; `item`, `from`, `to`, `by` for count; `times`; `error` for try.
   */
  values?: Readonly<Record<string, string>>;
}

const NAMES: Record<WrapKind, string> = { if: "If", for: "For each", count: "Count", while: "Repeat while", repeat: "Repeat", group: "Group", try: "Try", together: "At the same time" };

/** The first line of a new block and what stands below its steps, without indentation. */
function headOf(kind: WrapKind, values: Readonly<Record<string, string>>): { head: string; end: string[] } | { why: string } {
  let why = "";
  const fail = (text: string): string => {
    why ||= text;
    return "";
  };
  /** `last`: nothing follows on the line. A call without brackets would take in what follows. */
  const value = (key: string, last: boolean): string => {
    const text = (values[key] ?? "").trim();
    const wrong = whyNot(text);
    if (wrong) return fail(wrong);
    const expr = readValue(text)!;
    return !last && expr.type === "call" && !expr.brackets && expr.args.length > 0 ? `(${text})` : text;
  };
  const name = (key: string, otherwise = ""): string => {
    const typed = values[key]?.trim() || otherwise;
    return typed === "" ? fail("A name is missing here.") : (asName(typed) ?? fail(BAD_NAME));
  };
  const has = (key: string): boolean => (values[key] ?? "").trim() !== "";
  let head = "";
  let end: string[] = [];
  switch (kind) {
    case "if":
      [head, end] = [`if ${value(has("cond") ? "cond" : "0:cond", true)} then`, ["endif"]];
      break;
    case "for":
      [head, end] = [`for ${name("item")} in ${value("list", !has("key"))}${has("key") ? ` key ${name("key")}` : ""}`, ["endfor"]];
      break;
    case "count":
      [head, end] = [`for ${name("item")} from ${value("from", false)} to ${value("to", !has("by"))}${has("by") ? ` by ${value("by", true)}` : ""}`, ["endfor"]];
      break;
    case "while":
      [head, end] = [`while ${value("cond", true)}`, ["endwhile"]];
      break;
    case "repeat":
      [head, end] = [`repeat ${value("times", true)}`, ["endrepeat"]];
      break;
    case "group":
      [head, end] = ["do", ["enddo"]];
      break;
    case "try":
      [head, end] = ["do", [`catch ${name("error", "$error")}`, "", "enddo"]];
      break;
    case "together":
      [head, end] = ["together", ["endtogether"]];
      break;
  }
  return why ? { why } : { head, end };
}

/**
 * Puts a block around steps that follow each other. "At the same time" gets all of them in its first way,
 * so that they go on running one after the other, and an empty second way.
 */
export function wrap(script: Script, stepIds: readonly string[], { kind, values = {} }: Wrapping): Edit {
  const roots = rootsOf(script, stepIds);
  if (roots.length === 0) return refuse(NO_STEP);
  const block = headOf(kind, values);
  if ("why" in block) return refuse(block.why);
  const label = `${roots.length === 1 ? called(roots[0]) : `${roots.length} steps`} put into ${NAMES[kind]}`;
  const turn = (now: Script): Edit => {
    const steps = rootsOf(now, stepIds);
    const places = steps.map((step) => placeOfStep(now, step.id)!);
    const { list } = places[0];
    const items = places.every((place) => place.list === list) ? list.items.slice(places[0].index, places[places.length - 1].index + 1) : [];
    // A heading between two of the steps goes with them, another step does not.
    if (items.length === 0 || items.some((item) => item.type === "definition" || (item.type === "step" && !steps.includes(item)))) return refuse("Only steps that follow each other in one list can be put into a block.");
    if (items.some((item) => isLoose(now, item))) return refuse("The lines with \"@\" there belong to no step. Nothing was changed.");
    const { eol, unit } = now;
    const lines = { from: items[0].lines.from, to: items[items.length - 1].lines.to };
    const indent = indentAt(now.text, steps[0].text.from);
    const under = (text: string[]): string => text.map((line, index) => (index === 0 || line === "" ? line : indent + line)).join(eol);
    const splices =
      kind === "together"
        ? around(now, lines, indent, indent + unit + unit, `${block.head}${eol}${indent}${unit}do`, under([`${unit}enddo`, `${unit}do`, "", `${unit}enddo`, ...block.end]))
        : around(now, lines, indent, indent + unit, block.head, under(block.end));
    const { up, way } = listsOf(now).get(list.id)!;
    return finish(now, { label, splices, loose: items.map((item) => item.id), changed: up && way && isBare(way) ? [up.id] : [] });
  };
  const turns = ownLine(script, roots[0].id);
  return turns.length > 0 ? inTurn(script, label, [...turns, turn]) : turn(script);
}

/* ------------------------------------------------------------------ unwrap */

/**
 * Takes the steps out of a block, and the block away. With several ways that hold steps `way` says whose
 * steps stay, and `lose` that the others may go. A note above the block stays, as a heading.
 */
export function unwrap(script: Script, stepId: string, options: { way?: number; lose?: boolean } = {}): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  if (step.ways.length === 0) return step.end && step.kind === "together" ? remove(script, [stepId]) : refuse("This step has no steps inside.");
  const full = step.ways.flatMap((way, index) => (way.list.items.length > 0 ? [index] : []));
  const index = options.way ?? (full.length === 1 ? full[0] : step.ways.length === 1 ? 0 : -1);
  if (index === -1 && full.length === 0) return remove(script, [stepId]);
  if (!step.ways[index]) return refuse("This step has several ways. Choose the one whose steps stay.");
  if (!options.lose && full.some((other) => other !== index)) return refuse("The steps in the other ways would be lost. Nothing was changed.");
  if (!options.lose && (step.ways.some((way) => way.note) || hasLooseText(script, step))) return refuse("A comment between the ways would be lost. Nothing was changed.");
  if (step.ways[index].list.items.length === 0) return remove(script, [stepId]);
  const label = `Steps taken out of ${called(step)}`;
  // A lane that is this one step gets a "do" first, or each step taken out would become a lane.
  const turns: Turn[] = [...openings(script, placeOfStep(script, stepId)!.list.id), ...(step.ways.some((way) => way.inline) ? [(now: Script) => expand(now, stepId)] : [])];
  const turn = (now: Script) => takeOut(now, stepId, index, label);
  return turns.length > 0 ? inTurn(script, label, [...turns, turn]) : turn(script);
}

/** Comments between the lanes of "At the same time" belong to none of them. */
function hasLooseText(script: Script, step: Step): boolean {
  if (step.kind !== "together") return false;
  let { from: at, to } = insideOf(script.text, step);
  let left = "";
  for (const { lines } of step.ways) {
    left += script.text.slice(at, lines.from);
    at = lines.to;
  }
  return (left + script.text.slice(at, to)).trim() !== "";
}

function takeOut(script: Script, stepId: string, index: number, label: string): Edit {
  const { text, eol } = script;
  const step = findStep(script, stepId)!;
  const { list } = step.ways[index];
  const { items, inside } = list;
  if (items.some((item) => isLoose(script, item))) return refuse("The lines with \"@\" inside belong to no step. Nothing was changed.");
  const from = blanksBelow(text, inside.from, inside.to);
  const kept: Span = { from, to: blanksAbove(text, inside.to, from) };
  const { lines, note } = step;
  const outer = indentAt(text, step.text.from);
  const splices: Splice[] = [];
  const cut = (start: number, end: number, instead = "") => {
    if (start < end || instead !== "") splices.push({ span: { from: start, to: end }, text: instead });
  };
  const heading = note && { from: lineStart(text, note.span.from), to: lineEnd(text, note.span.to) };
  if (heading) {
    cut(lines.from, heading.from);
    cut(heading.to, kept.from, eol);
  } else cut(behindMark(text, lines.from), kept.from);
  splices.push(...shifts(text.slice(kept.from, kept.to), kept.from, list.indent, outer));
  // A heading at the end of the block would become the note of the step below it.
  const place = placeOfStep(script, stepId)!;
  const touches = items[items.length - 1].type === "section" && place.list.items[place.index + 1] !== undefined && text.slice(lines.to, lineEnd(text, lines.to)).trim() !== "";
  // A script whose last line has no line break still has none afterwards.
  const open = lines.to === text.length && !text.endsWith("\n");
  cut(open ? text.slice(0, kept.to).trimEnd().length : kept.to, lines.to, touches ? eol : "");
  const loose = items.map((item) => (item.type === "definition" ? item.part : item.id));
  const staying = new Set(withInsideOf(script, items));
  const gone = withInside(script, [step]).filter((id) => !staying.has(id));
  return finish(script, { label, splices, loose, gone, other: heading ? [heading] : [] });
}

const withInsideOf = (script: Script, items: readonly Item[]): string[] => withInside(script, items.map((item) => ({ id: item.type === "definition" ? item.part : item.id })));

/* -------------------------------------------------------------------- ways */

export type NewWay = "elseif" | "else" | "lane" | "catch";

const FIRST_WAY = "The first way can not be taken away. Delete the step, or take its steps out.";

/** Gives every way its own lines first, when the step is written on one line. */
function onLines(script: Script, step: Step, label: string, turn: Turn): Edit {
  if (!step.ways.some((way) => way.inline)) return turn(script);
  return inTurn(script, label, [...ownLine(script, step.id), (now) => expand(now, step.id), turn]);
}

/** One more way: "Otherwise if" (before "Otherwise"), "Otherwise", "If it fails", or a lane. `text` is the condition, or the name of the error. */
export function addWay(script: Script, stepId: string, kind: NewWay, text?: string): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const label = `Way added to ${called(step)}`;
  let line = kind as string;
  if (kind === "elseif") {
    if (step.kind !== "if") return refuse("Only an \"If\" can have this way.");
    const why = whyNot(text ?? "");
    if (why) return refuse(why);
    line = `elseif ${text!.trim()} then`;
  } else if (kind === "else") {
    if (step.kind !== "if") return refuse("Only an \"If\" can have this way.");
    if (step.ways.some((way) => way.kind === "else")) return refuse("This step has its last way already.");
  } else if (kind === "catch") {
    if (step.kind !== "group") return refuse(step.kind === "try" ? "This step has this way already." : "Only a \"Group\" can have this way. Put the steps into one first.");
    const name = asName(text?.trim() || "$error");
    if (!name) return refuse(BAD_NAME);
    line = `catch ${name}`;
  } else if (step.kind !== "together") return refuse("Only \"At the same time\" can have one more of these ways.");

  return onLines(script, step, label, (now) => {
    const old = findStep(now, stepId)!;
    const { text: whole, eol, unit } = now;
    const outer = indentAt(whole, old.text.from);
    const end = lineStart(whole, old.end!.from);
    // A comment directly above would become the note of the new way.
    const lead = (at: number): string => (/^[ \t]*#/.test(whole.slice(lineStart(whole, at - 1), at)) ? eol : "");
    if (kind === "lane") {
      const first = old.ways[0];
      const [item] = first?.list.items ?? [];
      const inner = !first ? outer + unit : isBare(first) && item.type === "step" ? indentAt(whole, item.text.from) : indentAt(whole, first.head.from);
      const inside = insideOf(whole, old);
      const span = whole.slice(inside.from, inside.to).trim() === "" ? inside : { from: end, to: end };
      return finish(now, { label, splices: [{ span, text: `${lead(span.from)}${inner}do${eol}${eol}${inner}enddo${eol}` }], changed: [stepId] });
    }
    const last = old.ways[old.ways.length - 1];
    const from = kind === "elseif" && last.kind === "else" ? last.lines.from : end;
    return finish(now, { label, splices: [{ span: { from, to: from }, text: `${lead(from)}${outer}${line}${eol}${eol}` }], changed: [stepId] });
  });
}

/** Takes a way away, with the steps in it. When the first of an "If" goes, the next condition is the first. */
export function removeWay(script: Script, stepId: string, wayIndex: number): Edit {
  const step = findStep(script, stepId);
  const way = step?.ways[wayIndex];
  if (!step || !way) return refuse(NO_STEP);
  const label = `Way of ${called(step)} deleted`;
  const steps = way.list.items.filter((item): item is Step => item.type === "step");
  if (way.kind === "lane") {
    if (isBare(way)) return steps.length > 0 ? remove(script, [steps[0].id]) : refuse(NO_STEP);
    const splices = without(script.text, insideOf(script.text, step), [way.lines], script.eol);
    return finish(script, { label, splices, changed: [stepId], gone: withInsideOf(script, way.list.items) });
  }
  if (way.kind === "body" || way.kind === "try" || (way.kind === "catch" && step.form !== "do")) return refuse(FIRST_WAY);
  const next = step.ways[wayIndex + 1] as Way | undefined;
  if (way.kind === "then" && (!next?.cond || !way.cond)) return refuse(FIRST_WAY);
  return onLines(script, step, label, (now) => {
    const old = findStep(now, stepId)!;
    const own = old.ways[wayIndex];
    const gone = withInsideOf(now, own.list.items);
    if (own.kind !== "then") return finish(now, { label, splices: [{ span: own.lines, text: "" }], changed: [stepId], gone });
    const after = old.ways[wayIndex + 1];
    if (after.note) return refuse("The next way has a comment above it that would be lost. Nothing was changed.");
    return finish(now, { label, splices: [{ span: { from: own.cond!.span.from, to: after.cond!.span.from }, text: "" }], changed: [stepId], gone });
  });
}

/**
 * Puts the way at place `from` where the one at `to` is. The order of conditions decides which way is
 * taken, so "Otherwise" stays the last one.
 */
export function moveWay(script: Script, stepId: string, from: number, to: number): Edit {
  const step = findStep(script, stepId);
  if (!step || !step.ways[from] || !step.ways[to]) return refuse(NO_STEP);
  const label = `Ways of ${called(step)} moved`;
  if (from === to) return unchanged(script, label);
  const lanes = step.kind === "together";
  if (!lanes && (!step.ways[from].cond || !step.ways[to].cond)) return refuse("Only ways with a condition can change places.");
  return onLines(script, step, label, (now) => {
    const { ways } = findStep(now, stepId)!;
    const order = ways.map((_, index) => index);
    order.splice(to, 0, ...order.splice(from, 1));
    const [first, last] = [Math.min(from, to), Math.max(from, to)];
    const touched = ways.slice(first, last + 1);
    // Whole ways change places. Only the first "if" stays, and then the conditions and the steps do.
    const whole = lanes || first > 0;
    if (!whole && touched.some((way) => way.note)) return refuse("One of these ways has a comment above it, and the first way has no place for one. Nothing was changed.");
    const slotsOf = (way: Way): Span[] => (whole ? [way.lines] : [way.cond!.span, way.list.inside]);
    const splices: Splice[] = [];
    const moved: { from: number; to: number }[] = [];
    let grown = 0;
    for (let index = first; index <= last; index++) {
      const old = ways[order[index]];
      const sources = slotsOf(old);
      slotsOf(ways[index]).forEach((span, place) => {
        const source = sources[place];
        const start = span.from + grown;
        const text = textOf(now, source);
        splices.push({ span, text });
        grown += text.length - (span.to - span.from);
        for (const item of old.list.items) if (item.lines.from >= source.from && item.lines.to <= source.to) moved.push({ from: item.lines.from, to: start + item.lines.from - source.from });
      });
    }
    return finish(now, { label, splices, moved, changed: [stepId] });
  });
}

