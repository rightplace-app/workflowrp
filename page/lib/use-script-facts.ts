import { useEffect, useState } from "react";
import { parse } from "./robinpath-language.js";
import { countSteps, MAIN, partsOf, type Part } from "./workflow-parts.js";

const READ_AFTER_MS = 150;

export interface ScriptFacts {
  /** The parts and steps of the last script that could be read. */
  parts: Part[];
  steps: number;
  /** Why the script as it is now cannot be read; "" when it can. */
  problem: string;
}

/** What the open script holds, read again a moment after it changes. `undefined` before the first read. */
export function useScriptFacts(script: string | undefined): ScriptFacts | undefined {
  const [facts, setFacts] = useState<ScriptFacts | undefined>(undefined);
  useEffect(() => {
    if (script === undefined) return;
    let live = true;
    const timer = setTimeout(() => {
      parse(script).then(
        (tree) => live && setFacts({ parts: partsOf(tree), steps: countSteps(tree), problem: "" }),
        (error) => live && setFacts((last) => ({ parts: last?.parts ?? [MAIN], steps: last?.steps ?? 0, problem: error instanceof Error ? error.message : String(error) })),
      );
    }, READ_AFTER_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [script]);
  return facts;
}
