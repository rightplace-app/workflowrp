/** What stands on the lines of a block: the label of a way, the way folded, "Next $order", and "+ Way". */
import { memo } from "react";
import type { MouseEvent } from "react";
import type { FoldedBox, FootBox, MoreBox, WayBox } from "../../layout/types.ts";
import { Icon } from "../Icon.tsx";
import { useDesk, useTyping } from "./context.ts";
import { classes, isSameItem } from "./item.ts";
import type { Failure } from "./item.ts";
import { NONE } from "./marks.ts";
import type { Marked } from "./marks.ts";
import { addWayTo } from "./menu.ts";
import { valueAt } from "./press.ts";
import { FailOf, Sign } from "./Frame.tsx";
import { Changed } from "./Signs.tsx";
import { Lines, Rails, useSpot } from "./Words.tsx";

/** The press was in a field on the label. */
const isOwnIn = ({ target }: MouseEvent): boolean => target instanceof Element && target.closest("[data-own]") !== null;

const PLAIN = { open: false, marked: NONE, typing: null, spot: null, typed: new Map() };

/**
 * "Then", "If $a is 1". A press folds the way. Its values belong to the block: when that is chosen, a
 * press on one of them types there, as on every card.
 */
export const Way = memo(function Way({ box, alone, marked }: { box: WayBox; alone: boolean; marked: Marked }) {
  const { editor, hold } = useDesk();
  const typing = useTyping(box.step?.id ?? "");
  const { body: _, ...typed } = useSpot(box, typing);
  const press = (event: MouseEvent) => {
    if (isOwnIn(event)) return;
    const value = alone && box.step ? valueAt(event.target, box.step.id) : null;
    if (value) return void editor.startTyping(value, "card");
    hold(box.id);
    if (box.folded) editor.unfold(box.id);
    else editor.fold(box.id);
  };
  const title = `${box.folded ? "Open" : "Fold"} this way`;
  const all = box.full ?? box.lines.flatMap((line) => line.words).map((word) => word.s).join(" ");
  return (
    <div
      className="wf-way" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} title={[box.full, box.note, title].filter(Boolean).join("\n")}
      role="button" aria-expanded={!box.folded} aria-label={`${title}: ${all}`}
      data-way={box.id} onClick={press}
    >
      <Lines lines={box.lines} of={{ open: alone, marked, ...typed }} />
      <Rails rails={box.rails} />
      <span className="wf-way__arrow" style={{ top: box.h / 2 - 8 }}><Icon name={box.folded ? "ChevronRight" : "ChevronDown"} size={14} /></span>
    </div>
  );
}, isSameItem);

/** A folded way: how many steps are in it, and which. */
export const FoldedWay = memo(function FoldedWay({ box, inside, news, unsaved }: { box: FoldedBox } & Pick<Failure, "inside" | "news" | "unsaved">) {
  const { editor, hold } = useDesk();
  const open = () => {
    hold(box.id);
    editor.unfold(box.id);
  };
  return (
    <>
      <div className="wf-edge" style={{ left: box.x + 6, top: box.y + box.h, width: box.w - 12 }} aria-hidden="true" />
      <button type="button" className="wf-card wf-card--way" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} tabIndex={-1} data-own data-way={box.id} title={`${box.words.full}\nOpen this way`} aria-label={`Open this way: ${box.words.full}${inside ? ", a step inside failed" : ""}${unsaved && `, ${unsaved}`}${news ? `, ${news.tip}` : ""}${box.sign ? ", something inside needs to be fixed" : ""}`} onClick={open}>
        <span className="wf-card__text" style={{ left: box.words.x, top: box.words.y }}>{box.words.lines.join("\n")}</span>
        {(box.sign || inside || unsaved) && <span className="wf-card__sign">{inside || unsaved ? <FailOf failed="" inside={inside} unsaved={unsaved} /> : <Sign />}</span>}
        <Changed news={news} at="low" />
      </button>
    </>
  );
}, isSameItem);

/** The end of a loop: from here it goes back to its beginning. */
export const Foot = memo(function Foot({ box }: { box: FootBox }) {
  return (
    <div className="wf-way wf-way--foot" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true">
      <span className="wf-way__back"><Icon name="Undo2" size={14} /></span>
      <Lines lines={box.lines} of={PLAIN} />
    </div>
  );
}, isSameItem);

/** A chosen block offers one more way at the end of its split. */
export const MoreWays = memo(function MoreWays({ box }: { box: MoreBox }) {
  const { editor, hold } = useDesk();
  const isLane = box.step.kind === "together";
  const title = isLane ? "Add a lane" : "Add “Otherwise if”";
  const add = () => {
    hold(box.id);
    addWayTo(editor, box.id, isLane ? "lane" : "elseif");
  };
  return (
    <button type="button" className={classes("wf-way wf-way--more", !box.text && "wf-way--small")} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} tabIndex={-1} data-own title={title} aria-label={title} onClick={add}>
      <Icon name="Plus" size={14} />{box.text}
    </button>
  );
}, isSameItem);
