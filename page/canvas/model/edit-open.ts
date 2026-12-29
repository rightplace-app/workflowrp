/**
 * Makes room for more than one step.
 *
 * `if $a then log 1` has its step on the line of the condition, and a lane of `together` can be one step
 * without a "do" around it. Neither has a place for a second step, a comment or an `@` line. Before one
 * of these is written, the line becomes a block. The steps keep their identity.
 */
import { behindMark, finish, indentAt, lineEnd, lineStart, NO_STEP, refuse, shifts, unchanged } from "./edit-base.ts";
import type { Turn } from "./edit-base.ts";
import { itemOf, thingsOf } from "./identity.ts";
import { listsOf, placeOfStep } from "./read.ts";
import type { Edit, Script, Span, Splice, Step, Way } from "./types.ts";

/** A lane that is one step, without a "do". */
export const isBare = (way: Way): boolean => way.kind === "lane" && way.head.from === way.head.to;

/** A line above these lines and one below them; the lines between go from `indent` to `inner`. */
export function around(script: Script, lines: Span, indent: string, inner: string, head: string, end: string): Splice[] {
  const { text, eol } = script;
  const from = text.charCodeAt(0) === 0xfeff ? Math.max(lines.from, 1) : lines.from;
  return [
    { span: { from, to: from }, text: `${indent}${head}${eol}` },
    ...shifts(text.slice(from, lines.to), from, indent, inner),
    { span: { from: lines.to, to: lines.to }, text: text[lines.to - 1] === "\n" ? `${indent}${end}${eol}` : `${eol}${indent}${end}` },
  ];
}

/** Between the line that opens a block and the line that closes it. */
export const insideOf = (text: string, step: Step): Span => ({ from: lineEnd(text, step.head.to), to: lineStart(text, step.end!.from) });

/**
 * Gives every step behind `then` or `else` a line of its own. The step itself has to begin its line. A
 * comment at the end of the line speaks of the whole line, so it becomes the note of the "If"; with
 * `leaves` the "If" goes away afterwards, and the comment stays with the last step.
 */
export function expand(script: Script, stepId: string, leaves = false): Edit {
  const step = placeOfStep(script, stepId)?.step;
  if (!step) return refuse(NO_STEP);
  const label = "If written on several lines";
  if (!step.ways.some((way) => way.inline)) return unchanged(script, label);
  const { text, eol, unit } = script;
  const outer = indentAt(text, step.text.from);
  const inner = step.ways.find((way) => !way.inline && way.list.items.length > 0)?.list.indent ?? outer + unit;
  const oneLine = step.end === null;
  const splices: Splice[] = [];
  const changed = [step.id];
  // "iftrue" and "iffalse" ask about the last value, and "$" is its name.
  if (step.form === "iftrue" || step.form === "iffalse") splices.push({ span: step.ways[0].head, text: step.form === "iftrue" ? "if $ then" : "if not $ then" });
  step.ways.forEach((way, index) => {
    if (!way.inline) return;
    const { from } = way.list.items[0].lines;
    changed.push(way.list.items[0].id);
    if (oneLine && index > 0) splices.push({ span: { from: step.ways[index - 1].lines.to, to: way.head.from }, text: eol + outer });
    splices.push({ span: { from: way.head.to, to: from }, text: eol + inner });
  });
  const to = step.lines.to;
  const tail = oneLine && !leaves ? /^([ \t]*)(#[^\r\n]*)/.exec(text.slice(step.text.to)) : null;
  if (tail) {
    const at = step.note ? lineEnd(text, step.note.span.to) : behindMark(text, step.lines.from);
    splices.push({ span: { from: at, to: at }, text: `${outer}${tail[2]}${eol}` }, { span: { from: step.text.to, to: step.text.to + tail[0].length }, text: "" });
  }
  if (oneLine) splices.push({ span: { from: to, to }, text: text[to - 1] === "\n" ? `${outer}endif${eol}` : `${eol}${outer}endif` });
  return finish(script, { label, splices, changed });
}

/** Puts "do" and "enddo" around the one step of a lane. */
export function laneBlock(script: Script, listId: string): Edit {
  const place = listsOf(script).get(listId);
  if (!place?.way || !place.up) return refuse(NO_STEP);
  const label = "Lane written as a block";
  if (!isBare(place.way)) return unchanged(script, label);
  const [item] = place.list.items;
  const { at, lines } = thingsOf(script).find((thing) => thing.own === item.id)!;
  const outer = indentAt(script.text, at);
  return finish(script, { label, splices: around(script, lines, outer, outer + script.unit, "do", "enddo"), changed: [place.up.id], loose: [item.type === "definition" ? item.part : item.id] });
}

/** What has to happen before this step can have a comment or a second line. */
export function ownLine(script: Script, stepId: string): Turn[] {
  const list = itemOf(script, stepId)?.list;
  const place = list && listsOf(script).get(list.id);
  if (!place?.way?.inline || !place.up) return [];
  const { id } = place.up;
  return [...ownLine(script, id), (now) => expand(now, id)];
}

/** What has to happen before steps can be put into this list. */
export function openings(script: Script, listId: string): Turn[] {
  const place = listsOf(script).get(listId);
  if (!place?.way || !place.up) return [];
  const { id } = place.up;
  if (place.way.inline) return [...ownLine(script, id), (now) => expand(now, id)];
  return isBare(place.way) ? [(now) => laneBlock(now, listId)] : [];
}
