// Where a person left each part of a workflow: the panning and zoom of its
// canvas, and which blocks are open on their own. One row of Applet State holds
// them for all workflows of the Resource, because a row can be written but not
// deleted: what is closed or gone is taken out of the row.
import type { Part } from "./workflow-parts.js";

export interface CanvasView { x: number; y: number; zoom: number }
/** What is kept of one workflow. `views` is by the part's key. */
export interface Kept { views: Record<string, CanvasView>; blocks: Part[] }
export type AllKept = Record<string, Kept>;

type Change = (all: AllKept) => AllKept;

/** The host's Applet State, as far as this needs it. */
export interface StateRow {
  read(): Promise<{ value: string | null; replace(value: string): Promise<boolean> }>;
}

const isNamed = ({ kind }: Pick<Part, "kind">) => kind === "function" || kind === "event";

/**
 * A part's key. A function or an event is known by its name, which stays when
 * steps above it come or go; a block only has its place in the script. `nth`
 * tells parts of one name apart, from 0: the second is `event 2 on saved`.
 */
export const keyOf = (part: Pick<Part, "id" | "kind" | "label">, nth = 0): string => (isNamed(part) ? `${part.kind} ${nth > 0 ? `${nth + 1} ` : ""}${part.label}` : part.id);

const isView = (value: unknown): value is CanvasView => typeof value === "object" && value !== null && ["x", "y", "zoom"].every((name) => Number.isFinite((value as Record<string, unknown>)[name]));

/** Reads a stored row; what does not have the right form is left out. */
export function readKept(text: string | null): AllKept {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "{}");
  } catch {
    return {};
  }
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  const all: AllKept = {};
  for (const [workflow, kept] of Object.entries(stored as Record<string, Partial<Kept> | null>)) {
    const views = Object.fromEntries(Object.entries(kept?.views ?? {}).filter(([, view]) => isView(view)));
    const blocks = Array.isArray(kept?.blocks) ? kept.blocks.filter((block) => typeof block?.id === "string" && typeof block.label === "string") : [];
    all[workflow] = { views, blocks };
  }
  return tidy(all);
}

/** A workflow of which nothing is kept is not in the row. */
const tidy = (all: AllKept): AllKept => Object.fromEntries(Object.entries(all).filter(([, { views, blocks }]) => Object.keys(views).length > 0 || blocks.length > 0));

const changed = (all: AllKept, workflow: string, change: (kept: Kept) => Kept): AllKept => tidy({ ...all, [workflow]: change(all[workflow] ?? { views: {}, blocks: [] }) });
const without = (views: Kept["views"], drop: (key: string) => boolean) => Object.fromEntries(Object.entries(views).filter(([key]) => !drop(key)));

export const setView = (workflow: string, key: string, view: CanvasView | null): Change => (all) =>
  changed(all, workflow, ({ views, blocks }) => ({ blocks, views: view ? { ...views, [key]: view } : without(views, (other) => other === key) }));

/** The blocks that are open now; the view of one that was closed goes with it. */
export const setBlocks = (workflow: string, open: Part[]): Change => (all) =>
  changed(all, workflow, ({ views, blocks }) => {
    const closed = new Set(blocks.map(({ id }) => id).filter((id) => !open.some((block) => block.id === id)));
    return { views: without(views, (key) => closed.has(key)), blocks: open };
  });

/** The names of the functions and events, and their keys. */
const named = (parts: Part[]) => {
  const own = parts.filter(isNamed);
  const names = own.map((part) => keyOf(part));
  return { names, keys: own.map((part, at) => keyOf(part, names.slice(0, at).filter((name) => name === names[at]).length)) };
};

/**
 * The functions and events the script has now. The view of one that is gone
 * goes with it. One that only got another name, which is typed letter by
 * letter, keeps its view: `before` is what the script had the last time.
 */
export const setParts = (workflow: string, now: Part[], before: Part[] = []): Change => (all) => {
  const was = named(before);
  const is = named(now);
  const renamed = was.names.length === is.names.length && was.names.filter((name, at) => name !== is.names[at]).length === 1;
  return changed(all, workflow, ({ views, blocks }) => {
    const next = { ...views };
    // A new name can change the numbers of the others too, so every view moves with its part.
    // The page in a second tab may have written that already: then the new key has its view.
    const written = is.keys.some((key) => next[key] && !was.keys.includes(key));
    if (renamed && !written) is.keys.forEach((key, at) => (next[key] = views[was.keys[at]]));
    return { blocks, views: without(next, (key) => !next[key] || (/^(function|event) /.test(key) && !is.keys.includes(key))) };
  });
};

/** The workflows there are now; what was kept of the others goes. */
export const setWorkflows = (ids: ReadonlySet<string>): Change => (all) => (Object.keys(all).every((id) => ids.has(id)) ? all : Object.fromEntries(Object.entries(all).filter(([id]) => ids.has(id))));

const WRITE_AFTER_MS = 200;
const TRIES = 5;

/**
 * The row, held in memory for the page. A change is applied here at once and
 * to the stored row a moment later, as a change and not as the whole row: the
 * same workflows can be open in a second tab.
 */
export class CanvasViews {
  private all: AllKept = {};
  private waiting: Change[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();
  private readonly row: StateRow;

  constructor(row: StateRow) {
    this.row = row;
  }

  async load(): Promise<void> {
    this.all = readKept((await this.row.read()).value);
  }

  of(workflow: string): Kept | undefined {
    return this.all[workflow];
  }

  /** `stored`: also when nothing changes here, because a second tab may have kept more. */
  change(change: Change, { stored = false } = {}): void {
    const next = change(this.all);
    if (!stored && JSON.stringify(next) === JSON.stringify(this.all)) return;
    this.all = next;
    this.waiting.push(change);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), WRITE_AFTER_MS);
  }

  /** Writes what is waiting. A failed write is tried again with the next change. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.writing = this.writing.then(() => this.write()).catch((error) => console.warn("[workflow] the views were not kept:", error));
    return this.writing;
  }

  private async write(): Promise<void> {
    for (let left = TRIES; left > 0 && this.waiting.length > 0; left--) {
      const mine = [...this.waiting];
      const { value, replace } = await this.row.read();
      const next = mine.reduce((all, change) => change(all), readKept(value));
      const text = JSON.stringify(next);
      if (text !== (value ?? "{}") && !(await replace(text))) continue;
      this.waiting = this.waiting.slice(mine.length);
      this.all = this.waiting.reduce((all, change) => change(all), next);
    }
  }
}
