/**
 * Everything by name: one field for the steps of this workflow, for new steps, and for what else can be
 * done. Enter goes there, adds it or does it, Escape gives the keys back to where they were. What is found
 * and in which order, `find-steps.ts` says; the commands are those of the menus (`command-list.ts`).
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { Modal } from "@rightplace/ui";
import type { Ctx } from "../model/sentence.ts";
import { draftSentence } from "../model/sentence.ts";
import { countSteps } from "../model/read.ts";
import { Piece, whereOf } from "./canvas/AddList.tsx";
import { editorKeyOf } from "./canvas/keys.ts";
import type { EditorKeyId } from "./canvas/keys.ts";
import type { Command as Named } from "./command-list.ts";
import { groupsOf, whereIs } from "./find-steps.ts";
import type { FoundRow, GroupId } from "./find-steps.ts";
import { Icon } from "./Icon.tsx";
import { isComposing } from "./StepList.tsx";
import { KEEP } from "./values/spots.ts";
import "./command.css";

export interface CommandProps {
  ctx: Ctx;
  /** The part that is shown. */
  part: string;
  commands: { always: readonly Named[]; chosen: readonly Named[] };
  /** Where a new step goes: "Add below step 13". */
  addsTo: string;
  isLocked: boolean;
  onStep(id: string): void;
  /** Adds this step of the catalog. */
  onAdd(entry: string): void;
  /** A key of the editor that also counts in here, as ⌘↩. True when it did something. */
  onKey(key: EditorKeyId): boolean;
  onClose(): void;
}

type Row = FoundRow<Named>;
const TITLES: Record<Exclude<GroupId, "add">, string> = { steps: "Steps of this workflow", do: "Do" };
const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);
const rowId = (at: number): string => `wf-command-${at}`;
const NONE = { steps: 0, add: 0, do: 0 };
/** So many rows go by with one press of Page Down. */
const JUMP = 8;

export function Command({ ctx, part, commands, addsTo, isLocked, onStep, onAdd, onKey, onClose }: CommandProps) {
  const [typed, setTyped] = useState("");
  const [pages, setPages] = useState<Record<GroupId, number>>(NONE);
  /** The row Enter takes; `null` as long as nobody has moved: then it is the first one that fits. */
  const [marked, setMarked] = useState<number | null>(null);
  const { groups, hits } = useMemo(() => groupsOf(ctx, { typed, shown: part, commands, pages, isLocked }), [ctx, typed, part, commands, pages, isLocked]);
  const rows = groups.flatMap((group) => group.rows);
  // With nothing found Enter does nothing: the commands that are there then only stay in the list.
  const at = marked === null ? (hits === 0 && typed.trim() !== "" ? -1 : 0) : Math.min(marked, rows.length - 1);

  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // At once and not with the next picture of the screen: what is typed right behind the key belongs in here.
  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!box || !row) return;
    const [top, bottom] = [row.offsetTop, row.offsetTop + row.offsetHeight];
    // Above the first row stands its heading.
    if (at <= 0) box.scrollTop = 0;
    else if (top < box.scrollTop) box.scrollTop = top - 28;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 6;
  }, [at, rows.length]);

  const type = (text: string) => {
    setTyped(text);
    setPages(NONE);
    setMarked(null);
  };
  const take = (row: Row | undefined) => {
    if (!row) return;
    if (row.kind === "more") {
      // The rows that come now stand where this one was, so the mark is on the first of them.
      setMarked(rows.indexOf(row));
      return setPages({ ...pages, [row.of]: pages[row.of] + 1 });
    }
    onClose();
    if (row.kind === "step") onStep(row.hit.id);
    else if (row.kind === "add") onAdd(row.entry.id);
    else row.command.on();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // None of these keys may reach the editor below, and none counts while a word is being composed.
    event.stopPropagation();
    if (isComposing(event)) return;
    const key = editorKeyOf(event);
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: JUMP, PageUp: -JUMP }[event.key];
    if (key === "everything") onClose();
    else if (key !== null && key !== "keys" && onKey(key)) onClose();
    else if (event.key === "Escape") onClose();
    else if (event.key === "Enter") !event.repeat && take(rows[at]);
    else if (by !== undefined && rows.length > 0) setMarked(Math.abs(by) === 1 ? (Math.max(at, by > 0 ? -1 : 0) + by + rows.length) % rows.length : Math.max(0, Math.min(rows.length - 1, at + by)));
    else if (event.key !== "Tab") return;
    event.preventDefault();
  };

  /** The cursor stays in the field, wherever in the window is pressed. */
  const onMouseDown = (event: MouseEvent) => {
    if (event.target !== field.current) event.preventDefault();
  };

  const count = ctx.script.parts.find((one) => one.id === part);
  let next = 0;
  return (
    <Modal open onClose={onClose} aria-label="Everything by name" className="wf-command" maxWidth={560} maxHeight="none">
      {/* The field of a value that is open below stays open, with the cursor where it was. */}
      <div className="wf-command__inside" {...KEEP} onMouseDown={onMouseDown}>
        <div className="wf-command__field">
          <Icon name="Search" />
          <input
            ref={field} value={typed} placeholder="A step, its number, a new step, or what to do" aria-label="Everything by name"
            role="combobox" aria-expanded="true" aria-controls="wf-command-rows" aria-activedescendant={at >= 0 ? rowId(at) : undefined}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            onChange={(event) => type(event.target.value)} onKeyDown={onKeyDown}
          />
          {!isLocked && count && <span className="wf-command__quiet">{nSteps(countSteps(count))}</span>}
        </div>
        <div ref={list} className="wf-command__rows" role="listbox" id="wf-command-rows" aria-label="Found">
          {hits === 0 && typed.trim() !== "" && <div className="wf-command__none" role="presentation">Nothing is called “{typed.trim()}”.</div>}
          {groups.map(({ id, rows: some }) => (
            <div key={id} role="group" aria-label={id === "add" ? addsTo : TITLES[id]}>
              <div className="wf-command__group" role="presentation">{id === "add" ? addsTo : TITLES[id]}</div>
              {some.map((row) => {
                const index = next++;
                return (
                  <div key={row.key} id={rowId(index)} role="option" aria-selected={index === at} className={`wf-command__row${index === at ? " is-marked" : ""}`} title={titleOf(row)} onClick={() => take(row)}>
                    <Shown row={row} ctx={ctx} part={part} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="wf-command__foot">Commands stay in the list while something is typed; the best hits stand first.</div>
      </div>
    </Modal>
  );
}

const titleOf = (row: Row): string | undefined => (row.kind === "step" ? row.hit.text : row.kind === "add" ? row.entry.help : undefined);

function Shown({ row, ctx, part }: { row: Row; ctx: Ctx; part: string }): ReactNode {
  switch (row.kind) {
    case "step": return (
      <>
        <Icon name={row.hit.icon} />
        <span className="wf-command__number">{row.hit.number}</span>
        <span className="wf-command__words">{row.hit.text}</span>
        <span className="wf-command__quiet">{whereIs(ctx, row.hit, part)}</span>
      </>
    );
    case "add": return (
      <>
        <Icon name={row.entry.icon} />
        <span className="wf-command__words wf-command__words--pieces">{draftSentence(row.entry, {}).atoms.map((atom, at) => <Piece key={at} atom={atom} />)}</span>
        <span className="wf-command__quiet">{whereOf(row.entry)}</span>
      </>
    );
    case "do": {
      const { icon: Picture, words, about, why, keys } = row.command;
      return (
        <>
          {Picture ? <Picture className="wf-icon" size={16} strokeWidth={1.75} aria-hidden="true" /> : <span className="wf-command__no-icon" />}
          <span className="wf-command__words">{words}{why && <span className="wf-command__why">{why}</span>}</span>
          {about && <span className="wf-command__quiet">{about}</span>}
          {keys && <span className="wf-command__quiet wf-command__key">{keys}</span>}
        </>
      );
    }
    case "more": return (
      <>
        <span className="wf-command__no-icon" />
        <span className="wf-command__words wf-command__quiet">{row.count} more</span>
      </>
    );
  }
}
