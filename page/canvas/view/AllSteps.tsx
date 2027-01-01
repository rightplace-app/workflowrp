/**
 * All steps there are, to look through and not only to be found by name: the groups on the left, the steps
 * of one group as the sentences they will be, and what the marked one does on the right. It is opened from
 * the list of the card for a new step and from the menu of the empty canvas, and adds at that place.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { Modal } from "@rightplace/ui";
import { find } from "../model/catalog.ts";
import type { CatalogStep } from "../model/catalog.ts";
import { draftSentence } from "../model/sentence.ts";
import type { Atom, Ctx } from "../model/sentence.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { exampleOf, groupAfter, headId, SECTIONS, stepGroups, stepsIn, valuesOf } from "./all-steps.ts";
import { Piece, whereOf } from "./canvas/AddList.tsx";
import { editorKeyOf } from "./canvas/keys.ts";
import type { EditorKeyId } from "./canvas/keys.ts";
import { Icon } from "./Icon.tsx";
import { isComposing } from "./StepList.tsx";
import { ToolAbout } from "./panel/ToolAbout.tsx";
import { Thumb } from "./Thumb.tsx";
import type { CanvasControls } from "./use-go-about.tsx";
import { KEEP } from "./values/spots.ts";
import { KEEP_FOCUS } from "./values/ValueInput.tsx";
import "./all-steps.css";

export interface AllStepsProps {
  ctx: Ctx;
  /** Adds this step of the catalog. */
  onAdd(entry: string): void;
  /** ⌘↩ and ⌘. count here, too. True when it did something. */
  onKey(key: EditorKeyId): boolean;
  /** The headings that are folded. */
  folded: ReadonlySet<string>;
  onFold(id: string): void;
  /** What stands below "Applets" while there are none: they are still read, or why they are not there. */
  noApplets?: string;
  onClose(): void;
}

const rowId = (at: number): string => `wf-all-${at}`;
/** So many rows go by with one press of Page Down. */
const JUMP = 10;

export function AllSteps({ ctx, onAdd, onKey, folded, onFold, noApplets, onClose }: AllStepsProps) {
  const groups = useMemo(() => stepGroups(ctx.catalog), [ctx.catalog]);
  const count = groups.reduce((sum, group) => sum + group.count, 0);
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(0);
  const [marked, setMarked] = useState(0);
  /** With "←" the arrows go through the groups, until "→" or Enter. */
  const [isInGroups, setInGroups] = useState(false);

  const text = typed.trim();
  const hits = useMemo(() => (text === "" ? null : find(ctx.catalog, text)), [ctx.catalog, text]);
  const rows = hits ?? stepsIn(groups[shown], folded);
  const at = Math.min(marked, rows.length - 1);
  const now = rows[at];

  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  useInSight(list, at, rows);
  useInSight(left, shown, groups);

  const type = (next: string) => {
    setTyped(next);
    setMarked(0);
    setInGroups(false);
  };
  const show = (group: number) => {
    setShown(group);
    setMarked(0);
    setTyped("");
  };
  const add = (step: CatalogStep | undefined) => {
    if (!step) return;
    onClose();
    onAdd(step.id);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // None of these keys may reach the editor below, and none counts while a word is being composed.
    event.stopPropagation();
    if (isComposing(event)) return;
    const key = editorKeyOf(event);
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: JUMP, PageUp: -JUMP }[event.key];
    if (key !== null && key !== "keys" && onKey(key)) onClose();
    else if (event.key === "Escape") onClose();
    // On a button Enter and the space bar press that button.
    else if (event.target !== field.current) return;
    else if (event.key === "Enter") {
      if (event.repeat) return event.preventDefault();
      isInGroups ? setInGroups(false) : add(now);
    } else if (by !== undefined && isInGroups) show(groupAfter(groups, folded, shown, by) ?? shown);
    else if (by !== undefined && rows.length > 0) setMarked(Math.abs(by) === 1 ? (at + by + rows.length) % rows.length : Math.max(0, Math.min(rows.length - 1, at + by)));
    // In a text these two go through its letters.
    else if (event.key === "ArrowLeft" && typed === "") setInGroups(true);
    else if (event.key === "ArrowRight" && isInGroups) setInGroups(false);
    else return;
    event.preventDefault();
  };

  let next = 0;
  const row = (step: CatalogStep): ReactNode => {
    const index = next++;
    return (
      <div key={step.id} id={rowId(index)} role="option" aria-selected={index === at} className={`wf-all__row${index === at ? (isInGroups ? " is-quiet" : " is-marked") : ""}`} title={step.help} onClick={() => (setMarked(index), setInGroups(false))} onDoubleClick={() => add(step)}>
        <Icon name={step.icon} size={15} />
        <span className="wf-all__words"><Words step={step} values={{}} /></span>
        {hits && <span className="wf-all__quiet">{whereOf(step)}</span>}
      </div>
    );
  };
  const groupRow = (group: (typeof groups)[number], index: number): ReactNode => {
    const isShown = hits === null && index === shown;
    return (
      <div key={group.name} role="option" aria-selected={isShown} className={`wf-all__group${isShown ? (isInGroups ? " is-marked" : " is-quiet") : ""}`} onClick={() => (show(index), setInGroups(false))}>
        <Icon name={group.icon} size={15} /><span className="wf-all__words">{group.name}</span><span className="wf-all__quiet">{group.count}</span>
      </div>
    );
  };

  const title = (id: string, name: string): ReactNode => (
    <button type="button" className="wf-all__title wf-all__fold" aria-expanded={!folded.has(id)} onClick={() => onFold(id)}><Icon name={folded.has(id) ? "ChevronRight" : "ChevronDown"} size={14} />{name}</button>
  );

  return (
    <Modal open onClose={onClose} aria-label="All steps" className="wf-all" maxWidth="min(980px, 100vw - 32px)" height="min(700px, 100vh - 32px)" maxHeight="none">
      {/* The card for the new step stays open below, with what was typed in it. */}
      <div className="wf-all__inside" onKeyDown={onKeyDown} {...KEEP}>
        <div className="wf-all__head">
          <Icon name="Search" />
          <input
            ref={field} value={typed} placeholder={`Find among ${count} steps`} aria-label="Find a step" role="combobox" aria-expanded="true" aria-controls="wf-all-steps"
            aria-activedescendant={now ? rowId(at) : undefined} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} onChange={(event) => type(event.target.value)}
          />
          <button type="button" className="wf-all__close" title="Close" aria-label="Close" onClick={onClose}><Icon name="X" /></button>
        </div>
        <div className="wf-all__body" {...KEEP_FOCUS}>
          <div className="wf-all__side">
            <div ref={left} className="wf-all__scroll" role="listbox" aria-label="Groups">
              {SECTIONS.map(({ id, name, has }) => <div key={id} role="group" aria-label={name}>{title(id, name)}{!folded.has(id) && groups.map((group, index) => has(group) && groupRow(group, index))}{id === "applets" && !folded.has(id) && !groups.some(has) && <div className="wf-all__none">{noApplets ?? "No installed Applet has tools."}</div>}</div>)}
            </div>
            <Thumb />
          </div>
          <div className="wf-all__middle">
            <div ref={list} className="wf-all__scroll" role="listbox" id="wf-all-steps" aria-label="Steps">
              {hits ? (hits.length > 0 ? hits.map(row) : <div className="wf-all__none">Nothing is called “{text}”.</div>)
                : groups[shown].heads.map(({ name, steps }) => <div key={name} role="group" aria-label={name || groups[shown].name}>{name && title(headId(groups[shown].name, name), name)}{!folded.has(headId(groups[shown].name, name)) && steps.map(row)}</div>)}
            </div>
            <Thumb />
          </div>
          <div className="wf-all__about">{now && <About step={now} />}</div>
        </div>
        <div className="wf-all__foot">
          <span><kbd>↑</kbd><kbd>↓</kbd>Choose</span>
          {typed === "" && <span>{isInGroups ? <><kbd>→</kbd>Steps</> : <><kbd>←</kbd>Groups</>}</span>}
          <button type="button" className="wf-all__button" onClick={onClose}>Cancel</button>
          <button type="button" className="wf-all__button wf-all__button--main" disabled={!now} onClick={() => add(now)}>Add this step</button>
        </div>
      </div>
    </Modal>
  );
}

export interface AllStepsDesk {
  editor: CanvasEditor;
  root: RefObject<HTMLElement | null>;
  canvas: RefObject<CanvasControls | null>;
  onKey(key: EditorKeyId): boolean;
  /** The tools of the installed Applets: read again each time the window opens. */
  tools?: { again(): void; none: string };
  /** The headings the person had folded the last time, and where they are kept. */
  folded: readonly string[];
  onFolded(folded: string[]): void;
}

/** The window for the editor: `open` shows it. When nothing was added, the keys go back to where they were. */
export function useAllSteps({ editor, root, canvas, onKey, tools, folded: before, onFolded }: AllStepsDesk): { open(): void; window: ReactNode } {
  const [isOpen, setOpen] = useState(false);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set(before));
  const fold = (id: string) => {
    const next = new Set(folded);
    if (!next.delete(id)) next.add(id);
    setFolded(next);
    onFolded([...next]);
  };
  const home = useRef<Element | null>(null);
  const open = useCallback(() => {
    home.current = document.activeElement;
    tools?.again();
    setOpen(true);
  }, [tools]);
  const close = useCallback(() => setOpen(false), []);
  useLayoutEffect(() => {
    if (isOpen || home.current === null) return;
    const to = home.current;
    home.current = null;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    // The row of a menu is gone by now.
    (root.current?.contains(to) ? (to as HTMLElement) : root.current?.querySelector<HTMLElement>(".wf-canvas__view"))?.focus({ preventScroll: true });
  }, [isOpen, root]);
  const add = (entry: string) => {
    if (!editor.get().adding) {
      editor.choose(null);
      canvas.current?.desk().run("below");
    }
    if (editor.get().adding) editor.pick(entry);
  };
  return { open, window: isOpen && <AllSteps ctx={editor.ctx()} onAdd={add} onKey={onKey} folded={folded} onFold={fold} noApplets={tools?.none} onClose={close} /> };
}

/** What is marked is always to be seen, and the first one with the heading above it. */
function useInSight(around: RefObject<HTMLDivElement | null>, at: number, of: unknown): void {
  useLayoutEffect(() => {
    const box = around.current;
    const row = box?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!box || !row) return;
    const [top, bottom] = [row.offsetTop, row.offsetTop + row.offsetHeight];
    if (at <= 0) box.scrollTop = 0;
    else if (top < box.scrollTop + 30) box.scrollTop = top - 30;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 6;
  }, [around, at, of]);
}

function Words({ step, values }: { step: CatalogStep; values: Record<string, string> }) {
  return draftSentence(step, values).atoms.map((atom, index) => <Value key={index} atom={atom} />);
}

const Value = ({ atom }: { atom: Atom }) => (atom.t === "n" || atom.t === "v" ? <span className={`wf-pill wf-pill--${atom.t === "n" ? "name" : "value"}`}>{atom.s}</span> : <Piece atom={atom} />);

/** The step as it will stand on the canvas. */
function Card({ step, values, isNew }: { step: CatalogStep; values: Record<string, string>; isNew: boolean }) {
  return (
    <div className={`wf-all__card${isNew ? " wf-all__card--new" : ""}`}>
      <div className="wf-all__sentence"><span className="wf-all__icon"><Icon name={step.icon} size={14} /></span><span><Words step={step} values={values} /></span></div>
      {step.gives && step.result && <div className="wf-all__result"><Icon name="ArrowRight" size={14} /><span className="wf-pill wf-pill--name">${step.result}</span></div>}
    </div>
  );
}

function About({ step }: { step: CatalogStep }) {
  const example = exampleOf(step);
  const isCode = step.module !== "core";
  return (
    <>
      <Card step={step} values={{}} isNew />
      <div className="wf-all__name">{step.name}</div>
      <p className="wf-all__help">{step.help}</p>
      <dl className="wf-all__values">
        {valuesOf(step).map(({ key, name, help, required }) => <div key={key}><dt>{name}</dt><dd>{help}{!required && <span className="wf-all__quiet"> (can stay empty)</span>}</dd></div>)}
        {step.returns && <div><dt>gives</dt><dd>{step.returns}</dd></div>}
        {isCode && <div><dt>in Code</dt><dd>{step.id}</dd></div>}
      </dl>
      {step.tool && <ToolAbout tool={step.tool} />}
      {example && <><div className="wf-all__title wf-all__title--about">For example</div><Card step={step} values={example} isNew={false} /></>}
    </>
  );
}
