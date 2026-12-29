/**
 * Everything in a script that has a life of its own, and the words it consists of.
 */
import { textOf } from "./read.ts";
import type { List, Part, Script, Section, Span, Step } from "./types.ts";

/** Everything that has a life of its own: a step, a heading, a function or an event. */
export interface Thing {
  type: "step" | "section" | "part";
  node: Step | Section | Part;
  id: string;
  /** The id of the item in its list. Only for a part another one than `id`. */
  own: string;
  /** Its first letter, without the note and the `@` lines above it. */
  at: number;
  lines: Span;
  /** The block or the part it stands in; `null` in main. */
  up: Thing | null;
  /** Which way of that block. */
  way: number;
  /** The id of its list. */
  list: string;
}

const things = new WeakMap<Script, Thing[]>();

/** All of them in the order of the text, a block before what is in it. */
export function thingsOf(script: Script): Thing[] {
  const known = things.get(script);
  if (known) return known;
  const found: Thing[] = [];
  const parts = new Map(script.parts.map((part) => [part.id, part]));
  const go = (list: List, up: Thing | null, way: number) => {
    for (const item of list.items) {
      const node = item.type === "definition" ? parts.get(item.part)! : item;
      const type = item.type === "definition" ? "part" : item.type;
      const at = item.type === "step" ? item.text.from : item.type === "definition" ? (node as Part).head!.from : firstLetter(script.text, item.lines.from);
      const thing: Thing = { type, node, id: node.id, own: item.id, at, lines: item.lines, up, way, list: list.id };
      found.push(thing);
      if (item.type === "step") item.ways.forEach((one, index) => go(one.list, thing, index));
      else if (item.type === "definition") go((node as Part).list, thing, 0);
    }
  };
  go(script.parts[0].list, null, 0);
  things.set(script, found);
  return found;
}

function firstLetter(text: string, at: number): number {
  while (text[at] === " " || text[at] === "\t" || text[at] === "\uFEFF") at++;
  return at;
}

/** Where the lines begin may change with the block around them; that is no other text. */
const flat = (text: string): string => text.replace(/\r?\n[ \t]*/g, "\n");

/** What a step itself says: a block without the steps in it, but with the heads of its ways. */
export function saidBy(script: Script, step: Step): string {
  if (step.ways.length === 0) return flat(textOf(script, step.text));
  const heads = step.ways.map((way) => [way.kind, textOf(script, way.head), way.note?.text ?? "", ...way.marks.map((mark) => `@${mark.name} ${mark.args}`)].join("\u0001"));
  // The head of an `if` on one line is all of it, also the steps in it.
  return flat([step.end === null ? "" : textOf(script, step.head), ...heads].join("\u0002"));
}

/** All that belongs to a step, a heading or a part itself. Two with the same words cannot be told apart. */
export function wordsOf(script: Script, node: Step | Section | Part): string {
  if ("type" in node && node.type === "section") return `section\u0000${node.text}`;
  const said = "type" in node ? `${node.form}\u0000${saidBy(script, node)}\u0000${node.tail ? textOf(script, node.tail) : ""}` : flat(textOf(script, node.head!));
  return [node.kind, said, node.note ? `# ${node.note.text}` : "", ...node.marks.map((mark) => `@${mark.name} ${mark.args}`)].join("\u0000");
}
