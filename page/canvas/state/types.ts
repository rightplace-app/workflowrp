/**
 * What the editor knows besides the script: what is chosen, what is folded, what is being typed.
 * One object for the canvas, the step list, the panel and the code, so they can never disagree.
 */
import type { Place, Script } from "../model/types.ts";
import type { Elsewhere } from "./outside.ts";

/** One value of one step. The key is that of `Slot.key`; `path` leads to a value inside a condition. */
export interface ValueAt {
  /** Also the id of an unfinished step, of a heading, or of a part. */
  step: string;
  /**
   * As `Field.key`: the keys of the slots, `name` (what "Set" sets, what a loop calls its item), `result`,
   * `<way index>:cond`, `<way index>:name:<index>`, `<way index>:result`. Besides:
   *
   * | Of | Keys |
   * |---|---|
   * | a step | `title`, `note`, `desc`; `tail` the comment at the end of its line; `code` its whole statement; `elseif` the condition of a way that is not there yet; `arg:<count>` one more value |
   * | a heading | `text` |
   * | a part | `name`, `note`, `param:<index>`, behind the last one a new one |
   */
  key: string;
  path?: number[];
}

/**
 * Where a value stood when a text was typed for it. Values change places, come in between and go away, so
 * its number alone does not say which one was meant. `waiting.ts` finds it again with this.
 */
export interface Stood {
  key: string;
  path?: number[];
  /** The whole value at the key, as the script wrote it. */
  text: string;
  /** What stood in the same row, itself included: all values of a call, the conditions of all ways, all names a function gets. */
  beside: string[];
  /** It was the empty place behind the last one of them. */
  last?: true;
}

/** Where it stands since the step was changed elsewhere. `guessed`: on the way here it was not certain which value it is. */
export interface StandsNow extends Stood { guessed?: true }

/** The value that is being typed. There is one at most, and the card and the panel both show it. */
export interface Typing {
  /** Follows the value when it gets another place in its step. */
  at: ValueAt;
  /** What stands in the field, not yet as the script writes it: a text without its quotes. */
  text: string;
  /** What stood there when it began, as written in the script; "" for an empty value. */
  was: string;
  /** The statement of the step when it began. It is compared before anything is written. */
  statement: string;
  /** Nothing was typed yet: the list shows everything, and leaving the field writes nothing. */
  fresh: boolean;
  /** Which row of the list Enter takes. */
  row: number;
  /** Somebody went to this row, and did not only find it marked. */
  picked?: boolean;
  /** Where the cursor stands. */
  where: "card" | "panel";
  /** The step was changed or removed elsewhere since: nothing is written until the person decides. */
  outside: "changed" | "gone" | null;
  /** The name whose parts (`.id`, `.status`) are shown in the list. */
  open: string | null;
  /** The same as that of the `Unsaved` it came from, or will become. */
  id?: string;
  /** Belongs to `statement`: where the value stood in it. */
  stood?: Stood;
  /** Only while the step says something else than `statement`. */
  now?: StandsNow;
}

/**
 * A value that was typed but cannot stand in the script. It stays in its field with the reason.
 *
 * When its step or its value was taken away elsewhere it has no field any more. It stays here all the same,
 * is counted, and `startTyping(at)` shows it with `outside: "gone"`, until somebody closes it there.
 */
export interface Unsaved {
  at: ValueAt;
  text: string;
  why: string;
  /** As in `Typing`: when the step says something else by the time one comes back, one is asked first. */
  was: string;
  statement: string;
  id?: string;
  stood?: Stood;
  now?: StandsNow;
  /** It is not certain that it belongs to this value. It is only written when somebody says so, not by leaving the field. */
  ask?: true;
}

/** A step that is not in the script yet, because a value it needs is still empty. */
export interface Unfinished {
  /** Used like the id of a step: chosen, shown in the panel, moved. */
  id: string;
  place: Place;
  /** Which step of the catalog it is. */
  entry: string;
  /** The values that are there, as the script writes them, by the key of their field. */
  values: Record<string, string>;
  result: string | null;
  /** The steps it will hold when it is finished: "Put into". Until then they stand in the script as they were. */
  around: string[];
}

/** The card in which a new step is being written. */
export interface Adding {
  place: Place;
  text: string;
  row: number;
  /** Why the workflow did not run while this stands here. It is said until something else is typed. */
  why?: string;
}

/** What was typed in that card when one went elsewhere. The card has it again when it is opened at this place. */
export interface Begun { place: Place; text: string }

/** What the footer says about the last thing done, with "Undo" when it can be taken back. */
export interface Notice {
  text: string;
  undo: boolean;
  /** A name was changed in one step only, and these steps still read the old one. `renameLeft()` changes them, too. */
  left?: { name: string; to: string | null; steps: string[] };
  /** One sees it where one has typed it, so only a screen reader says it. The footer keeps quiet. */
  seen?: boolean;
}

export interface EditorState {
  script: Script;
  /** The part that is shown. */
  part: string;
  /** Ids of steps, of unfinished steps, of a section, or of the part itself (its start card). In reading order. */
  chosen: string[];
  /** The one of them that was chosen last: the arrow keys go on from here. */
  cursor: string | null;
  /** The steps a box is being drawn over. They are chosen when it is let go. */
  boxed: readonly string[] | null;
  /** What the last "Undo" or "Redo" has changed: one wants to see it. Each time it is another object. */
  back: readonly string[] | null;
  /** Folded blocks and folded ways. */
  folds: ReadonlySet<string>;
  typing: Typing | null;
  unsaved: Unsaved[];
  unfinished: readonly Unfinished[];
  adding: Adding | null;
  begun: Begun[];
  /** A name that is looked for: every step that makes or reads it is marked. */
  finding: string | null;
  notice: Notice | null;
  /** What somebody else did to the workflow, until one has looked at it. */
  elsewhere: Elsewhere | null;
  /** What undo and redo would take back or do again, in words: "Value of Log changed". */
  undo: string | null;
  redo: string | null;
  panel: boolean;
  list: boolean;
  /** The workflow runs. Until it is over, or waits for an answer, nothing can be changed. */
  running: boolean;
}
