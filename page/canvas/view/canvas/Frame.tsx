/**
 * A block. Its frame lies below the lines and its head above them, so they are drawn apart: first all
 * frames, then the lines, then the heads and everything else.
 */
import { memo } from "react";
import type { CSSProperties } from "react";
import { INSIDE } from "../../../lib/run/words.ts";
import type { FoldedBox, FrameBox } from "../../layout/types.ts";
import { Icon } from "../Icon.tsx";
import { Dots } from "./Card.tsx";
import { useDesk, useTyping } from "./context.ts";
import { classes, isSameItem, itemOf } from "./item.ts";
import type { Failure, ItemProps } from "./item.ts";
import { Bad, Changed } from "./Signs.tsx";
import { Lines, Rails, useSpot } from "./Words.tsx";

export const Frame = memo(function Frame({ box, chosen, failed, ghost }: { box: FrameBox; chosen: boolean; failed: string; ghost?: boolean }) {
  return (
    <div
      className={classes("wf-frame", box.state && `wf-frame--${box.state}`, chosen && "wf-frame--chosen", failed && "wf-frame--failed", ghost && "wf-frame--ghost")}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, "--wf-depth": box.depth + 1 } as CSSProperties}
      data-step={box.id} aria-hidden="true"
    />
  );
}, isSameItem);

export const FrameHead = memo(function FrameHead({ box, chosen, alone, marked, ghost, label, aloud, failed, inside, news, unsaved }: ItemProps<FrameBox>) {
  const typing = useTyping(box.id);
  const { body: _, ...typed } = useSpot(box, typing);
  return (
    <div
      className={classes("wf-frame__head", box.state && `wf-frame__head--${box.state}`, chosen && "wf-frame__head--chosen", ghost && "wf-frame__head--ghost")}
      style={{ left: box.x + 1, top: box.y + 1, width: box.w - 2, height: box.head - 1 }}
      {...itemOf(box.id, { chosen, label, aloud, depth: box.depth, marked })} aria-expanded="true"
    >
      <div className="wf-card__icon"><Icon name={box.icon} size={14} /></div>
      <Lines lines={box.lines} of={{ open: alone, marked, ...typed }} />
      <Rails rails={box.rails} />
      {box.note && <div className="wf-card__text" style={{ left: 40, top: box.note.y }} title={box.note.full}>{box.note.lines.join("\n")}</div>}
      <FixLine fix={box.fix} />
      <Changed news={news} at="high" />
      <div className="wf-frame__right">
        {box.sign && <Sign />}
        {box.state === "off" && <span className="wf-frame__off">Off</span>}
        {box.count && <span>{box.count}</span>}
        <FailOf failed={failed} inside={inside} unsaved={unsaved} />
        {alone && <Dots id={box.id} />}
        <Fold id={box.id} folded={false} />
      </div>
    </div>
  );
}, isSameItem);

/** Folded: a card that says in words what is in it. */
export const Folded = memo(function Folded({ box, chosen, alone, marked, ghost, label, aloud, failed, inside, news, unsaved }: ItemProps<FoldedBox>) {
  const typing = useTyping(box.id);
  const { body: _, ...typed } = useSpot(box, typing);
  return (
    <>
      <div className="wf-edge" style={{ left: box.x + 6, top: box.y + box.h, width: box.w - 12 }} aria-hidden="true" />
      <div className="wf-edge wf-edge--low" style={{ left: box.x + 12, top: box.y + box.h + 4, width: box.w - 24 }} aria-hidden="true" />
      <div
        className={classes("wf-card wf-card--folded", box.state && `wf-card--${box.state}`, chosen && "wf-card--chosen", failed && "wf-card--failed", ghost && "wf-card--ghost")}
        style={{ left: box.x, top: box.y, width: box.w, height: box.h }} {...itemOf(box.id, { chosen, label, aloud, depth: box.depth, marked })} aria-expanded="false"
      >
        <div className="wf-card__icon"><Icon name={box.icon} size={14} /></div>
        <Lines lines={box.lines} of={{ open: alone, marked, ...typed }} />
        <Rails rails={box.rails} />
        {box.about && <div className="wf-card__text wf-card__about" style={{ left: 40, top: box.about.y }} title={box.about.full}>{box.about.lines.join("\n")}</div>}
        <div className="wf-card__text" style={{ left: box.words.x, top: box.words.y }} title={box.words.full}>{box.words.lines.join("\n")}</div>
        <FixLine fix={box.fix} />
        <Changed news={news} at="low" />
        <div className="wf-frame__right">
          {box.sign && <Sign />}
          {box.state === "off" && <span className="wf-frame__off">Off</span>}
          <FailOf failed={failed} inside={inside} unsaved={unsaved} />
          {alone && <Dots id={box.id} />}
          <Fold id={box.id} folded />
        </div>
      </div>
    </>
  );
}, isSameItem);

export const Sign = () => <span className="wf-warn" title="Something inside needs to be fixed"><Icon name="TriangleAlert" size={15} /></span>;

/** The head keeps room for its menu always, so the sign has room there, too. */
export const FailOf = ({ failed, inside, unsaved }: Pick<Failure, "failed" | "inside" | "unsaved">) => <Bad failed={failed} unsaved={unsaved} inside={inside ? INSIDE : ""} />;

function FixLine({ fix }: { fix: { y: number; text: string } | null }) {
  if (!fix) return null;
  return (
    <div className="wf-fix" style={{ left: 40, right: 12, top: fix.y }} title={fix.text}>
      <span className="wf-warn"><Icon name="TriangleAlert" size={15} /></span>
      <span className="wf-fix__text">{fix.text}</span>
    </div>
  );
}

/** The arrow that folds a block. */
function Fold({ id, folded }: { id: string; folded: boolean }) {
  const { editor, hold } = useDesk();
  const press = () => {
    hold(id);
    if (folded) editor.unfold(id);
    else editor.fold(id);
  };
  return (
    <button type="button" className="wf-fold" tabIndex={-1} title={folded ? "Open" : "Fold"} aria-label={folded ? "Open" : "Fold"} data-own onClick={press}>
      <Icon name={folded ? "ChevronRight" : "ChevronDown"} />
    </button>
  );
}
