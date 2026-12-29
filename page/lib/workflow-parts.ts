// What a script is made of, for the left sidebar and the footer: the main
// steps, and each function and event, which the editor shows on its own. It is
// read by the same reader as the canvas, so the two can never disagree.
import { countSteps, lineAt } from "../canvas/model/read.ts";
import type { Part as ScriptPart, Script } from "../canvas/model/types.ts";

export interface Part {
  /**
   * "main", or its kind and name: `function greet`, `event on saved`. It stays
   * when steps above it come or go, and means the same in a script that was
   * read again. `event 2 on saved` is the second one of that name.
   */
  id: string;
  kind: "main" | "function" | "event";
  label: string;
  /** The first line in the script, from 1. */
  line?: number;
  /** How many steps are in it, the ones inside other steps too. */
  steps?: number;
}

export const MAIN: Part = { id: "main", kind: "main", label: "main", line: 1 };

const labelOf = ({ kind, name }: Pick<ScriptPart, "kind" | "name">): string => (kind === "main" ? MAIN.label : kind === "on" ? `on ${name || "event"}` : name || "function");

/** The parts in the order of the script's own: main first. */
export function partsOf(script: Script): Part[] {
  const met = new Map<string, number>();
  return script.parts.map((part): Part => {
    const steps = countSteps(part);
    if (part.kind === "main") return { ...MAIN, steps };
    const kind = part.kind === "def" ? "function" : "event";
    const label = labelOf(part);
    const nth = (met.get(`${kind} ${label}`) ?? 0) + 1;
    met.set(`${kind} ${label}`, nth);
    return { id: `${kind} ${nth > 1 ? `${nth} ` : ""}${label}`, kind, label, line: lineAt(script, part.head?.from ?? part.lines.from), steps };
  });
}

/** The part of the script that a row of the sidebar means. */
export const partWith = (script: Script, id: string): ScriptPart | undefined => script.parts[partsOf(script).findIndex((part) => part.id === id)];

/** The other way round: the row of a part of the script. */
export const rowFor = (script: Script, id: string): Part => partsOf(script)[script.parts.findIndex((part) => part.id === id)] ?? MAIN;
