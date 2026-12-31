export interface RowsLeft {
  /** The ids of the workflows whose parts are shown. */
  expanded: string[];
  shown: "approvals" | "agents" | null;
  /** Something was kept: then an open workflow that was closed in the sidebar stays closed. */
  isKept: boolean;
}

export function readRowsLeft(stored: unknown): RowsLeft {
  const isKept = typeof stored === "object" && stored !== null && Array.isArray((stored as RowsLeft).expanded);
  if (!isKept) return { expanded: [], shown: null, isKept };
  const { expanded, shown } = stored as { expanded: unknown[]; shown: unknown };
  return { expanded: expanded.filter((id): id is string => typeof id === "string"), shown: shown === "approvals" || shown === "agents" ? shown : null, isKept };
}
