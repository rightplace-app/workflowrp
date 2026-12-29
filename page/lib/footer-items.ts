// What the open workflow says in RightPlace's footer. What asks for something
// comes first, and can be pressed; what only tells something stands behind it.
import { fixesOf } from "../canvas/layout/fixes.ts";
import { inPart, numbersOf } from "../canvas/model/names.ts";
import { problemCount } from "../canvas/model/problems.ts";
import type { Ctx } from "../canvas/model/sentence.ts";
import { notFinished, notSaved, whyNotSaved } from "../canvas/state/editor.ts";
import { markedIn, outsideWords } from "../canvas/state/outside.ts";
import { countChosen } from "../canvas/state/places.ts";
import type { EditorState } from "../canvas/state/types.ts";
import { failedStep, hasChanged } from "./run/marks.ts";
import type { Run } from "./run/types.ts";
import { CHANGED, footerWords, problemWords } from "./run/words.ts";
import type { FooterItem } from "./use-footer.ts";
import { whenWords } from "./when.ts";
import { rowFor } from "./workflow-parts.ts";

export type FooterAction = "retry" | "problem" | "unsaved" | "unfinished" | "changed" | "undo-elsewhere" | "fix" | "run" | "undo" | "rename";

/** RightPlace shows six at most, and cuts a text after 48 letters. The whole of it is in the title. */
const MOST = 6;
const LONGEST = 48;
const TITLE = 200;

const cut = (text: string, most: number): string => {
  const letters = [...text];
  return letters.length <= most ? text : `${letters.slice(0, most - 1).join("")}…`;
};
const item = (text: string, more: Omit<FooterItem, "text" | "id"> & { id?: FooterAction } = {}): FooterItem => ({
  ...more, text: cut(text, LONGEST), ...(text.length > LONGEST || more.title ? { title: cut(more.title ?? text, TITLE) } : {}),
});

/** The steps and functions with an amber line, in the order of the script. */
export const leftToDo = (ctx: Ctx): string[] => [...fixesOf(ctx).keys()];

/** The last run, in one item that leads to it. `isOwn`: it began in this editor, so its steps are known by their ids. */
export function runItem(run: Run, { script, part }: Pick<EditorState, "script" | "part">, isOwn: boolean, now: number): FooterItem {
  const step = failedStep(run, script, isOwn);
  const isChanged = hasChanged(run, script);
  // What went wrong in an earlier script asks for nothing any more.
  const isBad = run.problem !== null && !isChanged;
  const title = [run.problem ? problemWords(run.problem).text : "", isChanged ? CHANGED : ""].filter(Boolean).join(". ").replace("..", ".");
  return item(footerWords(run, now, step === null ? "" : `${numbersOf(script).get(step)} ${inPart(script, step, part)}`.trim()), {
    id: "run", ...(isBad ? { tone: "attention" as const, icon: "CircleX" } : {}), ...(title ? { title } : {}),
  });
}

/**
 * What somebody else did, and who: "An agent changed 2 steps, 10:43". It leads to those steps, one after the
 * other. `canUndo`: nothing was done since, so it can be taken back alone.
 */
function outsideItems({ elsewhere, script, notice }: EditorState, canUndo: boolean): FooterItem[] {
  if (!elsewhere) return [];
  const left = markedIn(elsewhere, script).length;
  const title = [
    `${outsideWords(elsewhere)}, ${whenWords(elsewhere.at)}.`,
    left > 0 && `Press to go to ${left === 1 ? "the step" : "the next step"} that you have not looked at yet.`,
    // RightPlace says that there was a change, and not whose.
    elsewhere.who !== "tab" && "It was written outside of this page: by an agent, a command or on another computer.",
  ].filter(Boolean).join(" ");
  // "Undo" beside other words means those.
  return [item(`${outsideWords(elsewhere)}, ${whenWords(elsewhere.at)}`, { ...(left > 0 ? { id: "changed" } : {}), title }), ...(canUndo && (!notice?.undo || notice.seen) ? [item("Undo", { id: "undo-elsewhere" })] : [])];
}

/** `failed`: why the workflow could not be saved, when it could not. `run`: what `runItem` made of the last run. `canUndoElsewhere`: the last thing done was a change by somebody else. */
export function footerItems(state: EditorState, ctx: Ctx, cursor: { line: number; column: number } | null, failed: string | null = null, run: FooterItem | null = null, canUndoElsewhere = false): FooterItem[] {
  const { script, chosen, notice } = state;
  const items: FooterItem[] = [];
  if (failed !== null) items.push(item(failed || "The workflow could not be saved", { tone: "attention", icon: "TriangleAlert" }), item("Try again", { id: "retry" }));
  const lock = script.problems.find((problem) => problem.locks);
  if (lock) items.push(item(`${problemCount(script)}, line ${lock.line}: the script cannot be read`, { id: "problem", tone: "attention", icon: "TriangleAlert", title: lock.text }));
  const unsaved = notSaved(state);
  if (unsaved) items.push(item(unsaved, { id: "unsaved", tone: "attention", icon: "TriangleAlert", title: whyNotSaved(state) }));
  const unfinished = notFinished(state);
  if (unfinished) items.push(item(unfinished, { id: "unfinished", tone: "attention", icon: "TriangleAlert" }));
  items.push(...outsideItems(state, canUndoElsewhere));
  const left = lock ? 0 : leftToDo(ctx).length;
  if (left > 0) items.push(item(left === 1 ? "1 step has something left to do" : `${left} steps have something left to do`, { id: "fix", tone: "attention", icon: "TriangleAlert" }));
  if (run) items.push(run);
  if (notice && !notice.seen) {
    items.push(item(notice.text));
    const more = notice.left?.to ? notice.left.steps.length : 0;
    if (more > 0) items.push(item(more === 1 ? "Change it in 1 more step" : `Change it in ${more} more steps`, { id: "rename" }));
    if (notice.undo) items.push(item("Undo", { id: "undo" }));
  }
  if (cursor) items.push(item(`Line ${cursor.line}, column ${cursor.column}`, { tone: "muted" }));
  // Nothing is counted while the script cannot be read: it would only be the steps that could.
  const steps = rowFor(script, state.part).steps ?? 0;
  const some = state.boxed ?? chosen;
  if (some.length > 1 || state.boxed?.length) items.push(item(some.length === 1 ? "1 step chosen" : `${countChosen(script, some)} steps chosen`, { tone: "muted" }));
  else if (!lock && steps > 0) items.push(item(steps === 1 ? "1 step" : `${steps} steps`, { tone: "muted" }));
  return items.slice(0, MOST);
}
