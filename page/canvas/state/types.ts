/**
 * What the editor knows besides the script: what is chosen, what is folded, what is being typed.
 * One object for the canvas, the step list, the panel and the code, so they can never disagree.
 */
import type { Place, Script } from "../model/types.ts";

/** One value of one step. The key is that of `Slot.key`; `path` leads to a value inside a condition. */
export interface ValueAt {
  step: string;
  /** Also `name` (what "Set" sets, what a loop calls its item), `result`, `<way index>:cond`, `title`, `note`. */
  key: string;
  path?: number[];
}

/** The value that is being typed. There is one at most, and the card and the panel both show it. */
export interface Typing {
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
  /** Where the cursor stands. */
  where: "card" | "panel";
  /** The step was changed or removed elsewhere since: nothing is written until the person decides. */
  outside: "changed" | "gone" | null;
}

/** A value that was typed but cannot stand in the script. It stays in its field with the reason. */
export interface Unsaved { at: ValueAt; text: string; why: string }

/** A step that is not in the script yet, because a value it needs is still empty. */
export interface Unfinished {
  /** Used like the id of a step: chosen, shown in the panel, moved. */
  id: string;
  place: Place;
  /** Which step of the catalog it is. */
  entry: string;
  /** The values that are there, as the script writes them, by key. */
  values: Record<string, string>;
  result: string | null;
  /** The steps it will hold when it is finished: "Put into". Until then they stand in the script as they were. */
  around: string[];
}

/** The card in which a new step is being written. */
export interface Adding { place: Place; text: string; row: number }

/** What the footer says about the last thing done, with "Undo" when it can be taken back. */
export interface Notice { text: string; undo: boolean }

export interface EditorState {
  script: Script;
  /** The part that is shown. */
  part: string;
  /** Ids of steps, of unfinished steps, of a section, or of the part itself (its start card). In reading order. */
  chosen: string[];
  /** Folded blocks and folded ways. */
  folds: ReadonlySet<string>;
  typing: Typing | null;
  unsaved: Unsaved[];
  unfinished: Unfinished[];
  adding: Adding | null;
  /** A name that is looked for: every step that makes or reads it is marked. */
  finding: string | null;
  notice: Notice | null;
  /** What undo and redo would take back or do again, in words. */
  undo: string | null;
  redo: string | null;
  panel: boolean;
  list: boolean;
}
