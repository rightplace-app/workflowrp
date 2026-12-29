/** The card of a step, and the card a part begins with. All sizes come from the layout; nothing here changes them. */
import { memo } from "react";
import type { CardBox } from "../../layout/types.ts";
import { wrapText } from "../../layout/wrap.ts";
import { Icon } from "../Icon.tsx";
import { useDesk, useTyping } from "./context.ts";
import { classes, isSameItem, itemOf } from "./item.ts";
import type { ItemProps } from "./item.ts";
import { Lines, useSpot, WordView } from "./Words.tsx";
import type { WordsOf } from "./Words.tsx";

export const Card = memo(function Card({ box, chosen, alone, marked, ghost, label, aloud, failed }: ItemProps<CardBox>) {
  const typing = useTyping(box.id);
  const { measure } = useDesk();
  const { body, ...typed } = useSpot(box, typing);
  const { spot } = typed;
  const isStart = box.shape === "start";
  const of: WordsOf = { open: alone && !isStart, marked, inputs: isStart, ...typed };
  const isResultTyped = box.result !== null && spot !== null && spot.word === box.result.word;
  return (
    <div
      className={classes("wf-card", box.shape !== "step" && `wf-card--${box.shape}`, box.state && `wf-card--${box.state}`, chosen && "wf-card--chosen", failed && "wf-card--failed", ghost && "wf-card--ghost")}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }} {...itemOf(box.id, { chosen, label, aloud, depth: box.depth, marked })}
    >
      <div className="wf-card__icon"><Icon name={box.icon} size={14} /></div>
      <Lines lines={box.lines} of={of} />
      {box.body && (
        <div className={classes("wf-card__body", body !== null && "wf-card__body--typed")} style={{ top: box.body.y, height: box.body.h }} title={body ?? box.body.full}>
          {(body === null ? box.body.lines : wrapText(body, box.w - 68, box.body.lines.length, measure)).join("\n")}
        </div>
      )}
      {box.note && <div className="wf-card__text" style={{ left: 40, top: box.note.y }} title={box.note.full}>{box.note.lines.join("\n")}</div>}
      {box.rows.map((row, index) => (
        <div key={index} className="wf-card__row" style={{ top: row.y }}>
          <span className="wf-card__label" title={row.full}>{row.label}</span>
          {row.to !== undefined
            ? <Link to={row.to} step={row.step} icon={row.icon} left={40 + row.labelW} text={row.word.s} full={row.word.full} />
            : <span className="wf-card__value" style={{ left: 40 + row.labelW }}><WordView word={row.word} of={of} /></span>}
        </div>
      ))}
      {box.more && <div className="wf-card__text" style={{ left: 40, top: box.more.y }}>{box.more.text}</div>}
      {box.result && (failed && !isResultTyped ? (
        // Nothing came out, so what went wrong stands there. The card stays as high as it was.
        <div className="wf-card__result" style={{ top: box.result.y }} title={failed}>
          <Fail />
          <span className="wf-fix__text">{failed}</span>
        </div>
      ) : (
        <div className="wf-card__result" style={{ top: box.result.y }}>
          <Icon name="ArrowRight" />
          <WordView word={box.result.word} of={of} />
          {box.result.used && !isResultTyped && <span className="wf-card__used">{box.result.used}</span>}
        </div>
      ))}
      {box.fix && (
        <div className="wf-card__fix" style={{ top: box.fix.y }} title={box.fix.text}>
          <span className="wf-warn"><Icon name="TriangleAlert" /></span>
          <span className="wf-fix__text">{box.fix.text}</span>
        </div>
      )}
      {box.state === "off" ? <div className="wf-card__off">Off</div> : !isStart && (alone || failed) && (
        <div className="wf-card__slot">
          {failed && <Fail words={failed} />}
          {alone && <Dots id={box.id} />}
        </div>
      )}
    </div>
  );
}, isSameItem);

/** The last run failed here. Where the menu stands too, it comes in the place of the sign with the pointer. */
export const Fail = ({ words }: { words?: string }) => <span className="wf-fail" title={words}><Icon name="CircleX" /></span>;

/** "..." at the right end of the chosen step. The same menu comes with the right button and with the keys. */
export function Dots({ id }: { id: string }) {
  const { openMenu } = useDesk();
  return (
    <button type="button" className="wf-dots" tabIndex={-1} title="More" aria-label="More" aria-haspopup="menu" data-own onClick={(event) => openMenu(id, event.currentTarget)}>
      <Icon name="Ellipsis" size={15} />
    </button>
  );
}

/** A row that leads to another part, or to the step that calls this one. */
function Link({ to, step, icon, left, text, full }: { to: string; step?: string; icon?: string; left: number; text: string; full?: string }) {
  const { editor } = useDesk();
  const open = () => {
    if (editor.openPart(to) && step !== undefined) editor.choose(step);
  };
  return (
    <button type="button" className="wf-card__link" style={{ left }} tabIndex={-1} data-own title={full} onClick={open}>
      {icon && <Icon name={icon} size={14} />}
      <span>{text}</span>
    </button>
  );
}
