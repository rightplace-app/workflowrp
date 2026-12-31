/**
 * What the layout gives to the canvas: boxes with everything already measured, lines, and gaps.
 * All positions of boxes, lines and gaps are in the canvas's own pixels at 100%, from the upper left
 * corner of the part. What stands inside a box counts from the corner of the box, inside its border of
 * one pixel: it is the `left` and `top` of an element that stands absolutely in the box.
 */
import type { Atom, Ctx } from "../model/sentence.ts";
import type { Place, Step, Way } from "../model/types.ts";
import type { Unfinished } from "../state/types.ts";

/** The width of a text in the page's font. Under `node --test` a simple stand-in is used. */
export type Measure = (text: string, bold: boolean) => number;

export interface LayoutInput {
  /** The script, the catalog and the name of the workflow: what `sentence()` needs. */
  ctx: Ctx;
  /** The id of the part that is shown. */
  part: string;
  measure: Measure;
  /** Folded blocks and folded ways. */
  folds?: ReadonlySet<string>;
  /** What is chosen says how often its result is used, and offers one more way. No size depends on it. */
  chosen?: readonly string[];
  unfinished?: readonly Unfinished[];
  /** Where a new step is being written. */
  adding?: { place: Place } | null;
  /** The amber line of a step, by its id. When it is not given, `fixesOf` in `fixes.ts` finds it. */
  fixes?: ReadonlyMap<string, string>;
}

/**
 * An atom of a sentence with its width; `full` when `s` had to be cut. A long atom of words comes as
 * one `Word` for each word. There are 4 pixels between two words, none before a `tight` one.
 */
export type Word = Atom & { w: number; full?: string; tight?: true };

/** One line of a sentence inside a box, 22 high; `x` and `y` from the box's corner. Two lines can have the same `y`. */
export interface TextLine { x: number; y: number; words: Word[]; quiet?: boolean }

/** Quiet text, 18 for each line. */
export interface QuietText { y: number; lines: string[]; full: string }

/** The amber line. */
export interface Fix { y: number; text: string }

interface Common {
  /** The step, unfinished step, way, section or part it stands for. A `foot` and a `more` have the id of their block, an `add` that of its list. So `kind` and `id` together are there once. */
  id: string;
  x: number; y: number; w: number; h: number;
  /** 0 for the part's own list; one more in every frame. */
  depth: number;
}

export interface CardBox extends Common {
  kind: "card";
  step: Step | null;
  icon: string;
  /** Round top: a start. Round bottom: the line ends here. Double edge: a function of this workflow. */
  shape: "step" | "start" | "end" | "own";
  state: "" | "unfinished" | "off" | "never";
  lines: TextLine[];
  /** Long text, at most two lines of it, 18 each, in a box from 40 to 12 before the right edge. */
  body: { y: number; h: number; lines: string[]; full: string } | null;
  note: QuietText | null;
  /**
   * Values that do not suit a sentence, one row each, 26 high. The value begins at 40 + `labelW`, 2 below `y`.
   * `full` when the label had to be cut. `to` makes the row a link to another part, `step` to the step in it.
   * A link can have an `icon` before its text.
   */
  rows: { y: number; label: string; full?: string; labelW: number; word: Word; to?: string; step?: string; icon?: string }[];
  /** "+4 lines", "+2 more": one line, 18 high. */
  more: { y: number; text: string } | null;
  /** The last line, 30 high. `used` only when the step is chosen: "used by 2 steps". A long name gives way to it. */
  result: { y: number; word: Word; used: string } | null;
  /** The amber line, 30 high: something is left to do. */
  fix: Fix | null;
}

/** Neighbouring "Set" steps on one card. Every row is a step of its own, 26 high. */
export interface SetBox extends Common {
  kind: "set";
  title: string;
  state: "" | "never";
  /** The name begins at 40, the value at 48 + `nameW`, both 2 below `y`. */
  rows: { id: string; step: Step; y: number; name: Word; nameW: number; value: Word; fix: string | null }[];
}

export interface FrameBox extends Common {
  kind: "frame";
  step: Step | null;
  icon: string;
  state: "" | "unfinished" | "off" | "never";
  /** How high the head is. */
  head: number;
  lines: TextLine[];
  /** The rails beside tests in brackets, inside the head. */
  rails: { x: number; y: number; h: number }[];
  note: QuietText | null;
  /** What is left to do in the head itself: one line, 22 high, from 40. */
  fix: Fix | null;
  /** "4 steps"; "" for an empty block. */
  count: string;
  /** Something inside is left to do. */
  sign: boolean;
}

/** A folded block, or a folded way: a card that says in words what is in it. The edges below it need 8 more, those of a way 5. */
export interface FoldedBox extends Common {
  kind: "folded";
  step: Step | null;
  way: Way | null;
  /** "" for a way. */
  icon: string;
  state: "" | "off" | "never";
  lines: TextLine[];
  rails: { x: number; y: number; h: number }[];
  /** What the person says it is for. While a block is folded, this is what tells one what is in it. */
  about: { y: number; lines: string[]; full: string } | null;
  words: { x: number; y: number; lines: string[]; full: string };
  fix: Fix | null;
  sign: boolean;
}

/** The label on the line of a way: "Then", "If $a is 1". */
export interface WayBox extends Common {
  kind: "way";
  step: Step | null;
  way: Way | null;
  lines: TextLine[];
  /** The rails beside tests in brackets. */
  rails: { x: number; y: number; h: number }[];
  /** All of its text, when it could not all be shown. */
  full?: string;
  folded: boolean;
  /** How wide the way below it is. */
  room: number;
  /** The comment above the line of this way, for the tooltip; "" when there is none. */
  note: string;
}

/** "Next $order" at the end of a loop. */
export interface FootBox extends Common { kind: "foot"; lines: TextLine[] }

/** `quiet`: "Never reached", which stands in no script. `full` when the text had to be cut. */
export interface SectionBox extends Common { kind: "section"; text: string; full?: string; quiet?: true }

/**
 * The dashed "+ Add a step": in an empty way, and under the last step of a part. In a block that is not
 * in the script yet, `place.list` is the id of the unfinished step: there is no list to add to until then.
 */
export interface AddBox extends Common { kind: "add"; place: Place; text: string }

/** The card in which a new step is being written. */
export interface WriteBox extends Common { kind: "write"; place: Place }

/** "+ Way", "+ Lane" beside the last way of the chosen block. `text` is "" when there is only room for the "+". */
export interface MoreBox extends Common { kind: "more"; step: Step; text: string }

export type Box = CardBox | SetBox | FrameBox | FoldedBox | WayBox | FootBox | SectionBox | AddBox | WriteBox | MoreBox;

export interface Line {
  d: string;
  /** The tip of an arrow pointing down. */
  arrow: { x: number; y: number } | null;
  /** `dash`: only if the first way fails. `bar`: all ways run. `soft`: a long way with nothing on it. */
  look: "line" | "dash" | "bar" | "soft" | "soft-dash";
  /** The part of the canvas it is in, to draw only what is in sight. */
  top: number; bottom: number;
  /** The gap whose "+" covers this arrow. */
  gap: number | null;
}

/**
 * A place between two things where a step can be added, dropped or pasted. `above` and `below` are the ids
 * of what stands there, `null` at the ends of a way. `row`: it is between two rows of a "Set" card, good for
 * dropping and pasting, but too narrow for a "+" that comes with the pointer.
 */
export interface Gap extends Place { x: number; y: number; w: number; h: number; above: string | null; below: string | null; row?: true }

export interface Layout {
  width: number;
  height: number;
  /** Frames before what stands in them. Otherwise in the order in which one reads. */
  boxes: Box[];
  lines: Line[];
  gaps: Gap[];
  /** The box of a step, a row's card included. `null` for a step in a folded block. */
  boxOf(id: string): Box | null;
}
