/**
 * The step list: the part that is shown, as one line for each step. It has the sentences, the selection
 * and the folds of the canvas, because both read the same editor. The field above it finds a step by
 * words, or by a `$name`: then all who make it and all who read it are listed and marked on the canvas, too.
 */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import type { RunDesk } from "../../lib/run/desk.ts";
import type { RunMarks } from "../../lib/run/marks.ts";
import { INSIDE } from "../../lib/run/words.ts";
import { fixesOf } from "../layout/fixes.ts";
import type { Ctx } from "../model/sentence.ts";
import type { Script } from "../model/types.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { useEditorValue } from "../state/use-editor.ts";
import { commandOf } from "./canvas/keys.ts";
import type { CommandId } from "./canvas/keys.ts";
import { DragRow, DropRow } from "./canvas/DragRow.tsx";
import { Bad } from "./canvas/Signs.tsx";
import { NO_SIGNS, useSigns } from "./canvas/signs.ts";
import type { Signs } from "./canvas/signs.ts";
import { useListDrag } from "./canvas/use-list-drag.ts";
import { hitsOf } from "./hits.ts";
import type { HitStore } from "./hits.ts";
import { Icon } from "./Icon.tsx";
import { cutAt, findRows, heightOf, listRows, rowOf, ROW, wordsOf } from "./list-rows.ts";
import type { Found, ListRow } from "./list-rows.ts";
import { runHere } from "./panel/commands.ts";
import { watchSight } from "./sight.ts";
import { useRunPlace } from "./use-run.ts";
import { stepKey } from "./step-keys.ts";
import { Thumb } from "./Thumb.tsx";

/** So much above and below what is in sight is drawn as well. */
const MARGIN = 400;
const PAD = 6;

/** A word that is still being composed (Korean, Japanese, Chinese) takes the keys itself. WebKit says so for its last key only with the number 229. */
export const isComposing = (event: KeyboardEvent): boolean => event.nativeEvent.isComposing || event.keyCode === 229;

const isStep = (row: ListRow): boolean => row.kind === "step" || row.kind === "draft";

const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);
/** Of what was found. Headings are only counted when no step was found. */
const countOf = ({ count, headings }: Found): string => (count > 0 || headings === 0 ? nSteps(count) : headings === 1 ? "1 heading" : `${headings} headings`);

export interface StepListProps {
  editor: CanvasEditor;
  ctx: Ctx;
  /** The cursor is wanted in the search field; `onSeek` says that it is there. */
  seek?: boolean;
  onSeek?(): void;
  /** The canvas beside the list. A bar at the edge of the list shows what is in sight there. */
  canvas?: HTMLElement | null;
  /** Where the last run went wrong. */
  runMarks?: RunMarks | null;
  run?: RunDesk;
  /** Nothing is left to clear here: Escape leads back from the picture of the whole part. False when there is nothing to go back from. */
  onBack?(): boolean;
  /** Gets what was found, for the canvas. */
  hits?: HitStore;
}

/** The commands that need a step and no canvas. */
const OF_STEPS: ReadonlySet<CommandId> = new Set<CommandId>(["edit", "title", "above", "below", "group", "open", "pasteAbove"]);

export function StepList({ editor, ctx, seek = false, onSeek, canvas = null, runMarks = null, run: runDesk, onBack, hits }: StepListProps) {
  const partId = useEditorValue(editor, (state) => state.part);
  const chosen = useEditorValue(editor, (state) => state.chosen);
  const cursor = useEditorValue(editor, (state) => state.cursor);
  const folds = useEditorValue(editor, (state) => state.folds);
  const unfinished = useEditorValue(editor, (state) => state.unfinished);
  const finding = useEditorValue(editor, (state) => state.finding);
  const part = ctx.script.parts.find((one) => one.id === partId) ?? ctx.script.parts[0];

  /* ---------------------------------------------------------- the search */

  const [typed, setTyped] = useState("");
  // Typing stays quick in a long workflow: the rows follow a moment later.
  const looked = useDeferredValue(typed);
  const found = useMemo<Found | null>(() => (looked.trim() === "" ? null : findRows(ctx, part, unfinished, looked)), [ctx, part, unfinished, looked]);
  const all = useMemo(() => listRows(ctx, part, folds, unfinished), [ctx, part, folds, unfinished]);
  const rows = found?.rows ?? all;
  const name = found?.name?.name ?? null;
  // The name that is looked for is one thing for the list and the canvas. It can also be asked for elsewhere, or get another name.
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (looked !== typed || told.current === name) return;
    told.current = name;
    editor.find(name);
  }, [editor, name, looked, typed]);
  useEffect(() => {
    if (finding === told.current) return;
    told.current = finding;
    setTyped(finding ?? "");
  }, [finding]);
  useEffect(() => hits?.set(found && hitsOf(found)), [hits, found]);
  // The marks go with the list.
  useEffect(() => () => {
    if (told.current !== null) editor.find(null);
    hits?.set(null);
  }, [editor, hits]);

  /* ------------------------------------------------- what is in sight */

  const box = useRef<HTMLDivElement>(null);
  const [sight, setSight] = useState({ top: 0, height: 1200 });
  const tops = useMemo(() => {
    let top = PAD;
    const list = rows.map((row) => {
      const at = top;
      top += heightOf(row);
      return at;
    });
    return { list, end: top + PAD };
  }, [rows]);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const look = () => setSight((now) => {
      const { scrollTop: top, clientHeight: height } = element;
      return Math.abs(now.top - top) < MARGIN / 2 && now.height === height ? now : { top, height };
    });
    look();
    element.addEventListener("scroll", look, { passive: true });
    const watcher = new ResizeObserver(look);
    watcher.observe(element);
    return () => {
      element.removeEventListener("scroll", look);
      watcher.disconnect();
    };
  }, []);
  const isNear = (index: number) => tops.list[index] + ROW > sight.top - MARGIN && tops.list[index] < sight.top + sight.height + MARGIN;

  // The chosen step is brought into sight, wherever it was chosen, and only as far as needed.
  const marked = cursor === null ? -1 : rowOf(rows, ctx.script, cursor);
  const markedTop = marked < 0 ? null : tops.list[marked];
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || markedTop === null) return;
    const { scrollTop, clientHeight } = element;
    if (markedTop - ROW < scrollTop) element.scrollTop = Math.max(0, markedTop - ROW);
    else if (markedTop + 2 * ROW > scrollTop + clientHeight) element.scrollTop = markedTop + 2 * ROW - clientHeight;
    // Not after every change of the rows: folding must not move the list under the pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, partId]);

  // What was found by a search does not stand in its order, so nothing is moved there.
  const { drag, dragging, ghosts, places } = useListDrag({ editor, box, script: ctx.script, part: part.id, rows, tops: tops.list, still: found !== null });

  /* ------------------------------------------------------------ actions */

  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!seek) return;
    field.current?.focus();
    field.current?.select();
    onSeek?.();
  }, [seek, onSeek]);
  /** Which of the hits one is at: "14 of 300". */
  const hitAt = useMemo(() => (found && cursor !== null ? found.rows.filter(isStep).findIndex((row) => "id" in row && row.id === cursor) : -1), [found, cursor]);
  /** In what was found, the arrows go from hit to hit. When only headings have the words, to those. */
  const goHit = (by: 1 | -1) => {
    const steps = rows.filter(isStep);
    const hits = (steps.length > 0 ? steps : rows.filter((row) => row.kind === "section")) as { id: string }[];
    if (hits.length === 0) return;
    const at = hits.findIndex((row) => row.id === editor.get().cursor);
    editor.choose(hits[at < 0 ? (by > 0 ? 0 : hits.length - 1) : (at + by + hits.length) % hits.length].id);
  };
  const press = (event: MouseEvent, id: string) => !drag.wasDrag() && editor.choose(id, event.shiftKey ? "range" : event.metaKey || event.ctrlKey ? "add" : "only");
  const clear = () => {
    setTyped("");
    box.current?.focus();
  };

  const onFieldKey = (event: KeyboardEvent) => {
    if (isComposing(event)) return;
    if (event.key === "Enter") goHit(event.shiftKey ? -1 : 1);
    else if (event.key === "ArrowDown") goHit(1);
    else if (event.key === "ArrowUp") goHit(-1);
    else if (event.key === "Escape") typed === "" && onBack?.() ? undefined : clear();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  /** Enter, F2 and the others of the canvas do the same here. What is typed then, is typed in the panel. */
  const commandKey = (event: KeyboardEvent) => {
    const { key, code, metaKey, ctrlKey, altKey, shiftKey } = event;
    const command = commandOf({ key, code, metaKey, ctrlKey, altKey, shiftKey });
    if (!command || !OF_STEPS.has(command)) return null;
    return () => {
      if (command === "edit" || command === "title") editor.setPanel(true);
      runHere(editor, command);
    };
  };

  const onListKey = (event: KeyboardEvent) => {
    if (isComposing(event) || event.defaultPrevented) return;
    const isPlain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    const run = found && isPlain && (event.key === "ArrowDown" || event.key === "ArrowUp") ? () => goHit(event.key === "ArrowDown" ? 1 : -1)
      : isPlain && event.key === "Escape" && typed !== "" ? clear
      : isPlain && event.key === "Escape" && onBack?.() ? () => undefined
      : stepKey(editor, event) ?? commandKey(event);
    if (!run) return;
    event.preventDefault();
    event.stopPropagation();
    run();
  };

  const fixes = fixesOf(ctx);
  const failed = (id: string) => (runMarks?.step === id ? runMarks.words : runMarks?.around.has(id) ? INSIDE : undefined);
  const signs = useSigns(editor);
  const on = new Set(chosen);
  return (
    <aside className="wf-list" aria-label="Step list">
      <div className="wf-list__find">
        <Icon name="Search" />
        <input
          ref={field}
          className="wf-list__field"
          aria-label="Find a step"
          placeholder="Find a step, a value, a $name"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={onFieldKey}
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        />
        {found && <span className="wf-list__count" role="status">{hitAt < 0 ? countOf(found) : `${hitAt + 1} of ${found.count}`}</span>}
        {typed !== "" && <button type="button" className="wf-list__clear" aria-label="Clear the search" title="Clear the search" onClick={clear}><Icon name="X" /></button>}
      </div>
      {found?.name && (
        <div className="wf-list__legend">
          <span><i className="wf-swatch wf-swatch--made" />makes it {found.name.made}</span>
          <span><i className="wf-swatch wf-swatch--read" />reads it {found.name.read}</span>
          <span><i className="wf-swatch wf-swatch--both" />both {found.name.both}</span>
        </div>
      )}
      <div
        ref={box}
        className={dragging ? "wf-list__rows wf-list__rows--dragging" : "wf-list__rows"}
        role="tree"
        aria-label="Steps"
        aria-multiselectable
        aria-activedescendant={marked >= 0 ? `wf-row-${rows[marked].key}` : undefined}
        tabIndex={0}
        onKeyDown={onListKey}
        onPointerDown={(event) => drag.down(event.nativeEvent)}
      >
        {rows.length === 0 && <p className="wf-list__none">{found ? "No step has this." : "No steps yet."}</p>}
        <div className="wf-list__all" style={{ height: rows.length === 0 ? 0 : tops.end }}>
          {canvas && !found && <Sight canvas={canvas} rows={rows} tops={tops.list} />}
          {runDesk && <RunningRow run={runDesk} script={ctx.script} rows={rows} tops={tops.list} />}
          {dragging && places && <DropRow drag={drag} places={places} />}
          {rows.map((row, index) => (isNear(index) || index === marked) && (
            <Row
              key={row.key} row={row} top={tops.list[index]} ctx={ctx} looked={looked} isOn={!dragging && row.kind !== "words" && row.kind !== "way" && on.has(row.id)}
              {...(row.kind === "words" || row.kind === "section" ? NO_SIGNS : signs(row.id, row.kind === "way" ? row.folded : row.kind === "step" && row.fold === "folded"))}
              ghost={row.kind !== "words" && ghosts.has(row.kind === "way" ? row.block : row.id)}
              fix={row.kind === "step" ? fixes.get(row.id) : undefined} failed={row.kind === "step" || (row.kind === "way" && row.folded) ? failed(row.id) : undefined} onPress={press} onFold={(id, folded) => (folded ? editor.unfold(id) : editor.fold(id))}
            />
          ))}
        </div>
      </div>
      <Thumb />
      {dragging && <DragRow drag={drag} rows={all} ctx={ctx} unfinished={unfinished} />}
    </aside>
  );
}

/** From the first to the last row whose step the canvas shows. It is drawn alone, because the canvas moves often. */
function Sight({ canvas, rows, tops }: { canvas: HTMLElement; rows: readonly ListRow[]; tops: readonly number[] }) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => watchSight(canvas, (next) => setIds((now) => (now.size === next.size && [...next].every((id) => now.has(id)) ? now : next))), [canvas]);
  const seen = (row: ListRow) => (row.kind === "step" || row.kind === "draft") && ids.has(row.id);
  const first = rows.findIndex(seen);
  if (first < 0) return null;
  const last = rows.findLastIndex(seen);
  return <div className="wf-list__sight" aria-hidden="true" style={{ top: tops[first], height: tops[last] + ROW - tops[first] }} />;
}

/** The row of the step the run is at, or of the folded block around it. Drawn alone, as it goes from step to step. */
function RunningRow({ run, script, rows, tops }: { run: RunDesk; script: Script; rows: readonly ListRow[]; tops: readonly number[] }) {
  const place = useRunPlace(run, script);
  if (!place?.step) return null;
  const isAt = (id: string) => rows.findIndex((row) => (row.kind === "step" || row.kind === "way") && row.id === id);
  const at = [place.step, ...place.around].map(isAt).find((index) => index >= 0);
  if (at === undefined) return null;
  return <div className={place.isWaiting ? "wf-list__running wf-list__running--waiting" : "wf-list__running"} aria-hidden="true" style={{ top: tops[at], height: heightOf(rows[at]) }} />;
}

interface RowProps extends Signs {
  row: ListRow;
  top: number;
  ctx: Ctx;
  looked: string;
  isOn: boolean;
  /** It is being dragged. This is the place it left. */
  ghost: boolean;
  fix: string | undefined;
  /** What went wrong here in the last run. */
  failed: string | undefined;
  onPress(event: MouseEvent, id: string): void;
  onFold(id: string, folded: boolean): void;
}

function Row({ row, top, ctx, looked, isOn, ghost, fix, failed, news, unsaved, onPress, onFold }: RowProps) {
  const place = { top, height: heightOf(row) };
  const depth = "depth" in row ? row.depth : 0;
  const indent = Array.from({ length: depth }, (_, index) => <span key={index} className="wf-row__in" />);
  const id = `wf-row-${row.key}`;
  if (row.kind === "section") {
    return (
      <div id={id} role="treeitem" aria-level={1} aria-selected={isOn} className={`wf-row wf-row--section${isOn ? " wf-row--on" : ""}`} style={place} title={row.text} onClick={(event) => onPress(event, row.id)}>
        <span className="wf-row__text">{marks(row.text, looked)}</span>
      </div>
    );
  }
  if (row.kind === "way" || row.kind === "words") {
    const isFolded = row.kind === "way" && row.folded;
    return (
      <div id={id} role={isFolded ? "treeitem" : "none"} aria-level={isFolded ? depth + 1 : undefined} aria-expanded={isFolded ? false : undefined} className={ghost ? "wf-row wf-row--way wf-row--ghost" : "wf-row wf-row--way"} style={place} title={row.text}>
        <span className="wf-row__number" />
        {indent}
        {isFolded && <Fold folded onPress={() => onFold(row.id, true)} />}
        <span className="wf-row__text">{marks(row.text, looked)}</span>
        {news && <span className="wf-row__news" title={news.tip}><Icon name="Bot" size={15} /></span>}
        <Bad failed={failed ?? ""} unsaved={unsaved} />
      </div>
    );
  }
  const words = wordsOf(row, ctx);
  const fold = row.kind === "step" ? row.fold : null;
  const use = row.kind === "step" ? row.use : null;
  // A step that makes the name does not always say it in its sentence. One has to see why it was found.
  const makes = words.result && (use === "made" || use === "both" || (!use && cutAt(words.result, looked).length > 1)) ? words.result : null;
  const said = [row.kind === "step" ? `Step ${row.number}` : "", words.all, words.isOff ? "Turned off" : "", news?.tip, unsaved, failed ? `In the last run: ${failed}` : "", fix ?? ""].filter(Boolean).join(". ");
  return (
    <div
      id={id} role="treeitem" aria-level={depth + 1} aria-selected={isOn} aria-expanded={fold === null ? undefined : fold === "open"} aria-label={said}
      className={["wf-row", isOn && "wf-row--on", row.kind === "draft" && "wf-row--draft", words.isOff && "wf-row--off", ghost && "wf-row--ghost"].filter(Boolean).join(" ")}
      style={place} title={words.all} data-rp-id={row.id} data-rp-type="workflow.step" data-rp-label={words.all} onClick={(event) => onPress(event, row.id)}
    >
      <span className="wf-row__number">{row.kind === "step" ? row.number : ""}</span>
      {indent}
      {fold === null ? <Icon name={words.icon} size={15} /> : <Fold folded={fold === "folded"} onPress={() => onFold(row.id, fold === "folded")} />}
      <span className="wf-row__text">
        {words.atoms.map((atom, index) => {
          const text = marks(atom.s, looked);
          const gap = index === 0 || /^[,:)]/.test(atom.s) || words.atoms[index - 1].s === "(" ? "" : " ";
          return <span key={index}>{gap}{atom.t === "b" ? <b>{text}</b> : atom.t === "g" ? <span className="wf-row__gap">{text}</span> : text}</span>;
        })}
        {marks(words.more, looked)}
      </span>
      {makes && <span className="wf-row__makes">{marks(makes, looked)}</span>}
      {fix !== undefined && <span className="wf-row__fix" title={fix}><Icon name="TriangleAlert" size={15} /></span>}
      {news && <span className="wf-row__news" title={news.tip}><Icon name="Bot" size={15} /></span>}
      <Bad failed={failed ?? ""} unsaved={unsaved} />
    </div>
  );
}

/** The arrow of a block. The keys for it are the arrow keys, so it is no stop for Tab. */
function Fold({ folded, onPress }: { folded: boolean; onPress(): void }) {
  return (
    <button
      type="button" tabIndex={-1} className="wf-row__fold" aria-label={folded ? "Open" : "Fold"} title={folded ? "Open" : "Fold"}
      onClick={(event) => {
        event.stopPropagation();
        onPress();
      }}
    >
      <Icon name={folded ? "ChevronRight" : "ChevronDown"} size={13} />
    </button>
  );
}

/** A text with the places marked that were looked for. */
function marks(text: string, looked: string): ReactNode {
  if (looked.trim() === "" || text === "") return text;
  return cutAt(text, looked).map((piece, index) => (index % 2 === 1 ? <mark key={index}>{piece}</mark> : piece));
}
