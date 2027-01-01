// What a person left behind in a workflow: where the canvas of each part was
// moved to, which blocks were folded, and the steps and values that are not
// finished. One row of Applet State holds it for all workflows of the Resource,
// because a row can be written but not deleted: what is gone is taken out of it.
import type { Kept as EditorKept } from "../canvas/state/kept.ts";
import { KINDS, type RunValue } from "./saved-runs.ts";
import type { Part } from "./workflow-parts.ts";

export interface CanvasView { x: number; y: number; zoom: number }
/** What was open when the person left a workflow. */
export interface WorkflowPlace {
  mode?: "edit" | "both" | "code";
  /** The id of the row of the part that is shown. */
  part?: string;
  /** The run stood in the place of the panel, and in the whole editor. */
  run?: boolean;
  full?: boolean;
  /** The agents did. */
  agents?: boolean;
  /** What was filled in for the last run, when the workflow asks for values. */
  values?: readonly RunValue[];
}
const FLAGS = ["run", "full", "agents"] as const;
/** What is kept of one workflow. `views` is by the part's id. */
export interface Kept {
  views: Record<string, CanvasView>;
  place?: WorkflowPlace;
  /** What `editor.kept()` gave. It checks itself when it is read again. */
  editor?: EditorKept;
}
export type AllKept = Record<string, Kept>;

/**
 * Which canvas the numbers belong to. The rows of the editor before this one
 * have no number: another picture stood at their places, and it kept blocks
 * that were opened on their own. They are read as if nothing had been kept.
 */
const PICTURE = 2;

type Change = (all: AllKept) => AllKept;

/** The host's Applet State, as far as this needs it. */
export interface StateRow {
  read(): Promise<{ value: string | null; replace(value: string): Promise<boolean> }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isView = (value: unknown): value is CanvasView => isRecord(value) && ["x", "y", "zoom"].every((name) => Number.isFinite(value[name]));
const isKept = (value: unknown): value is EditorKept => isRecord(value) && ["folds", "unfinished", "unsaved"].every((name) => Array.isArray(value[name]));
const isEmpty = ({ folds, unfinished, unsaved, begun = [], chosen = [] }: EditorKept): boolean => folds.length + unfinished.length + unsaved.length + begun.length + chosen.length === 0;
/** Without what is as it is by itself. */
function placeIn(value: unknown): WorkflowPlace | null {
  if (!isRecord(value)) return null;
  const place: WorkflowPlace = {
    ...(value.mode === "edit" || value.mode === "both" || value.mode === "code" ? { mode: value.mode } : {}),
    ...(typeof value.part === "string" && value.part !== "" ? { part: value.part } : {}),
    ...(Array.isArray(value.values) && value.values.length > 0 && value.values.every((one) => isRecord(one) && typeof one.name === "string" && KINDS.some(({ kind }) => kind === one.kind) && "value" in one) ? { values: value.values as RunValue[] } : {}),
    ...Object.fromEntries(FLAGS.flatMap((flag) => (value[flag] === true ? [[flag, true]] : []))),
  };
  return Object.keys(place).length > 0 ? place : null;
}

/** Reads a stored row; what does not have the right form is left out. */
export function readKept(text: string | null): AllKept {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "{}");
  } catch {
    return {};
  }
  if (!isRecord(stored)) return {};
  const all: AllKept = {};
  for (const [workflow, kept] of Object.entries(stored)) {
    if (!isRecord(kept) || kept.picture !== PICTURE) continue;
    const views = Object.fromEntries(Object.entries(isRecord(kept.views) ? kept.views : {}).filter((entry): entry is [string, CanvasView] => isView(entry[1])));
    const place = placeIn(kept.place);
    all[workflow] = { views, ...(place ? { place } : {}), ...(isKept(kept.editor) ? { editor: kept.editor } : {}) };
  }
  return tidy(all);
}

export const writeKept = (all: AllKept): string => JSON.stringify(Object.fromEntries(Object.entries(all).map(([workflow, kept]) => [workflow, { picture: PICTURE, ...kept }])));

/** A workflow of which nothing is kept is not in the row. */
const tidy = (all: AllKept): AllKept => Object.fromEntries(Object.entries(all).filter(([, { views, place, editor }]) => Object.keys(views).length > 0 || place !== undefined || editor !== undefined));

const changed = (all: AllKept, workflow: string, change: (kept: Kept) => Kept): AllKept => tidy({ ...all, [workflow]: change(all[workflow] ?? { views: {} }) });
const without = (views: Kept["views"], drop: (id: string) => boolean) => Object.fromEntries(Object.entries(views).filter(([id]) => !drop(id)));

export const setView = (workflow: string, part: string, view: CanvasView | null): Change => (all) =>
  changed(all, workflow, (kept) => ({ ...kept, views: view ? { ...kept.views, [part]: view } : without(kept.views, (other) => other === part) }));

export const setEditor = (workflow: string, editor: EditorKept): Change => (all) =>
  changed(all, workflow, ({ editor: _, ...kept }) => ({ ...kept, ...(isEmpty(editor) ? {} : { editor }) }));

export const setPlace = (workflow: string, change: WorkflowPlace): Change => (all) =>
  changed(all, workflow, ({ place: before, ...kept }) => {
    const place = placeIn({ ...before, ...change });
    return { ...kept, ...(place ? { place } : {}) };
  });

const isNamed = ({ kind }: Part) => kind !== "main";
/** Without the number that tells two of one name apart. */
const nameOf = ({ kind, label }: Part): string => `${kind} ${label}`;

/**
 * The functions and events the script has now. The view of one that is gone
 * goes with it. One that only got another name, which is typed letter by
 * letter, keeps its view: `before` is what the script had the last time.
 */
export const setParts = (workflow: string, now: readonly Part[], before: readonly Part[] = []): Change => (all) => {
  const [was, is] = [before.filter(isNamed), now.filter(isNamed)];
  const renamed = was.length === is.length && was.filter((part, at) => nameOf(part) !== nameOf(is[at])).length === 1;
  return changed(all, workflow, (kept) => {
    const next = { ...kept.views };
    // A new name can change the numbers of the others too, so every view moves with its part.
    // The page in a second tab may have written that already: then the new id has its view.
    const written = is.some(({ id }) => next[id] && !was.some((part) => part.id === id));
    if (renamed && !written) is.forEach(({ id }, at) => (next[id] = kept.views[was[at].id]));
    return { ...kept, views: without(next, (id) => !next[id] || (/^(function|event) /.test(id) && !is.some((part) => part.id === id))) };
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
      const text = writeKept(next);
      if (text !== (value ?? "{}") && !(await replace(text))) continue;
      this.waiting = this.waiting.slice(mine.length);
      this.all = this.waiting.reduce((all, change) => change(all), next);
    }
  }
}
