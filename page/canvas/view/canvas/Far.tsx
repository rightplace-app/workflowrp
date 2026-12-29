/**
 * "See all of it", when making the canvas smaller does not help: 300 steps are 31 windows high. The
 * sections stand side by side, in the order in which one reads: with whole sentences up to 60 steps, as
 * bars above that. A press goes back to the canvas, to that step or section.
 *
 * It is drawn in the place of the canvas and leaves the keys to it: what is chosen, found, deleted or undone
 * is so here, too. Dragging and the box that chooses rest here, for a bar has no place beside it. The
 * bars are a few paths and no elements of their own, so that 2,000 steps are as quick as 20.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent } from "react";
import { farBars } from "../../layout/far-bars.ts";
import { farRows } from "../../layout/far-rows.ts";
import { farSections, farStepAt, MOST_SENTENCES } from "../../layout/far.ts";
import type { Area, FarBox, FarPicture, FarRow } from "../../layout/far.ts";
import { shortDraft } from "../../layout/far-short.ts";
import { numbersOf } from "../../model/names.ts";
import { findStep } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Part } from "../../model/types.ts";
import type { Unfinished } from "../../state/types.ts";
import type { Hits } from "../hits.ts";
import { Icon } from "../Icon.tsx";
import type { Size } from "./camera.ts";
import { useDesk } from "./context.ts";
import { classes, itemOf } from "./item.ts";
import { labelOfStep } from "./item-text.ts";
import { lookOfUse } from "./Short.tsx";
import type { Signs } from "./signs.ts";

export interface FarProps {
  ctx: Ctx;
  part: Part;
  /** What the part is called. */
  name: string;
  unfinished: readonly Unfinished[];
  /** The window of the canvas, all of it. */
  window: Size;
  chosen: readonly string[];
  hits: Hits | null;
  /** What is left to do, by the id of the step. */
  fixes: ReadonlyMap<string, string>;
  /** The step at which the last run went wrong. */
  failed: string | null;
  /** What else a step says about itself: a value that is not saved, and that somebody else changed it. */
  signs(id: string): Signs;
  /** The script can not be read: one looks, and chooses nothing. */
  locked: boolean;
  /** The step where it goes wrong then. */
  wrong: string | null;
  onStep(id: string): void;
  onSection(box: FarBox): void;
  onChoose(id: string | null, how: "only" | "range" | "add"): void;
  onMenu(event: MouseEvent, id: string | null): void;
  /** Larger with two fingers or the wheel: back to the canvas. */
  onLarger(): void;
}

const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);
const styleOf = ({ x, y, w, h }: Area): CSSProperties => ({ left: x, top: y, width: w, height: h });

export function Far({ ctx, part, name, unfinished, window, chosen, hits, fixes, failed, signs, locked, wrong, onStep, onSection, onChoose, onMenu, onLarger }: FarProps) {
  const { measure } = useDesk();
  const root = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<string | null>(null);
  const { w, h } = window;
  const sections = useMemo(() => farSections(part, unfinished, name), [part, unfinished, name]);
  const picture = useMemo(() => {
    const count = sections.reduce((sum, section) => sum + section.count, 0);
    return count <= MOST_SENTENCES ? farRows(sections, ctx, { w, h }, measure) : farBars(sections, { w, h }, measure);
  }, [sections, ctx, w, h, measure]);
  const byId = useMemo(() => new Map(picture.rows.map((row) => [row.id, row])), [picture]);

  const labelOf = (id: string): string => {
    const step = findStep(ctx.script, id);
    const draft = step ? undefined : unfinished.find((one) => one.id === id);
    return step ? labelOfStep(step, ctx) : draft ? `${shortDraft(draft, ctx).text}. Not finished` : "";
  };

  /** All that is to be said of a step besides its sentence, one line for each. */
  const moreOf = (id: string): string[] => {
    const { news, unsaved } = signs(id);
    return [news?.tip ?? "", ...unsaved.split("\n"), failed === id ? "Failed in the last run" : "", wrong === id ? "The script cannot be read from here on" : "", fixes.get(id) ?? ""].filter((one) => one !== "");
  };

  // What is chosen, also from the step list, can be seen. Only where not everything fits is there something to do.
  const last = byId.get(chosen.at(-1) ?? "");
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !last) return;
    const free = 60;
    if (last.y < element.scrollTop + free || last.y + last.h > element.scrollTop + element.clientHeight - free) element.scrollTop = last.y - element.clientHeight / 3;
    if (last.x < element.scrollLeft + free || last.x + last.w > element.scrollLeft + element.clientWidth - free) element.scrollLeft = last.x - element.clientWidth / 3;
  }, [last]);

  // The canvas below has its own wheel, which would move what one does not see.
  const larger = useRef(onLarger);
  larger.current = onLarger;
  useEffect(() => {
    const element = root.current!;
    const wheel = (event: WheelEvent) => {
      event.stopPropagation();
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (event.deltaY < 0) larger.current();
    };
    const pinch = (event: Event) => {
      event.stopPropagation();
      event.preventDefault();
      if ((event as Event & { scale?: number }).scale! > 1.05) larger.current();
    };
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("gesturestart", pinch);
    element.addEventListener("gesturechange", pinch);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("gesturestart", pinch);
      element.removeEventListener("gesturechange", pinch);
    };
  }, []);

  /** With the keys a button is pressed at no place. */
  const stepAt = (event: MouseEvent): string | null => {
    if (event.type === "click" && event.detail === 0) return null;
    const { left, top } = root.current!.getBoundingClientRect();
    return farStepAt(picture, event.clientX - left + root.current!.scrollLeft, event.clientY - top + root.current!.scrollTop);
  };
  const onClick = (event: MouseEvent) => {
    event.stopPropagation();
    const id = stepAt(event);
    if (id !== null) return !locked && (event.shiftKey || event.metaKey || event.ctrlKey) ? onChoose(id, event.shiftKey ? "range" : "add") : onStep(id);
    const section = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-far]")?.dataset.far : undefined;
    if (section !== undefined) onSection(picture.boxes[Number(section)]);
    else if (!locked) onChoose(null, "only");
  };

  const isBars = picture.kind === "bars";
  const pointed = isBars && over !== null ? byId.get(over) : undefined;
  return (
    <div
      ref={root} className="wf-far" onClick={onClick} onMouseMove={isBars ? (event) => setOver(stepAt(event)) : undefined} onMouseLeave={() => setOver(null)}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(null);
        onMenu(event, stepAt(event));
      }}
    >
      <div className="wf-far__paper" style={{ width: Math.max(picture.w, 1), height: picture.h }}>
        {picture.boxes.map(({ section, goesOn, ...box }, index) => (
          <button key={index} type="button" className={isBars ? "wf-far__section wf-far__section--bars" : "wf-far__section"} style={styleOf(box)} data-far={index} title={`Go to ${section.title}`} aria-label={`Go to ${section.title}, ${goesOn ? "goes on here" : nSteps(section.count)}`}>
            <b className={goesOn ? "wf-far__title wf-far__title--on" : "wf-far__title"}>{section.title}</b>
            {!goesOn && <span className="wf-far__count">{isBars ? section.count : nSteps(section.count)}</span>}
          </button>
        ))}
        <svg className="wf-far__lines" width="1" height="1" aria-hidden="true">
          <path className="wf-far__line" d={picture.lines} />
          <path className="wf-far__tip" d={picture.tips} />
        </svg>
        {isBars ? <Bars picture={picture} chosen={chosen} hits={hits} fixes={fixes} failed={failed} signs={signs} wrong={wrong} over={pointed ?? null} />
          : <Rows picture={picture} chosen={chosen} hits={hits} fixes={fixes} failed={failed} signs={signs} wrong={wrong} labelOf={labelOf} moreOf={moreOf} locked={locked} />}
        {isBars && last && <div className="wf-far__spoken" {...itemOf(last.id, { chosen: true, label: labelOf(last.id), aloud: [labelOf(last.id), ...moreOf(last.id)].join(", "), depth: 0 })} style={styleOf(last)} />}
        {pointed && <Tip row={pointed} text={`${numbersOf(ctx.script).get(pointed.id) ?? ""} ${labelOf(pointed.id)}`.trim()} more={moreOf(pointed.id)} right={(root.current?.scrollLeft ?? 0) + w} bottom={(root.current?.scrollTop ?? 0) + h} />}
      </div>
    </div>
  );
}

interface LookProps {
  picture: FarPicture;
  chosen: readonly string[];
  hits: Hits | null;
  fixes: ReadonlyMap<string, string>;
  failed: string | null;
  signs(id: string): Signs;
  wrong: string | null;
}

/** The frame of a block: the smallest one around its head. */
function frameOf({ frames }: FarPicture, { x, y, w, h, head }: FarRow): Area | undefined {
  const around = head ? frames.filter((one) => one.x <= x && one.y <= y && one.x + one.w >= x + w && one.y + one.h >= y + h) : [];
  return around.sort((a, b) => a.w * a.h - b.w * b.h)[0];
}

/* ------------------------------------------------------------- with sentences */

function Rows({ picture, chosen, hits, fixes, failed, signs, wrong, labelOf, moreOf, locked }: LookProps & { labelOf(id: string): string; moreOf(id: string): string[]; locked: boolean }) {
  const at = picture.rows.find((row) => row.id === wrong);
  const around = at && frameOf(picture, at);
  return (
    <>
      {picture.frames.map(({ depth, ...frame }, index) => <div key={index} className="wf-frame wf-far__frame" style={{ ...styleOf(frame), "--wf-depth": depth } as CSSProperties} />)}
      {picture.labels.map(({ x, y, w, text }, index) => <div key={index} className="wf-far__label" style={{ left: x, top: y, width: w }} title={text}>{text}</div>)}
      {picture.rows.map((row) => {
        const isChosen = chosen.includes(row.id);
        const use = lookOfUse(hits?.uses.get(row.id));
        const label = labelOf(row.id);
        const more = moreOf(row.id);
        const { news, unsaved } = signs(row.id);
        const isBad = failed === row.id || unsaved !== "" || wrong === row.id;
        return (
          <div
            key={row.id} className={classes("wf-short wf-far__row", row.head ? "wf-far__row--head" : "wf-card", use && `wf-short--${use}`, isChosen && "wf-card--chosen", wrong === row.id && !around && "wf-far__row--wrong")}
            style={styleOf(row)} {...itemOf(row.id, { chosen: isChosen && !locked, label, aloud: [label, ...more].join(", "), depth: 0 })} title={[label, ...more].join("\n")}
          >
            <Icon name={row.icon ?? "Box"} size={14} />
            <span className="wf-short__text">{row.text}</span>
            {news && <span className="wf-short__news"><Icon name="Bot" size={14} /></span>}
            {(isBad || fixes.has(row.id)) && <span className={isBad ? "wf-fail" : "wf-warn"}><Icon name={failed === row.id && unsaved === "" ? "CircleX" : "TriangleAlert"} size={14} /></span>}
          </div>
        );
      })}
      {around && <div className="wf-far__frame wf-far__row--wrong" style={{ position: "absolute", ...styleOf(around) }} aria-hidden="true" />}
    </>
  );
}

/* --------------------------------------------------------------------- as bars */

/** A rectangle with round corners, so much larger than it is. */
function rounded({ x, y, w, h }: Area, corner: number, more = 0): string {
  const [left, top, wide, high] = [x - more, y - more, w + 2 * more, h + 2 * more];
  const r = Math.min(corner + more, wide / 2, high / 2);
  const turn = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
  return `M${left + r} ${top}h${wide - 2 * r}${turn(r, r)}v${high - 2 * r}${turn(-r, r)}h${2 * r - wide}${turn(-r, -r)}v${2 * r - high}${turn(r, -r)}z`;
}
const pathOf = (areas: readonly Area[], corner: number, more = 0): string => areas.map((area) => rounded(area, corner, more)).join("");

type Look = "plain" | "head" | "made" | "read" | "both" | "fix" | "failed";

function Bars({ picture, chosen, hits, fixes, failed, signs, wrong, over }: LookProps & { over: FarRow | null }) {
  const frames = useMemo(() => pathOf(picture.frames, 3), [picture]);
  const looks = useMemo(() => {
    const all: Record<Look, FarRow[]> = { plain: [], head: [], made: [], read: [], both: [], fix: [], failed: [] };
    for (const row of picture.rows) {
      const use = hits?.uses.get(row.id);
      all[use ? (lookOfUse(use) as Look) : row.id === failed || row.id === wrong || signs(row.id).unsaved !== "" ? "failed" : fixes.has(row.id) ? "fix" : row.head ? "head" : "plain"].push(row);
    }
    return all;
  }, [picture, hits, fixes, failed, signs, wrong]);
  const paths = useMemo(() => Object.fromEntries((Object.keys(looks) as Look[]).map((look) => [look, pathOf(looks[look], 2)])) as Record<Look, string>, [looks]);
  const news = useMemo(() => pathOf(picture.rows.filter((row) => signs(row.id).news).map((row) => ({ ...row, w: Math.min(4, row.w) })), 1), [picture, signs]);
  const at = picture.rows.find((row) => row.id === wrong);
  const around = at && (frameOf(picture, at) ?? at);
  const wide = Math.min(1.5, (picture.rows[1]?.h ?? 5) / 3);
  const on = picture.rows.filter((row) => chosen.includes(row.id));
  return (
    <svg className="wf-far__bars" width="1" height="1" aria-hidden="true">
      <path className="wf-far__frames" d={frames} />
      {(["plain", "head", "fix", "failed", "read"] as const).map((look) => paths[look] && <path key={look} className={`wf-far__bar wf-far__bar--${look}`} d={paths[look]} />)}
      {/* A ring around a filled one, as in the legend of the search. */}
      {paths.both && <path className="wf-far__bar--made" d={pathOf(looks.both, 2, 2 * wide)} />}
      {paths.both && <path className="wf-far__bar--between" d={pathOf(looks.both, 2, wide)} />}
      {(paths.made || paths.both) && <path className="wf-far__bar--made" d={paths.made + paths.both} />}
      {news && <path className="wf-far__bar--news" d={news} />}
      {around && <path className="wf-far__wrong" d={rounded(around, 3)} />}
      {over && <path className="wf-far__over" d={rounded(over, 2, 1)} />}
      {on.length > 0 && <path className={classes("wf-far__chosen", hits && "wf-far__chosen--found")} d={pathOf(on, 2, hits ? 2 * wide + 1.5 : 1.5)} />}
    </svg>
  );
}

/** A bar says nothing by itself, and one looks at many of them: so its sentence is there at once. */
function Tip({ row, text, more, right, bottom }: { row: FarRow; text: string; more: readonly string[]; right: number; bottom: number }) {
  const { measure } = useDesk();
  const lines = [text, ...more];
  const width = Math.min(420, Math.ceil(Math.max(...lines.map((line) => measure(line, false)))) + 20);
  const high = 12 + lines.length * 21;
  const isLow = row.y + row.h + high + 11 > bottom;
  return <div className="wf-tip wf-far__said" style={{ left: Math.max(8, Math.min(row.x, right - width - 8)), top: isLow ? row.y - high - 3 : row.y + row.h + 6, maxWidth: 420 }} aria-hidden="true">{lines.map((line, index) => <span key={index}>{line}</span>)}</div>;
}
