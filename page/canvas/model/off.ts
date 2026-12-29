/**
 * Whether a step is off, so that the workflow passes over it.
 *
 * `@disabled` above a step is how a script says it, but the program that runs workflows does not know this
 * mark yet and carries out the step like any other. "Off" on a step that runs would be a lie. So until the
 * program knows the mark no step is off here, and one that has it says that it runs (`problems.ts`). Then
 * `IS_KNOWN` becomes true: the card, the frame and the list still know how a step that is off looks.
 */
import type { Step } from "./types.ts";

const IS_KNOWN = false as boolean;

const isMarked = ({ marks }: Step): boolean => marks.some(({ name, args }) => name === "disabled" && !/^(false|no|off)\b/i.test(args.trim()));

export const isOff = (step: Step): boolean => IS_KNOWN && isMarked(step);
/** It should be off, and runs. */
export const runsThough = (step: Step): boolean => !IS_KNOWN && isMarked(step);
