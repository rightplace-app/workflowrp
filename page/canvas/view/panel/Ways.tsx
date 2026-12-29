/** The ways of a block, where they are added, moved and taken away: those of an "If", the lanes of "At the same time", and what is done when something fails. */
import { countSteps } from "../../model/read.ts";
import { say, waySentence } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Step, Way } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { addWayTo } from "../canvas/menu.ts";
import { Icon } from "../Icon.tsx";
import { Grip } from "../values/Grip.tsx";
import { Section } from "./Section.tsx";
import { nSteps } from "./shown.ts";

/** The first way goes only when the next one has a condition that can take its place. That of "Try" always stays. */
function canGo(step: Step, index: number): boolean {
  const { kind } = step.ways[index];
  if (kind === "then") return Boolean(step.ways[index].cond && step.ways[index + 1]?.cond);
  if (kind === "lane") return step.ways.length > 1;
  return kind === "catch" ? step.form === "do" : kind !== "body" && kind !== "try";
}

const WORDS: Partial<Record<Way["kind"], string>> = { then: "Then", try: "Steps", body: "Steps", catch: "If it fails" };

/** Those of an "If" that waits for its condition. */
export function NewWays({ editor, id, steps }: { editor: CanvasEditor; id: string; steps: number }) {
  const add = (label: string, kind: "elseif" | "else") => <button type="button" className="wf-value-add" onClick={() => editor.addWay(id, kind)}><Icon name="Plus" size={15} />{label}</button>;
  return (
    <Section title="Ways">
      <div className="wf-panel__way"><span className="wf-panel__no-grip" /><span className="wf-value-cut">Then</span><span className="wf-value-quiet">{steps === 0 ? "empty" : nSteps(steps)}</span><span /></div>
      <div className="wf-panel__add">{add("Otherwise if", "elseif")}{add("Otherwise", "else")}</div>
    </Section>
  );
}

export function Ways({ editor, ctx, step }: { editor: CanvasEditor; ctx: Ctx; step: Step }) {
  const has = (kind: Way["kind"]) => step.ways.some((way) => way.kind === kind);
  const isLanes = step.kind === "together";
  // A group can be told what to do when one of its steps fails. With that it is a "Try".
  const isTry = step.kind === "group" || step.kind === "try";
  if (step.kind !== "if" && !isLanes && !isTry) return null;
  // "Otherwise" stays the last one, and of two ways with one condition none can go anywhere.
  const movable = step.ways.filter((way) => (isLanes ? way.kind === "lane" : way.cond !== null)).length;
  const count = !isTry && movable > 1 ? movable : 0;

  const row = (way: Way, index: number) => {
    const text = say(waySentence(step, way, ctx)) || WORDS[way.kind] || "Steps";
    const steps = countSteps(way.list);
    return (
      <div key={way.id} className="wf-panel__way" {...(index < count ? { "data-wf-row": "" } : {})}>
        {index < count ? <Grip label={`Move ${text}`} index={index} count={count} onMove={(from, to) => editor.moveWay(step.id, from, to)} /> : <span className="wf-panel__no-grip" />}
        <span className="wf-value-cut" title={text}>{text}</span>
        <span className="wf-value-quiet">{steps === 0 ? "empty" : nSteps(steps)}</span>
        {canGo(step, index)
          ? <button type="button" className="wf-value-x" title={steps === 0 ? "Remove this way" : "Remove this way and its steps"} aria-label={`Remove ${text}`} onClick={() => editor.removeWay(step.id, index)}><Icon name="X" size={14} /></button>
          : <span />}
      </div>
    );
  };
  const add = (label: string, kind: "elseif" | "else" | "lane" | "catch") => <button type="button" className="wf-value-add" onClick={() => addWayTo(editor, step.id, kind)}><Icon name="Plus" size={15} />{label}</button>;
  return (
    <Section title={isLanes ? "Lanes" : "Ways"}>
      <div data-wf-rows="">{step.ways.slice(0, count).map(row)}</div>
      {step.ways.slice(count).map((way, index) => row(way, count + index))}
      <div className="wf-panel__add">
        {step.kind === "if" && add("Otherwise if", "elseif")}
        {step.kind === "if" && !has("else") && add("Otherwise", "else")}
        {isLanes && add("Lane", "lane")}
        {isTry && !has("catch") && add("If it fails", "catch")}
      </div>
    </Section>
  );
}
