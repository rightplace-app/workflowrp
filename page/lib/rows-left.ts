/** What stands in the place of a workflow: `run:<id>` is a saved run. */
export type Shown = "approvals" | "agents" | `run:${string}` | null;

export interface RowsLeft {
  /** The ids of the workflows whose parts are shown. */
  expanded: string[];
  shown: Shown;
  /** The sections of the sidebar that are folded. */
  folded: string[];
  /** The last link to a line that was followed. A tab keeps its address, and a page that is loaded again does not go there once more. */
  followed?: string;
  /** Something was kept: then an open workflow that was closed in the sidebar stays closed. */
  isKept: boolean;
}

export function readRowsLeft(stored: unknown): RowsLeft {
  const isKept = typeof stored === "object" && stored !== null && Array.isArray((stored as RowsLeft).expanded);
  if (!isKept) return { expanded: [], shown: null, folded: [], isKept };
  const { expanded, shown, folded, followed } = stored as { expanded: unknown[]; shown: unknown; folded?: unknown; followed?: unknown };
  const texts = (list: unknown): string[] => (Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []);
  return { expanded: texts(expanded), folded: texts(folded), ...(typeof followed === "string" ? { followed } : {}), shown: shown === "approvals" || shown === "agents" || (typeof shown === "string" && /^run:[\w-]+$/.test(shown) && shown !== "run:new") ? (shown as Shown) : null, isKept };
}
