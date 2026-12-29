/**
 * The values of a call or an event as they stand in the script, each with the `url=` in front of it.
 */
import { textOf } from "./read.ts";
import { plainTokens } from "./tokens.ts";
import type { Script, Span, Step } from "./types.ts";

export interface Arg {
  key: string;
  /** `url=` as it is written, or "". */
  lead: string;
  text: string;
  /** With `url=`. */
  from: number;
  to: number;
}

export const isArg = (key: string): boolean => /^(?:arg|named):/.test(key);
export const takesArgs = (step: Step): boolean => step.kind === "call" || step.kind === "emit";
/** Behind what the values follow: the name of the call, or of the event. */
export const argsFrom = (step: Step): number => (step.kind === "emit" ? step.slots[0].span.to : step.word.to);

/** The values of a call or an event, each with the `url=` in front of it. */
export function argsOf(script: Script, step: Step): Arg[] {
  let last = argsFrom(step);
  return step.slots.filter((slot) => isArg(slot.key)).map(({ key, span }) => {
    const lead = key.startsWith("named:") ? (/\$?\w+\s*=\s*$/.exec(script.text.slice(last, span.from))?.[0] ?? "") : "";
    last = span.to;
    return { key, lead, text: textOf(script, span), from: span.from - lead.length, to: span.to };
  });
}

/** The brackets of `math.add( … )`. */
export function bracketsOf(script: Script, step: Step): Span | null {
  if (step.form !== "brackets") return null;
  const tokens = plainTokens(script.text, step.word.to, step.head.to);
  const open = tokens?.[0];
  return tokens && open && open.mate > 0 ? { from: open.from, to: tokens[open.mate].to } : null;
}

export const argsTo = (script: Script, step: Step): number => bracketsOf(script, step)?.to ?? argsOf(script, step).at(-1)?.to ?? argsFrom(step);
