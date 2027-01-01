/**
 * The run in the place of the panel: how it goes, what went wrong, the last value, and its log. It says
 * only what the program told, and all its words come from `words.ts`.
 */
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@rightplace/ui";
import { calmed } from "../../../lib/run/calm.ts";
import type { RunDesk } from "../../../lib/run/desk.ts";
import type { LogLine } from "../../../lib/run/log.ts";
import { failedStep, hasChanged } from "../../../lib/run/marks.ts";
import type { Ways } from "../../../lib/run/program.ts";
import type { Result } from "../../../lib/run/result.ts";
import { CopyContextIcon } from "../../../lib/CopyContextIcon.js";
import { spotOf, type Spot } from "../../../lib/run/spot.ts";
import { isOver } from "../../../lib/run/types.ts";
import type { Question, Run, RunState } from "../../../lib/run/types.ts";
import {
  APPROVE, ASK_OTHER, askedForTool, BESIDE, CHANGED, CHOOSE, CHOOSE_FIRST, CHOOSE_HERE, COPY_ERROR, CUT_LINE, CUT_RESULT, fromWords, FULL, GO_TO_STEP, hiddenWords, isToGet, LAST_VALUE, leftOutWords, LOG, NOTHING_LOGGED, NOTHING_YET, OPEN_CODE, problemWords, reachedWords, REFUSE, resultWords, RUN, stateWords, WHAT_FOLLOWS,
} from "../../../lib/run/words.ts";
import { inPart, numbersOf } from "../../model/names.ts";
import type { Script } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditorValue } from "../../state/use-editor.ts";
import { Fail } from "../canvas/Card.tsx";
import { Icon } from "../Icon.tsx";
import { Thumb } from "../Thumb.tsx";
import { ResourceChoiceContext } from "../values/ToolFields.tsx";
import { useClock } from "../use-run.ts";
import { chunksOf } from "./chunks.ts";
import type { Chunk } from "./chunks.ts";
import { createFollow, STILL_MS } from "./follow.ts";
import { escapeToCanvas, useKeptFocus } from "./kept-focus.ts";
import { Get } from "./Get.tsx";
import { Section } from "./Section.tsx";
import "../panel.css";

const SIGNS: Record<RunState, string> = { starting: "Play", running: "Play", stopping: "Play", waiting: "UserCheck", done: "Check", failed: "CircleX", refused: "CircleX", stopped: "Square" };

export interface RunPanelProps {
  editor: CanvasEditor;
  desk: RunDesk;
  /** Shows a step, with its own panel. */
  onStep(id: string): void;
  /** Shows a line of the script. */
  onLine(line: number): void;
  onClose(): void;
  /** It fills the whole place of the editor. */
  isFull: boolean;
  onFull(isFull: boolean): void;
  /** Hands the error to an agent. */
  onCopyRun?(run: Run): void;
  /** The names of the agents that can be asked. */
  agents?: readonly string[];
  /** The way to the program when it is not on this computer. */
  program?: Ways;
  /** The person asked for the run already, so it begins once the program is there. */
  onReady?(): void;
}

export function RunPanel({ editor, desk, onStep, onLine, onClose, isFull, onFull, agents = [], program, onReady, onCopyRun }: RunPanelProps) {
  const from = performance.now();
  const calm = useMemo(() => calmed(desk.seen), [desk]);
  const seen = useSyncExternalStore(calm.subscribe, calm.get);
  // Of the first one there is nothing else to see until then.
  const run = seen ?? desk.get();
  // The log below is in the page by then.
  useLayoutEffect(() => calm.drawn(performance.now() - from));
  const script = useEditorValue(editor, (state) => state.script);
  const part = useEditorValue(editor, (state) => state.part);
  const now = useClock(run);
  const root = useRef<HTMLElement>(null);
  const focus = useKeptFocus(root);
  // It comes in the place of a field that had the cursor. Where no canvas takes the keys, it has them: ⌘. has to stop the run.
  useEffect(() => {
    const timer = setTimeout(() => {
      const { activeElement, body } = document;
      if (activeElement === null || activeElement === body) root.current?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  if (!run) return null;
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isFull || event.key !== "Escape" || event.defaultPrevented) return escapeToCanvas(event);
    event.preventDefault();
    event.stopPropagation();
    onFull(false);
  };
  const isBad = run.problem !== null;
  const began = run.from && desk.isOwn(run) && !hasChanged(run, script) ? numbersOf(script).get(run.from) : undefined;
  const about = [began === undefined ? "" : fromWords(String(began)), leftOutWords(run.leftOut), hasChanged(run, script) ? CHANGED : ""].filter(Boolean);
  return (
    <aside ref={root} className={isFull ? "wf-panel wf-panel--full" : "wf-panel"} aria-label={RUN} tabIndex={-1} onKeyDown={onKeyDown} {...focus}>
      <div className="wf-panel__head">
        <span className={isBad ? "wf-fail" : undefined}><Icon name={SIGNS[run.state]} size={16} /></span>
        <b className="wf-panel__title">{RUN}</b>
        <span className="wf-panel__space" />
        <span className="wf-panel__state">{stateWords(run, now)}</span>
        <button type="button" className="wf-head__button" title={isFull ? BESIDE : FULL} aria-label={isFull ? BESIDE : FULL} onClick={() => onFull(!isFull)}><Icon name={isFull ? "Minimize2" : "Maximize2"} /></button>
        <button type="button" className="wf-head__button" title="Close the run" aria-label="Close the run" onClick={onClose}><Icon name="X" /></button>
      </div>
      <div className="wf-panel__body wf-panel__body--run">
        <RunBody run={run} desk={desk} agents={agents}>
          {isBad && <Wrong run={run} script={script} part={part} isOwn={desk.isOwn(run)} onStep={onStep} onLine={onLine} onCopy={onCopyRun && (() => onCopyRun(run))} get={program && onReady && isToGet(run.problem!) && <Get key={run.id} ways={program} isComing={run.problem!.code === "downloading"} endedAt={run.endedAt} onReady={onReady} />} />}
          {about.length > 0 && <Section>{about.map((text) => <div key={text} className="wf-run-said">{text}</div>)}</Section>}
        </RunBody>
      </div>
    </aside>
  );
}

/** What a run asks, what came out of it and its log. `children` stand between: what else there is to say of it. */
export function RunBody({ run, desk, agents = [], children }: { run: Run; /** For one that can still be answered. */ desk?: RunDesk; agents?: readonly string[]; children?: ReactNode }) {
  const { question } = run;
  return (
    <>
      {desk && question?.to && <AgentAsked key={`${run.id} ${question.askedAt}`} run={run} desk={desk} agents={agents} />}
      {desk && question && !question.to && <Asked key={`${run.id} ${question.askedAt}`} question={question} onAnswer={(yes, askedAt) => desk.answer({ run: run.id, askedAt }, yes)} />}
      {run.tool?.asks && <Section><div className="wf-run-ask"><b>{askedForTool(run.tool.words)}</b></div></Section>}
      {children}
      {run.result && <LastValue key={run.id} result={run.result} />}
      {run.state !== "refused" && <Log key={`log ${run.id}`} run={run} />}
    </>
  );
}

/** What went wrong and where. In the panel of the step itself `more` stands in the place of all that leads there. */
export function Wrong({ run, script, part, isOwn, onStep, onLine, onSpot, onCopy, get, more }: { run: Run; script: Script; /** The part that is shown. */ part?: string; isOwn: boolean; onStep?(id: string): void; onLine?(line: number): void; /** Where the script is not open: opens it there. */ onSpot?(spot: Spot): void; /** Hands it to an agent. */ onCopy?(): void; /** The button for it. */ get?: ReactNode; more?: ReactNode }) {
  const { problem } = run;
  const spot = useMemo(() => (run.script ? spotOf(run.script, problem) : (run.spot ?? null)), [run.script, run.spot, problem]);
  if (!problem) return null;
  const { text, reason } = problemWords(problem);
  const { line } = problem;
  const step = failedStep(run, script, isOwn);
  // The line is one of the script that ran. After a change it says nothing about the step, which has moved.
  const isSame = !hasChanged(run, script);
  const go = onSpot && line > 0 ? () => onSpot(spot ?? { line, column: 0, code: "", step: "" }) : step !== null && onStep ? () => onStep(step) : isSame && line > 0 && onLine ? () => onLine(line) : undefined;
  const where = more ? "" : onSpot ? [spot?.step ? `step ${spot.step}` : "", line > 0 ? `line ${spot?.line ?? line}` : ""].filter(Boolean).join(", ") : [step === null ? "" : `step ${numbersOf(script).get(step)} ${inPart(script, step, part)}`.trim(), line > 0 && (isSame || step === null) ? `line ${spot?.line ?? line}` : ""].filter(Boolean).join(", ");
  return (
    <Section>
      <div className="wf-run-what">
        <Fail /><b>{text}</b>
        {onCopy && <><span className="wf-panel__space" /><button type="button" className="wf-head__button" title={COPY_ERROR} aria-label={COPY_ERROR} onClick={onCopy}><CopyContextIcon size={16} /></button></>}
      </div>
      {reason && <div className="wf-run-why">{reason}</div>}
      {get}
      {spot && !more && spot.code !== "" && (
        <button type="button" className="wf-run-line" disabled={!go} title={go && GO_TO_STEP} onClick={go}><span>{spot.line}</span><span>{spot.code}</span></button>
      )}
      {(where || more) && (
        <div className="wf-run-where">
          {where && <span>{where[0].toUpperCase() + where.slice(1)}</span>}
          {more || (go && <button type="button" className="wf-link" onClick={go}>{onSpot || (step !== null && onStep) ? GO_TO_STEP : OPEN_CODE}</button>)}
        </div>
      )}
    </Section>
  );
}

/** As long as a second press of a double click takes, and a little more. */
const LOOK_FIRST_MS = 700;

/** What a step asks the person. The run waits for the button. Give it a `key` of its own for each question. */
export function Asked({ question: { text, detail, askedAt, choose }, around = "", onAnswer }: { question: Question; /** What stands around it. When that changes, another question may have moved under the pointer. */ around?: string; onAnswer(answer: boolean | string, askedAt: number): Promise<boolean> }) {
  // A press that was meant for the question before must not answer this one, and one press is enough.
  const [isReady, setReady] = useState(false);
  const draw = useContext(ResourceChoiceContext);
  const [chosen, setChosen] = useState("");
  // Before it is drawn at its new place.
  useLayoutEffect(() => {
    setReady(false);
    const timer = setTimeout(() => setReady(true), LOOK_FIRST_MS);
    return () => clearTimeout(timer);
  }, [around]);
  const answer = (yes: boolean | string) => {
    setReady(false);
    // It is still here when it could not be saved.
    void onAnswer(yes, askedAt).then((isTaken) => isTaken || setReady(true));
  };
  return (
    <Section>
      <div className="wf-run-ask"><b>{text}</b>{detail && <div>{detail}</div>}</div>
      {choose !== undefined && <div className="wf-run-ask__choose">{draw ? draw({ value: chosen, types: [choose], label: CHOOSE, onValue: setChosen }) : CHOOSE_HERE}</div>}
      <div className="wf-run-ask__buttons">
        <Button disabled={!isReady || (choose !== undefined && chosen === "")} title={choose !== undefined && chosen === "" ? CHOOSE_FIRST : undefined} onClick={() => answer(choose === undefined ? true : chosen)}>{APPROVE}</Button>
        <Button variant="outline" disabled={!isReady} onClick={() => answer(false)}>{REFUSE}</Button>
      </div>
      <div className="wf-run-said">{WHAT_FOLLOWS}</div>
    </Section>
  );
}

/** A question that an agent has, or can not get. Until then the person can go another way. */
function AgentAsked({ run, desk, agents }: { run: Run; desk: RunDesk; agents: readonly string[] }) {
  const { text, askedAt, to } = run.question!;
  const { agent } = to!;
  const asked = { run: run.id, askedAt, turn: to!.turn };
  const others = agents.filter((name) => name !== agent);
  return (
    <Section>
      <div className="wf-run-ask"><b>{agent}</b><div>{text}</div></div>
      <div className="wf-run-said">{reachedWords(agent, run.reached ?? "asking")}</div>
      <div className="wf-run-ask__buttons">
        {others.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline">{ASK_OTHER}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start">{others.map((name) => <DropdownMenuItem key={name} onSelect={() => desk.askOther(asked, name)}>{name}</DropdownMenuItem>)}</DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </Section>
  );
}

function LastValue({ result }: { result: Result }) {
  const { text, isWords } = useMemo(() => resultWords(result), [result]);
  return (
    <Section title={LAST_VALUE}>
      {isWords ? <div className="wf-run-said">{text}</div> : (
        <div className="wf-run-box">
          <div className="wf-run-value" tabIndex={0} role="group" aria-label={LAST_VALUE}>{text}</div>
          <Thumb />
        </div>
      )}
      {result.isCut && <div className="wf-run-note">{CUT_RESULT}</div>}
    </Section>
  );
}

function Log({ run }: { run: Run }) {
  const { lines } = run;
  const chunks = useMemo(() => chunksOf(lines), [lines]);
  const box = useRef<HTMLDivElement>(null);
  /** The newest line stays in sight until one looks further up; then the line one reads stays where it is. */
  const reading = useRef<{ row: HTMLElement; top: number } | null>(null);
  const [follow] = useState(createFollow);
  const note = (element: HTMLElement) => {
    const row = rowAt(element);
    reading.current = row && { row, top: topIn(element, row) };
  };
  /** Brings the newest line into sight, or the line one reads back to its place. */
  const settle = useCallback(() => {
    const element = box.current;
    if (!element) return;
    const { current: at } = reading;
    if (follow.isMoving(element.scrollTop, performance.now())) {
      // Lines that were dropped above moved it on. It is not pulled back under somebody's fingers.
      if (at) note(element);
    } else if (!at) element.scrollTop = element.scrollHeight;
    else if (at.row.isConnected) {
      const off = topIn(element, at.row) - at.top;
      if (Math.abs(off) >= 1) element.scrollTop += off;
    }
    follow.placed(element.scrollTop, endOf(element), performance.now());
  }, [follow]);
  useLayoutEffect(settle, [chunks, settle]);
  // The last line may have come while one was scrolling. Then no other one asks for it any more.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onMove = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(settle, STILL_MS + 20);
  };
  const onTouch = () => {
    follow.touched(performance.now());
    onMove();
  };
  const onScroll = () => {
    const element = box.current!;
    const isMoving = follow.isMoving(element.scrollTop, performance.now());
    if (follow.scrolled(element.scrollTop, endOf(element), performance.now())) reading.current = null;
    else note(element);
    if (isMoving) onMove();
  };
  return (
    <section className="wf-panel__section wf-run-log">
      <h4 className="wf-panel__heading">{LOG}</h4>
      {run.hidden > 0 && <div className="wf-run-said">{hiddenWords(run.hidden)}</div>}
      {lines.length === 0 ? <div className="wf-run-said">{isOver(run) ? NOTHING_LOGGED : NOTHING_YET}</div> : (
        <div className="wf-run-box">
          <div ref={box} className="wf-run-lines" tabIndex={0} role="group" aria-label={LOG} onScroll={onScroll} onWheel={onTouch} onKeyDown={onTouch}>
            {chunks.map((chunk) => <Some key={chunk.key} chunk={chunk} />)}
          </div>
          <Thumb />
        </div>
      )}
    </section>
  );
}

/** Some neighbouring lines. Only those at the two ends change while the workflow runs. */
const Some = memo(function Some({ chunk: { lines } }: { chunk: Chunk }) {
  return <div className="wf-run-lines__some">{lines.map((line) => <Line key={line.number} line={line} />)}</div>;
}, (before, after) => before.chunk.first === after.chunk.first && before.chunk.last === after.chunk.last);

const Line = memo(function Line({ line: { kind, text, isCut } }: { line: LogLine }) {
  // A line without a letter in it is still a line.
  const words = <>{text === "" ? " " : text}{isCut && <span className="wf-run-lines__rest"> … {CUT_LINE}</span>}</>;
  return kind === "log" ? <div className="wf-run-lines__one" data-line>{words}</div> : (
    <div className="wf-run-lines__one wf-run-lines__one--warning" data-line>
      <span className="wf-warn"><Icon name="TriangleAlert" size={15} /></span>
      <span>{words}</span>
    </div>
  );
});

const endOf = (box: HTMLElement): number => box.scrollHeight - box.clientHeight;
const topIn = (box: HTMLElement, row: HTMLElement): number => row.getBoundingClientRect().top - box.getBoundingClientRect().top;

/** The first line in sight. */
function rowAt(box: HTMLElement): HTMLElement | null {
  const { top } = box.getBoundingClientRect();
  const isIn = (one: HTMLElement) => one.getBoundingClientRect().bottom > top;
  const some = ([...box.children] as HTMLElement[]).find(isIn);
  return (some && ([...some.children] as HTMLElement[]).find(isIn)) ?? null;
}
