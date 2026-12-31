/** How wide the panel beside the steps is. The person pulls its edge; the canvas and what else is shown keep their room. */

export const PANEL = 360;
export const PANEL_LEAST = 280;
/** Wider than any screen shows it: a kept number that is larger is no width. */
export const PANEL_MOST = 4_000;

/** What the panel leaves to the others. The step list and the code have these widths at most and at least (`editor.css`). */
export const roomBeside = ({ list, both }: { list: boolean; both: boolean }): number => 280 + (list ? 286 : 0) + (both ? 360 : 0);

/** Where the edge comes to a halt. On a narrow page the panel keeps the width it always had. */
export function widthIn(wanted: number, work: number, beside: number): number {
  return Math.round(Math.min(Math.max(wanted, PANEL_LEAST), Math.max(PANEL, work - beside)));
}
