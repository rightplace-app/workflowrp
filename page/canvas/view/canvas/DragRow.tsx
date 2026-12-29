/** What is seen while a row of the step list is dragged: the row at the pointer, the bar between two rows, and the words that say it. */
import { useRef } from "react";
import { listsOf } from "../../model/read.ts";
import type { Atom, Ctx } from "../../model/sentence.ts";
import type { Unfinished } from "../../state/types.ts";
import { Icon } from "../Icon.tsx";
import { ROW, wordsOf } from "../list-rows.ts";
import type { ListRow } from "../list-rows.ts";
import { thingsOf, wordsFor } from "./drag.ts";
import { ROW_LEFT, STEP_IN } from "./drag-list.ts";
import type { RowPlace, RowPlaces } from "./drag-list.ts";
import type { Drag } from "./drag-run.ts";
import { Carried } from "./DragOver.tsx";
import { useDragged } from "./use-dragged.ts";

const WIDE = 220;
const one = (): number => 1;
/** The row hangs below the pointer and to its right: the bar is as thin as in the canvas, but rows are low, and what matters is where it begins. */
const BESIDE = { x: -12, y: -8 };

export function DragRow({ drag, rows, ctx, unfinished }: { drag: Drag<RowPlace>; rows: readonly ListRow[]; ctx: Ctx; unfinished: readonly Unfinished[] }) {
  const now = useDragged(drag);
  // The row keeps its words when somebody else changes the script in the same moment.
  const words = useRef<{ icon: string; atoms: Atom[] }>({ icon: "Layers", atoms: [] });
  if (!now) return null;
  const { load, place, copies } = now;
  const id = load.blocks[0] ?? load.steps[0] ?? load.drafts[0];
  const row = rows.find((row) => (row.kind === "step" || row.kind === "draft") && row.id === id);
  if (thingsOf(load) > 1) words.current = { icon: "Layers", atoms: [{ t: "b", s: `${load.count} steps` }] };
  else if (row && (row.kind === "step" || row.kind === "draft")) words.current = wordsOf(row, ctx);
  const { icon, atoms } = words.current;
  const said = place && listsOf(ctx.script).has(place.list) ? wordsFor(ctx, unfinished, load, place, copies) : null;
  return (
    <Carried drag={drag} grip={BESIDE} w={WIDE} h={ROW} zoom={one} said={said} className="wf-drag--list">
      <div className="wf-drag__row"><Icon name={icon} size={15} /><span>{atoms.map(({ t, s }, index) => {
        const gap = index === 0 || /^[,:)]/.test(s) || atoms[index - 1].s === "(" ? "" : " ";
        return <span key={index}>{gap}{t === "b" ? <b>{s}</b> : s}</span>;
      })}</span></div>
    </Carried>
  );
}

/** The bar begins where the icon of the step will stand, so one sees how deep it goes. The rows of the way it goes into light up. */
export function DropRow({ drag, places }: { drag: Drag<RowPlace>; places: RowPlaces }) {
  const place = useDragged(drag)?.place;
  if (!place) return null;
  const left = ROW_LEFT + place.depth * STEP_IN;
  const area = place.depth > 0 ? places.areas.get(place.list) : undefined;
  return (
    <>
      {area && area.to > area.from && <div className="wf-drop-way" style={{ left: left - 7, right: 4, top: area.from, height: area.to - area.from }} aria-hidden="true" />}
      <div className="wf-drop" style={{ left, right: 9, top: place.y - 1 }} aria-hidden="true" />
    </>
  );
}
