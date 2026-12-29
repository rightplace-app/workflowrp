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
  /** The script can not be read: one looks, and chooses nothing. */
  locked: boolean;
  onStep(id: string): void;
  onSection(box: FarBox): void;
  onChoose(id: string | null, how: "only" | "range" | "add"): void;
  onMenu(event: MouseEvent, id: string | null): void;
  /** Larger with two fingers or the wheel: back to the canvas. */
  onLarger(): void;
}

const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);
const styleOf = ({ x, y, w, h }: Area): CSSProperties => ({ left: x, top: y, width: w, height: h });

export function Far({ ctx, part, name, unfinished, window, chosen, hits, fixes, failed, locked, onStep, onSection, onChoose, onMenu, onLarger }: FarProps) {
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
        {isBars ? <Bars picture={picture} chosen={chosen} hits={hits} fixes={fixes} failed={failed} over={pointed ?? null} />
          : <Rows picture={picture} chosen={chosen} hits={hits} fixes={fixes} failed={failed} labelOf={labelOf} locked={locked} />}
        {isBars && last && <div className="wf-far__spoken" {...itemOf(last.id, { chosen: true, label: labelOf(last.id), aloud: labelOf(last.id), depth: 0 })} style={styleOf(last)} />}
        {pointed && <Tip row={pointed} text={`${numbersOf(ctx.script).get(pointed.id) ?? ""} ${labelOf(pointed.id)}`.trim()} right={(root.current?.scrollLeft ?? 0) + w} bottom={(root.current?.scrollTop ?? 0) + h} />}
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
}

/* ------------------------------------------------------------- with sentences */

function Rows({ picture, chosen, hits, fixes, failed, labelOf, locked }: LookProps & { labelOf(id: string): string; locked: boolean }) {
  return (
    <>
      {picture.frames.map(({ depth, ...frame }, index) => <div key={index} className="wf-frame wf-far__frame" style={{ ...styleOf(frame), "--wf-depth": depth } as CSSProperties} />)}
      {picture.labels.map(({ x, y, w, text }, index) => <div key={index} className="wf-far__label" style={{ left: x, top: y, width: w }} title={text}>{text}</div>)}
      {picture.rows.map((row) => {
        const isChosen = chosen.includes(row.id);
        const use = lookOfUse(hits?.uses.get(row.id));
        const label = labelOf(row.id);
        const fix = failed === row.id ? "Failed in the last run" : fixes.get(row.id);
        return (
          <div
            key={row.id} className={classes("wf-short wf-far__row", row.head ? "wf-far__row--head" : "wf-card", use && `wf-short--${use}`, isChosen && "wf-card--chosen")}
            style={styleOf(row)} {...itemOf(row.id, { chosen: isChosen && !locked, label, aloud: fix ? `${label}, ${fix}` : label, depth: 0 })} title={fix ? `${label}\n${fix}` : label}
          >
            <Icon name={row.icon ?? "Box"} size={14} />
            <span className="wf-short__text">{row.text}</span>
            {fix && <span className={failed === row.id ? "wf-fail" : "wf-warn"}><Icon name={failed === row.id ? "CircleX" : "TriangleAlert"} size={14} /></span>}
          </div>
        );
      })}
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

function Bars({ picture, chosen, hits, fixes, failed, over }: LookProps & { over: FarRow | null }) {
  const frames = useMemo(() => pathOf(picture.frames, 3), [picture]);
  const looks = useMemo(() => {
    const all: Record<Look, FarRow[]> = { plain: [], head: [], made: [], read: [], both: [], fix: [], failed: [] };
    for (const row of picture.rows) {
      const use = hits?.uses.get(row.id);
      all[use ? (lookOfUse(use) as Look) : row.id === failed ? "failed" : fixes.has(row.id) ? "fix" : row.head ? "head" : "plain"].push(row);
    }
    return all;
  }, [picture, hits, fixes, failed]);
  const paths = useMemo(() => Object.fromEntries((Object.keys(looks) as Look[]).map((look) => [look, pathOf(looks[look], 2)])) as Record<Look, string>, [looks]);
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
      {over && <path className="wf-far__over" d={rounded(over, 2, 1)} />}
      {on.length > 0 && <path className={classes("wf-far__chosen", hits && "wf-far__chosen--found")} d={pathOf(on, 2, hits ? 2 * wide + 1.5 : 1.5)} />}
    </svg>
  );
}

/** A bar says nothing by itself, and one looks at many of them: so its sentence is there at once. */
function Tip({ row, text, right, bottom }: { row: FarRow; text: string; right: number; bottom: number }) {
  const { measure } = useDesk();
  const width = Math.min(420, Math.ceil(measure(text, false)) + 20);
  const isLow = row.y + row.h + 44 > bottom;
  return <div className="wf-tip wf-far__said" style={{ left: Math.max(8, Math.min(row.x, right - width - 8)), top: isLow ? row.y - 36 : row.y + row.h + 6, maxWidth: 420 }} aria-hidden="true"><span>{text}</span></div>;
}
