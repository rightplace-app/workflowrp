/** Neighbouring "Set" steps on one card. Every row is a step of its own: chosen, moved and deleted alone. */
import { memo } from "react";
import type { SetBox } from "../../layout/types.ts";
import { Icon } from "../Icon.tsx";
import { Dots } from "./Card.tsx";
import { useTyping } from "./context.ts";
import { classes, isSameItem, itemOf } from "./item.ts";
import type { Failure } from "./item.ts";
import type { Marked } from "./marks.ts";
import { Bad, Changed } from "./Signs.tsx";
import { useSpot, WordView } from "./Words.tsx";

export interface SetProps {
  box: SetBox;
  /** One for each row, in the same order. */
  rows: ({ chosen: boolean; alone: boolean; marked: Marked; ghost?: boolean; label: string; aloud: string } & Failure)[];
}

export const SetCard = memo(function SetCard({ box, rows }: SetProps) {
  const typing = useTyping(box.rows.map((row) => row.id));
  const { body: _, ...typed } = useSpot(box, typing);
  return (
    <div className={classes("wf-card wf-set", box.state && `wf-card--${box.state}`, rows.some((row) => row.failed && !row.chosen) && "wf-card--failed")} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} role="none">
      <div className="wf-card__icon"><Icon name="Variable" size={14} /></div>
      <div className="wf-line" style={{ left: 40, top: 7 }} aria-hidden="true"><span className="wf-word wf-word--bold">{box.title}</span></div>
      {box.rows.map((row, index) => {
        const { chosen, alone, marked, ghost, label, aloud, failed, news, unsaved } = rows[index];
        const here = typing?.at.step === row.id ? typing : null;
        const of = here ? { open: alone, marked, ...typed } : { open: alone, marked, typing: null, spot: null, typed: typed.typed };
        return (
          <div key={row.id} className={classes("wf-set__row", chosen && "wf-set__row--chosen", (failed || unsaved || news) && !here && "wf-set__row--failed", news && !here && "wf-set__row--changed", ghost && "wf-set__row--ghost")} style={{ top: row.y }} {...itemOf(row.id, { chosen, label, aloud, depth: box.depth, marked })}>
            <span className="wf-card__value" style={{ left: 40 }}><WordView word={row.name} of={of} /></span>
            <span className="wf-card__value" style={{ left: 48 + row.nameW }}><WordView word={row.value} of={of} /></span>
            {/* The field takes the whole row, so nothing else stands at its right end while one types. */}
            {!here && <Changed news={news} at="small" />}
            {(alone || failed || unsaved) && !here ? (
              <div className="wf-card__slot">
                <Bad failed={failed} unsaved={unsaved} />
                {alone && <Dots id={row.id} />}
              </div>
            ) : row.fix && !here && <span className="wf-warn wf-set__fix" title={row.fix}><Icon name="TriangleAlert" size={15} /></span>}
          </div>
        );
      })}
    </div>
  );
}, isSameItem);
