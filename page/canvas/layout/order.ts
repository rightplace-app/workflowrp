/**
 * What stands in a list on the canvas, one below the other: the steps of the script, those that are not
 * finished yet, the card in which a new one is being written, and the words "Never reached".
 *
 * Three things of a list have no card of their own there: a function and an event (they are rows of the
 * start card), and the first heading of the workflow (it is the note of the start card). A place beside
 * one of them is the same place on the canvas as the one behind it.
 */
import { isOff } from "../model/off.ts";
import type { Item, Part, Place, Section, Step } from "../model/types.ts";
import type { Unfinished } from "../state/types.ts";
import type { Layout } from "./types.ts";

export type Piece = {
  /** The step before it ends the line, so it is never reached. */
  never: boolean;
} & (
  | { kind: "step"; at: number; step: Step }
  /** Neighbouring "Set" steps that share a card; one alone is there too. `at` is the place before the first. */
  | { kind: "set"; at: number; steps: Step[] }
  | { kind: "section"; at: number; section: Section }
  /** `inside`: the steps that it will hold. They stand in the script as they were. */
  | { kind: "draft"; at: number; draft: Unfinished; inside: Run | null }
  | { kind: "write"; at: number }
  /** "Never reached", behind the step with this id. */
  | { kind: "stop"; after: string }
);

/** The pieces of a list, or of some neighbouring steps of it. */
export interface Run {
  list: string;
  pieces: Piece[];
  /** The place behind the last piece. */
  end: number;
  /** Only some steps of the list, in the frame of an unfinished block. The places before and behind them are outside of it. */
  part: boolean;
}

export interface Look {
  /** Items without a card of their own, by id. */
  hidden: ReadonlySet<string>;
  unfinished: readonly Unfinished[];
  adding: Place | null;
  /** Whether a "Set" step says no more than "Set $a to 1", so that it can be a row. */
  joins(step: Step): boolean;
}

const ends = new WeakMap<Step, boolean>();

/**
 * The step behind this one is never reached. Of the blocks only an "If" can say so, when each of its ways
 * ends and one of them is "Otherwise": the others may catch a `return`, and in doubt nothing is said.
 */
export function endsLine(step: Step): boolean {
  let known = ends.get(step);
  if (known === undefined) {
    const { kind, ways } = step;
    known = !isOff(step) && (kind === "return" || kind === "break" || kind === "continue" ||
      (kind === "if" && ways.at(-1)?.kind === "else" && ways.every((way) => way.list.items.some((item) => item.type === "step" && endsLine(item)))));
    ends.set(step, known);
  }
  return known;
}

/** The steps of this kind that can be reached. */
export function reachedIn({ items }: { items: readonly Item[] }, kind: Step["kind"]): Step[] {
  const found: Step[] = [];
  for (const item of items) {
    if (item.type !== "step") continue;
    if (item.kind === kind) found.push(item);
    for (const way of item.ways) found.push(...reachedIn(way.list, kind));
    if (endsLine(item)) break;
  }
  return found;
}

/** Items without a card of their own. */
export function hiddenIn(part: Part): Set<string> {
  const hidden = new Set<string>();
  const [first] = part.list.items;
  if (part.kind === "main" && first?.type === "section") hidden.add(first.id);
  return hidden;
}

interface Around { draft: Unfinished; from: number; to: number }

export function runOf(list: { id: string; items: readonly Item[] }, look: Look, never = false): Run {
  const { id, items } = list;
  const isHidden = (item: Item | undefined): boolean => item !== undefined && (item.type === "definition" || look.hidden.has(item.id));
  const inPlace = (place: Place) => {
    let at = Math.min(Math.max(place.at, 0), items.length);
    while (isHidden(items[at])) at++;
    return at;
  };
  const single = new Map<number, Unfinished[]>();
  const blocks: Around[] = [];
  for (const draft of look.unfinished.filter((one) => one.place.list === id).sort((a, b) => a.place.at - b.place.at)) {
    // The steps say where it stands. What stands between the first and the last of them is inside too.
    const held = draft.around.length === 0 ? [] : items.flatMap((item, index) => (draft.around.includes(item.id) ? [index] : []));
    if (held.length > 0) blocks.push({ draft, from: held[0], to: held[held.length - 1] + 1 });
    else {
      const at = inPlace(draft.place);
      single.set(at, [...(single.get(at) ?? []), draft]);
    }
  }
  const write = look.adding?.list === id ? inPlace(look.adding) : -1;

  const fill = (from: number, to: number, around: Around[], part: boolean): Run => {
    const pieces: Piece[] = [];
    let at = from;
    for (;;) {
      if (!part || (at > from && at < to)) {
        const drafts = single.get(at) ?? [];
        const above = write === at ? drafts.findIndex((draft) => draft.id === look.adding?.before) : -1;
        drafts.forEach((draft, index) => {
          if (index === above) pieces.push({ kind: "write", never, at });
          pieces.push({ kind: "draft", never, at, draft, inside: null });
        });
        if (write === at && above < 0) pieces.push({ kind: "write", never, at });
      }
      if (at >= to) break;
      let outer: Around | null = null;
      for (const one of around) if (one.from <= at && at < one.to && (!outer || one.to >= outer.to)) outer = one;
      if (outer) {
        const last = Math.min(outer.to, to);
        const rest = around.filter((one) => one !== outer);
        const within = rest.filter((one) => one.from >= at && one.to <= last);
        pieces.push({ kind: "draft", never, at, draft: outer.draft, inside: fill(at, last, within, true) });
        around = rest.filter((one) => !within.includes(one));
        at = last;
        continue;
      }
      const item = items[at];
      const before = pieces.at(-1);
      if (isHidden(item)) {
        at++;
        continue;
      }
      if (item.type === "section") {
        pieces.push({ kind: "section", never, at, section: item });
      } else if (item.type === "step") {
        if (item.kind !== "set" || !look.joins(item)) pieces.push({ kind: "step", never, at, step: item });
        else if (before?.kind === "set" && before.at + before.steps.length === at) before.steps.push(item);
        else pieces.push({ kind: "set", never, at, steps: [item] });
      }
      at++;
    }
    return { list: id, pieces: never ? pieces : withStop(pieces), end: to, part };
  };
  return fill(0, items.length, blocks, false);
}

/** Marks what stands behind a `return`, and says it once. */
function withStop(pieces: Piece[]): Piece[] {
  const stop = pieces.findIndex((piece) => piece.kind === "step" && endsLine(piece.step));
  if (stop < 0 || stop === pieces.length - 1) return pieces;
  const after = pieces.slice(stop + 1).map((piece): Piece => ({ ...piece, never: true }));
  const ended = pieces[stop] as Extract<Piece, { kind: "step" }>;
  // A heading alone is not something that could be reached.
  const said: Piece[] = after.every((piece) => piece.kind === "section") ? [] : [{ kind: "stop", never: true, after: ended.step.id }];
  return [...pieces.slice(0, stop + 1), ...said, ...after];
}

/** Whether the line has ended somewhere in these pieces. */
export const isEnded = ({ pieces }: Run): boolean => pieces.some((piece) => piece.kind === "step" && endsLine(piece.step));

/* ------------------------------------------------------------------ reading */

/**
 * The ids one goes through with the arrow keys: the start card (the id of the part), then every step that
 * is in sight, the unfinished ones at their places. From the layout, or from the part when there is none.
 */
export function readingOrder(from: Layout | Part, folds: ReadonlySet<string> = new Set(), unfinished: readonly Unfinished[] = []): string[] {
  if ("boxes" in from) {
    return from.boxes.flatMap((box) => {
      if (box.kind === "set") return box.rows.map((row) => row.id);
      return box.kind === "card" || box.kind === "frame" || (box.kind === "folded" && !box.way) ? [box.id] : [];
    });
  }
  const look: Look = { hidden: new Set(), unfinished, adding: null, joins: () => false };
  const order = [from.id];
  const go = ({ pieces }: Run): void => {
    for (const piece of pieces) {
      if (piece.kind === "draft") {
        order.push(piece.draft.id);
        go(piece.inside ?? runOf({ id: piece.draft.id, items: [] }, look));
      }
      if (piece.kind !== "step") continue;
      const { step } = piece;
      order.push(step.id);
      if (folds.has(step.id)) continue;
      for (const way of step.ways) if (step.ways.length === 1 || !folds.has(way.id)) go(runOf(way.list, look));
    }
  };
  go(runOf(from.list, look));
  return order;
}
