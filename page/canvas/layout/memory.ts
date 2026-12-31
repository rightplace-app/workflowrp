/**
 * What one step costs is kept: its sentence, its lines, its height. After a letter was typed the whole
 * script is read again and every `Step` is a new object, but nearly every text is the same as before. So
 * it is kept by the text of the step, not by the step.
 */
import type { Ctx } from "../model/sentence.ts";
import type { Script, Step } from "../model/types.ts";

export interface Memory {
  catalog: Ctx["catalog"] | null;
  /** The functions of the workflow with what they get. A call of one says it with their words. */
  functions: string;
  kept: Map<string, unknown>;
}

export const newMemory = (): Memory => ({ catalog: null, functions: "", kept: new Map() });

/** Then it begins again. It is enough for several times a script of 2,000 steps. */
const MOST = 20_000;

export type Keep = <T>(key: string, make: () => T) => T;

export function keepIn(memory: Memory, { script, catalog }: Ctx): Keep {
  const functions = script.parts.map((part) => (part.kind === "def" ? [part.name, ...part.params.map((param) => param.name)].join(" ") : "")).join("\n");
  if (memory.catalog !== catalog || memory.functions !== functions) {
    memory.catalog = catalog;
    memory.functions = functions;
    memory.kept.clear();
  }
  const { kept } = memory;
  return <T>(key: string, make: () => T): T => {
    const known = kept.get(key);
    if (known !== undefined) return known as T;
    const made = make();
    if (kept.size >= MOST) kept.clear();
    kept.set(key, made);
    return made;
  };
}

/** The person's title of a step or a part. */
export const titleOf = ({ marks }: Pick<Step, "marks">): string | null => {
  const mark = marks.find((one) => one.name === "title");
  return (mark?.text ?? mark?.args ?? "").trim() || null;
};

/** What the person says a step is for: `@desc "…"`. */
export const aboutOf = ({ marks }: Pick<Step, "marks">): string => {
  const mark = marks.find((one) => one.name === "desc" || one.name === "description");
  return (mark?.text ?? mark?.args ?? "").trim();
};

/** The comments of a step: above it, and at the end of its line. */
export function noteOf(script: Script, { note, tail }: Pick<Step, "note" | "tail">): string {
  return [note?.text ?? "", tail ? script.text.slice(tail.from, tail.to).replace(/^#+\s*/, "") : ""].filter((text) => text.trim() !== "").join("\n");
}

/** All of a step that its card or the head of its frame depends on. The steps inside a block are not in it. */
export function keyOf(script: Script, step: Step): string {
  const { kind, form, text, ways } = step;
  const own = ways.length === 0 ? script.text.slice(text.from, text.to) : [script.text.slice(text.from, ways[0].head.to), ...ways.map((way) => `${way.kind} ${titleOf(way) ?? ""} ${script.text.slice(way.head.from, way.head.to)}`)].join("\u0002");
  return [kind, form, titleOf(step) ?? "", noteOf(script, step), own].join("\u0001");
}
