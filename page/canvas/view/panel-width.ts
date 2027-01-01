/** How wide the step list and the panel are. The person pulls their edges; the canvas and what else is shown keep their room. */

export const PANEL = { usual: 360, least: 280 };
export const LIST = { usual: 260, least: 180 };
/** What came of a saved run, beside its history. */
export const OUTCOME = { usual: 420, least: 260 };
export const HISTORY_LEAST = 240;
/** Wider than any screen shows it: a kept number that is larger is no width. */
export const MOST = 4_000;
/** The canvas, or the code in its place, has at least this. */
const WORK = 280;
/** Beside the canvas the code has at least this (`editor.css`). */
const CODE = 360;

export interface Beside { list: number; panel: number; both: boolean }

/** What the panel leaves to the others. */
export const besidePanel = ({ list, both }: Beside): number => WORK + list + (both ? CODE : 0);
/** What the step list leaves to them. The panel can be made as narrow as it usually is for it. */
export const besideList = ({ panel, both }: Beside): number => WORK + Math.min(panel, PANEL.usual) + (both ? CODE : 0);

/** Where an edge comes to a halt. On a narrow page each keeps the width it always had. */
export function widthIn(wanted: number, work: number, beside: number, { usual, least }: { usual: number; least: number }): number {
  return Math.round(Math.min(Math.max(wanted, least), Math.max(usual, work - beside)));
}

export const isWidth = (value: unknown, { least }: { least: number }): value is number => typeof value === "number" && value >= least && value <= MOST;
