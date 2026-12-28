// What a script is made of, for the left sidebar and the footer: the main
// steps, and each function and event handler, which the editor shows on its own.
export interface Part {
  /** "main", or the step's place in the script (`root-2`), as the editor names its tabs. */
  id: string;
  kind: "main" | "function" | "event" | "block";
  label: string;
  /** The step's type, for a block's icon. */
  type?: string;
  /** The first line in the script, from 1. */
  line?: number;
  /** How many steps are in it, for a function or an event. */
  steps?: number;
}

export const MAIN: Part = { id: "main", kind: "main", label: "main", line: 1 };

export const functionLabel = (name?: string): string => name || "function";
export const eventLabel = (name?: string): string => `on ${name || "event"}`;

interface Step {
  type?: string;
  name?: string;
  eventName?: string;
  codePos?: { startRow: number };
  body?: Step[];
  thenBranch?: Step[];
  elseBranch?: Step[];
  elseifBranches?: { body?: Step[] }[];
  blocks?: Step[];
}

export function partsOf(tree: unknown[]): Part[] {
  const own = (tree as Step[]).flatMap((step, index): Part[] => {
    const at = { id: `root-${index}`, line: (step.codePos?.startRow ?? 0) + 1, steps: countSteps(step.body ?? []) };
    if (step.type === "define") return [{ ...at, kind: "function", label: functionLabel(step.name) }];
    if (step.type === "onBlock") return [{ ...at, kind: "event", label: eventLabel(step.eventName) }];
    return [];
  });
  return [MAIN, ...own];
}

/** Every step, the ones inside other steps too. */
export function countSteps(tree: unknown[]): number {
  const count = (steps: Step[] | undefined): number =>
    (steps ?? []).reduce((sum, step) => sum + (step.type === "comment" ? 0 : 1) + inside(step), 0);
  const inside = (step: Step) =>
    count(step.body) + count(step.thenBranch) + count(step.elseBranch) + count(step.blocks) + (step.elseifBranches ?? []).reduce((sum, branch) => sum + count(branch.body), 0);
  return count(tree as Step[]);
}

/** The line a syntax message names, when it names one. */
export const lineOf = (problem: string): number | undefined => {
  const found = /\bline (\d+)/.exec(problem);
  return found ? Number(found[1]) : undefined;
};
