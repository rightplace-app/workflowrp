/** The lines between the cards, the headings, and the places where a step can be added. */
import { memo } from "react";
import type { AddBox, Gap as GapPlace, Line, SectionBox } from "../../layout/types.ts";
import { Icon } from "../Icon.tsx";
import { useDesk } from "./context.ts";
import { classes, isSameItem, itemOf } from "./item.ts";
import { placeOf } from "./places.ts";

/** An arrow with its "+" is drawn by its place: the head of the arrow makes room for the "+". */
export const LinesBetween = memo(function LinesBetween({ lines }: { lines: readonly Line[] }) {
  return (
    <svg className="wf-lines" width="1" height="1" aria-hidden="true">
      {lines.map((line) => <path key={line.d} className={classes("wf-lines__line", line.look !== "line" && `wf-lines__line--${line.look}`)} d={line.d} />)}
      {lines.map((line) => line.arrow && line.gap === null && <path key={`tip ${line.d}`} className="wf-lines__arrow" d={tipAt(line.arrow.x, line.arrow.y)} />)}
    </svg>
  );
}, isSameItem);

const tipAt = (x: number, y: number): string => `M${x - 4} ${y - 6}h8l-4 6z`;

export interface GapProps {
  gap: GapPlace;
  /** The tip of the arrow that ends in it. */
  arrow: { x: number; y: number } | null;
  /** A step can be added here. */
  open: boolean;
  /** Beside the chosen step the "+" is always there. */
  near: boolean;
}

/** A place between two steps. The "+" comes with the pointer. */
export const Gap = memo(function Gap({ gap, arrow, open, near }: GapProps) {
  const { editor } = useDesk();
  return (
    <div className={classes("wf-gap", open && "wf-gap--open", open && near && "wf-gap--near")} style={{ left: gap.x, top: gap.y, width: gap.w, height: gap.h }}>
      {arrow && <svg className="wf-gap__arrow" width="1" height="1" aria-hidden="true"><path className="wf-lines__arrow" d={tipAt(arrow.x - gap.x, arrow.y - gap.y)} /></svg>}
      {open && (
        <button type="button" className="wf-plus" style={{ left: gap.w / 2 - 16, top: gap.h / 2 - 14 }} tabIndex={-1} data-own title="Add a step here" aria-label="Add a step here" onClick={() => editor.openAdd(placeOf(gap))}>
          <span className="wf-plus__ring"><Icon name="Plus" size={14} /></span>
        </button>
      )}
    </div>
  );
}, isSameItem);

/** The dashed "+ Add a step": in an empty way, and under the last step. */
export const Add = memo(function Add({ box }: { box: AddBox }) {
  const { editor } = useDesk();
  return (
    <button type="button" className="wf-add" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} tabIndex={-1} data-own onClick={() => editor.openAdd(box.place)}>
      <Icon name="Plus" />{box.text}
    </button>
  );
}, isSameItem);

/** A heading in the script. "Never reached" looks like one, but stands in no script and can not be chosen. */
export const Section = memo(function Section({ box, chosen, aloud }: { box: SectionBox; chosen: boolean; aloud: string }) {
  const place = { left: box.x - 6, top: box.y, width: box.w + 12 };
  if (box.quiet) return <div className="wf-section wf-section--quiet" style={place}>{box.text}</div>;
  return (
    <div className={classes("wf-section", chosen && "wf-section--chosen")} style={place} title={box.full} {...itemOf(box.id, { chosen, label: box.full ?? box.text, aloud, depth: box.depth })} data-rp-type="workflow.section">
      {box.text}
    </div>
  );
}, isSameItem);
