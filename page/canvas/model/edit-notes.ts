/**
 * What stands above a step (its note and its `@` lines), and the statement itself as one text.
 *
 * The note stands above the `@` lines: the language forgets `@` lines when a comment comes between them
 * and the step.
 */
import { blanksBelow, called, finish, indentAt, inTurn, lineEnd, lineStart, behindMark, NO_STEP, read, refuse, shifts, unchanged } from "./edit-base.ts";
import type { Turn } from "./edit-base.ts";
import { withInside } from "./edit-lines.ts";
import { ownLine } from "./edit-open.ts";
import { applySplices } from "./edit-splices.ts";
import { asText, whyNot } from "./edit-text.ts";
import { follow, movedIn } from "./identity.ts";
import { doneTo } from "./names.ts";
import { findStep, isAsks, textOf } from "./read.ts";
import type { Edit, Mark, Note, Script, Span, Splice, Step } from "./types.ts";

/** A step, a function or an event: whatever can have a note and `@` lines. */
interface Owner { id: string; /** The first letter of its statement. */ at: number; lines: Span; note: Note | null; marks: Mark[]; name: string }

function ownerOf(script: Script, id: string): Owner | null {
  const step = findStep(script, id);
  if (step) return { id, at: step.text.from, lines: step.lines, note: step.note, marks: step.marks, name: called(step) };
  const part = script.parts.find((one) => one.id === id);
  return part?.head ? { id, at: part.head.from, lines: part.lines, note: part.note, marks: part.marks, name: part.name } : null;
}

/** A step behind `then` gets a line of its own first. */
function onOwnLine(script: Script, id: string, label: string, turn: Turn): Edit {
  const turns = ownLine(script, id);
  return turns.length > 0 ? inTurn(script, label, [...turns, turn]) : turn(script);
}

/** The lines of a comment. An empty line in the middle keeps its "#", else the comment would end there. */
export function commentLines(text: string): string[] {
  const lines = text.split(/\r?\n/).map((line) => line.trimEnd());
  while (lines[0] === "") lines.shift();
  while (lines.at(-1) === "") lines.pop();
  return lines.map((line) => (line === "" ? "#" : `# ${line}`));
}

/** The note of a step or a part; `null` or an empty text takes it away. */
export function setNote(script: Script, id: string, text: string | null): Edit {
  const owner = ownerOf(script, id);
  if (!owner) return refuse(NO_STEP);
  const lines = commentLines(text ?? "");
  const wanted = lines.length === 0 ? null : lines.map((line) => line.slice(2)).join("\n");
  const label = `Note of ${owner.name} ${wanted === null ? "removed" : "changed"}`;
  if (wanted === (owner.note?.text ?? null)) return unchanged(script, label);
  return onOwnLine(script, id, label, (now) => {
    const { at, lines: own, note } = ownerOf(now, id)!;
    let splice: Splice;
    if (!note) {
      const from = behindMark(now.text, own.from);
      const indent = indentAt(now.text, at);
      splice = { span: { from, to: from }, text: lines.map((line) => indent + line + now.eol).join("") };
    } else if (wanted === null) splice = { span: { from: behindMark(now.text, lineStart(now.text, note.span.from)), to: lineEnd(now.text, note.span.to) }, text: "" };
    else splice = { span: note.span, text: lines.join(now.eol + indentAt(now.text, note.span.from)) };
    return finish(now, { label, splices: [splice], changed: [id], proof: (after) => (ownerOf(after, id)?.note?.text ?? null) === wanted });
  });
}

/** The words of the comment at the end of a line, without its "#"; `null` when there is none. */
export const tailText = (script: Script, { tail }: Pick<Step, "tail">): string | null => (tail ? textOf(script, tail).replace(/^#+\s*/, "") : null);

/** Another comment at the end of the line of a step, where one stands already; `null` or an empty text takes it away. */
export function setTail(script: Script, id: string, text: string | null): Edit {
  const step = findStep(script, id);
  if (!step?.tail) return refuse(NO_STEP);
  const wanted = (text ?? "").trim();
  if (/[\r\n]/.test(wanted)) return refuse("This comment stands at the end of a line, so it can only be one line. A longer one goes into the note.");
  const label = `Comment of ${called(step)} ${wanted === "" ? "removed" : "changed"}`;
  if (wanted === tailText(script, step)) return unchanged(script, label);
  const { from, to } = step.tail;
  const blanks = /[ \t]*$/.exec(script.text.slice(0, from))![0].length;
  const splice = wanted === "" ? { span: { from: from - blanks, to }, text: "" } : { span: step.tail, text: `# ${wanted}` };
  return finish(script, { label, splices: [splice], changed: [id], proof: (after) => (tailText(after, findStep(after, id)!) ?? "") === wanted.replace(/^#+\s*/, "") });
}

/** One `@` line of a step or a part: `args` as the script writes them, "" for none; `null` takes the line away. */
export function setMark(script: Script, id: string, name: string, args: string | null, label?: string): Edit {
  const owner = ownerOf(script, id);
  if (!owner) return refuse(NO_STEP);
  const word = name.replace(/^@/, "");
  if (!/^\w+$/.test(word)) return refuse("The name behind \"@\" has only letters, digits and _ in it.");
  const own = findStep(script, id);
  if (own && isAsks(own)) return refuse("What the workflow asks for has no title and no description. Write a comment above it.");
  const written = args === null ? null : args.trim();
  if (written !== null && /[\r\n]/.test(written)) return refuse("An \"@\" line is one line. Nothing was changed.");
  const known = (one: Owner) => one.marks.findIndex((mark) => mark.name === word);
  const done = label ?? `@${word} of ${owner.name} ${written === null ? "removed" : "changed"}`;
  const old = owner.marks[known(owner)] as Mark | undefined;
  if ((old?.args ?? null) === written) return unchanged(script, done);
  const line = `@${word}${written ? ` ${written}` : ""}`;
  const count = owner.marks.length;
  return onOwnLine(script, id, done, (now) => {
    const { at, lines, marks } = ownerOf(now, id)!;
    const mark = marks[known(ownerOf(now, id)!)] as Mark | undefined;
    const last = marks.at(-1);
    let splice: Splice;
    if (mark && written !== null) splice = { span: mark.span, text: line };
    else if (mark) {
      // With empty lines left below it, a note above would not touch the step any more.
      const from = behindMark(now.text, lineStart(now.text, mark.span.from));
      splice = { span: { from, to: blanksBelow(now.text, lineEnd(now.text, mark.span.to), lineStart(now.text, at)) }, text: "" };
    } else {
      const from = last ? lineEnd(now.text, last.span.to) : behindMark(now.text, Math.max(lineStart(now.text, at), lines.from));
      splice = { span: { from, to: from }, text: indentAt(now.text, at) + line + now.eol };
    }
    const proof = (after: Script) => {
      const next = ownerOf(after, id);
      if (!next || next.note?.text !== owner.note?.text || next.marks.length !== count + (mark ? 0 : 1) - (written === null ? 1 : 0)) return false;
      return written === null || next.marks.some((one) => one.name === word && one.args === written);
    };
    return finish(now, { label: done, splices: [splice], changed: [id], proof });
  });
}

/** The title of a step: `@title "…"` above it, or the text in `do "…"` where the script writes that. An empty one takes it away. */
export function setTitle(script: Script, id: string, title: string | null): Edit {
  const owner = ownerOf(script, id);
  const text = title?.trim() ?? "";
  const label = `Title of ${owner?.name ?? ""} ${text === "" ? "removed" : "changed"}`;
  const step = findStep(script, id);
  const slot = step?.slots.find((one) => one.key === "title");
  if (!step || !slot || step.marks.some((mark) => mark.name === "title")) return setMark(script, id, "title", text === "" ? null : asText(text), label);
  return finish(script, { label, splices: [text === "" ? { span: { from: step.word.to, to: slot.span.to }, text: "" } : { span: slot.span, text: asText(text) }], changed: [id] });
}

/** What a step is for: `@desc "…"`, or `@description` where the script writes that. */
export function setDescription(script: Script, id: string, description: string | null): Edit {
  const owner = ownerOf(script, id);
  const mark = owner?.marks.some((one) => one.name === "description") ? "description" : "desc";
  const text = description?.trim() ?? "";
  return setMark(script, id, mark, text === "" ? null : asText(text), `Description of ${owner?.name ?? ""} ${text === "" ? "removed" : "changed"}`);
}

/* ----------------------------------------------------------- the statement */

/** The statement as it is edited in one field: the lines below the first without the indentation of the step. */
export function statementText(script: Script, stepId: string): string | null {
  const step = findStep(script, stepId);
  if (!step) return null;
  const text = textOf(script, step.text);
  return applySplices(text, shifts(text, 0, indentAt(script.text, step.text.from), "").filter(({ span }) => span.from > 0));
}

/**
 * From one text of a block to another, line by line. The steps in the lines that stay are the same
 * steps, so these lines are not touched. The first line is the block itself.
 */
function byLines(from: number, old: string, next: string): Splice[] {
  const [a, b] = [old, next].map((text) => text.split(/(?<=\n)/));
  const splices: Splice[] = [];
  const add = (splice: Splice) => {
    if (splice.span.from === splice.span.to && splice.text === "") return;
    const last = splices.at(-1);
    if (last?.span.to === splice.span.from) splices[splices.length - 1] = { span: { from: last.span.from, to: splice.span.to }, text: last.text + splice.text };
    else splices.push(splice);
  };
  add(difference(from, a[0], b[0]));
  let at = from + a[0].length;
  let [i, j] = [1, 1];
  for (const [p, q] of [...sameLines(a, b), [a.length, b.length]]) {
    if (p - i === q - j) for (; i < p; at += a[i++].length) add(difference(at, a[i], b[j++]));
    const gone = a.slice(i, p).join("").length;
    add({ span: { from: at, to: at + gone }, text: b.slice(j, q).join("") });
    at += gone + (a[p]?.length ?? 0);
    [i, j] = [p + 1, q + 1];
  }
  return splices;
}

/** The longest row of lines that both have in the same order, without the first ones. */
function sameLines(a: string[], b: string[]): [number, number][] {
  const row: [number, number][] = [];
  let [from, endA, endB] = [1, a.length, b.length];
  while (from < endA && from < endB && a[from] === b[from]) row.push([from, from++]);
  const below: [number, number][] = [];
  while (endA > from && endB > from && a[endA - 1] === b[endB - 1]) below.unshift([--endA, --endB]);
  const [n, m] = [endA - from, endB - from];
  // A block of thousands of lines that was written anew is no small change any more.
  if (n * m <= 1_000_000) {
    const best = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = a[from + i] === b[from + j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[from + i] === b[from + j]) row.push([from + i++, from + j++]);
      else if (best[i + 1][j] >= best[i][j + 1]) i++;
      else j++;
    }
  }
  return [...row, ...below];
}

/** From one text to another by replacing only what is different in the middle. */
function difference(from: number, old: string, next: string): Splice {
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  let end = 0;
  while (end < old.length - start && end < next.length - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  // The first letter stands for the step. It is replaced, never only taken away or pushed aside.
  if (start === 0 && end > 0 && (end === old.length || end === next.length)) end--;
  return { span: { from: from + start, to: from + old.length - end }, text: next.slice(start, next.length - end) };
}

/** Another statement for a step, as text: exactly one. Its note and its `@` lines stay. */
export function replaceStep(script: Script, stepId: string, typed: string): Edit {
  const step = findStep(script, stepId);
  if (!step) return refuse(NO_STEP);
  const text = typed.replace(/\r?\n/g, script.eol).trim();
  if (text === "") return refuse("There is no step in this text.");
  const label = doneTo(script, [step], "Changed", true);
  if (statementText(script, stepId) === text) return unchanged(script, label);
  const added = read(text);
  const lock = added.problems.find((problem) => problem.locks);
  if (lock) return refuse(lock.text);
  const [first, more] = added.parts[0].list.items;
  if (first?.type === "definition") return refuse("A function or an event is no step.");
  if (first?.type === "section") return refuse("This is only a comment, no step.");
  if (more) return refuse("These are several steps. Only one can stand here.");
  if (first.note || first.marks.length > 0) return refuse("Only the step itself is written here, without the comment and the \"@\" lines above it.");
  if (first.kind === "code" && step.kind !== "code") return refuse(whyNoStep(text));
  // Written with a comment behind it, the statement brings the comment of its line along, too.
  const hasTail = first.text.to < text.length && step.tail !== null && step.tail.from >= step.text.to;
  const several = text.includes("\n") || first.ways.length > 0 || first.text.to < text.length;
  const turn = (now: Script): Edit => {
    const old = findStep(now, stepId)!;
    const indent = indentAt(now.text, old.text.from);
    const next = applySplices(text, shifts(text, 0, "", indent).filter(({ span }) => span.from > 0));
    const inside = withInside(now, [old]).filter((id) => id !== stepId);
    const splices = byLines(old.text.from, textOf(now, old.text), next);
    if (hasTail) splices.push({ span: { from: old.text.to, to: old.tail!.to }, text: "" });
    // Steps in it that stand in another line now are found by what they say.
    const seen = inside.length > 0 ? follow(now, read(applySplices(now.text, splices))) : now;
    const moved = movedIn(now, seen, splices).filter(({ from, to }) => from > old.lines.from && from < old.lines.to && to !== old.lines.from);
    return finish(now, {
      label, splices, moved, changed: [stepId], gone: inside, other: [old.text],
      proof: (after) => findStep(after, stepId)?.kind === first.kind && after.text.startsWith(next, findStep(after, stepId)!.text.from),
    });
  };
  // A block, or a comment, has no room between `then` and `else`.
  return several ? onOwnLine(script, stepId, label, turn) : turn(script);
}

/** A line that begins like a step but goes on in a way the language does not know. */
function whyNoStep(text: string): string {
  const value = /^\$\S+\s*=\s*([\s\S]*)$/.exec(text) ?? /^set\s+\$\S+\s+(?:as|to|=)\s+([\s\S]*)$/i.exec(text);
  return (value && whyNot(value[1])) || "This can not be read as a step.";
}
