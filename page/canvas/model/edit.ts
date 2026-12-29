/**
 * Every change the canvas can make to a script.
 *
 * Each function takes the script as it is now and gives an `Edit`: the new text, or one sentence that
 * says why nothing was changed. Nothing outside of what is changed is touched, not even a blank. Before
 * an edit is given back the new script is read and compared with the old one (`finish` in
 * `edit-base.ts`), so an edit that would change another step, or make the script unreadable, never
 * reaches the file.
 *
 * The ids of the steps in the new script come from `follow` in `identity.ts`.
 */
export type { Edit, Place, Splice } from "./types.ts";

/* Whole steps */
export { copyText, duplicate, insert, move, remove } from "./edit-lines.ts";
export { pasteOver } from "./edit-over.ts";

/* What stands above a step, and its line of code */
export { replaceStep, setDescription, setMark, setNote, setTail, setTitle, statementText, tailText } from "./edit-notes.ts";

/* Values and names of one step */
export { addValue, moveValue, plainLines, removeValue, setCondition, setName, setNamed, setResult, setValue, setWayName } from "./edit-values.ts";
export type { NamePlace } from "./edit-values.ts";

/* What a person types */
export { asName, asText, guess, mistakeIn, whyNot } from "./edit-text.ts";
export type { Guess, ValueKind } from "./edit-text.ts";

/* The text of a condition: strings in, a string or null out */
export { addGroup, addTest, childrenOf, moveTest, removeTest, replaceTest, setJoin } from "./edit-condition.ts";
export type { Join } from "./edit-condition.ts";

/* Blocks and their ways */
export { addWay, mendRepeat, moveWay, removeWay, unwrap, wrap } from "./edit-blocks.ts";
export type { NewWay, WrapKind, Wrapping } from "./edit-blocks.ts";
export { canMend, mendStep } from "./edit-mend.ts";
export { missingEnd } from "./mend.ts";
export type { MissingEnd } from "./mend.ts";

/* Headings, functions, events, and names in all steps */
export { addPart, addSection, intoFunction, purposeOf, removePart, removePurpose, removeSection, renamePart, setParams, setSection, usesOfPart } from "./edit-parts.ts";
export { inTheWay, renameName, renameReads, uses } from "./edit-names.ts";
export type { Use } from "./edit-names.ts";
