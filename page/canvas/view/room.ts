/** What of the editor has room beside the steps, for a page of a given width. What has none steps aside, and comes back. */

/** From these widths on something more fits: the list beside code and canvas, the panel beside them, and the list beside the panel. */
const LIST_WITH_BOTH = 912;
const PANEL_WITH_BOTH = 1040;
const ALL = 1100;

/** The largest of the widths above that is reached. It changes seldom, so the page is seldom drawn again while a window is made smaller. */
export const roomIn = (width: number): number => [ALL, PANEL_WITH_BOTH, LIST_WITH_BOTH].find((from) => width >= from) ?? 0;

export interface Wanted { list: boolean; panel: boolean; both: boolean }

/** Code and canvas side by side keep their least widths. Else the panel always has its place: in it a step is edited. */
export function fits(room: number, { list, panel, both }: Wanted): { list: boolean; panel: boolean } {
  const hasPanel = panel && (!both || room >= PANEL_WITH_BOTH);
  return { panel: hasPanel, list: list && (!hasPanel || room >= ALL) && (!both || room >= LIST_WITH_BOTH) };
}
