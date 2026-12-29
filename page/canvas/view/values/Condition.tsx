/**
 * A condition: one row for each test, and a set-in group with a rail for what stands in brackets. "and"
 * and "or" are never mixed without a group, so nobody has to know which of them comes first.
 */
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@rightplace/ui";
import { Fragment, useRef } from "react";
import type { ReactNode } from "react";
import type { Join } from "../../model/edit.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { Icon } from "../Icon.tsx";
import { groupsOf, joinAs, moreGroup, moreTest, moveTo, OP_GROUPS, OPS, rightOf, setOp, stepTo, testsOf, treeOf, without } from "./condition.ts";
import type { Added, Group, Moved, Op, Test } from "./condition.ts";
import type { Path } from "./pieces.ts";
import { Grip } from "./Grip.tsx";
import { OneValue } from "./OneValue.tsx";
import { focusRows, KEEP, keepCursor } from "./spots.ts";
import { change, waits, WAITS } from "./whole.ts";

/** `isNew`: of a block that is not in the script yet. What is added there begins empty, too, and not as something the language can read. */
export interface ConditionProps { editor: CanvasEditor; ctx: Ctx; step: string; field: string; text: string; isNew?: boolean }

const JOINS: Record<Join, string> = { and: "all of these are true", or: "any of these is true" };
/** The same for `not ( … )`. */
const NOT_JOINS: Record<Join, string> = { and: "not all of these are true", or: "none of these is true" };
const NOT_ONE = "this is not true";
/** Beside everything that is there, and not in a group. */
const BESIDE = -1;

export function Condition({ editor, ctx, step, field, text, isNew = false }: ConditionProps) {
  const state = useEditor(editor);
  const tree = treeOf(text);
  if (!tree) return null;
  const tests = testsOf(tree);
  const groups = groupsOf(tree);
  const isMany = tests.length > 1;
  const isStuck = waits(state, step, field);
  const spot = (path: Path): ValueAt => ({ step, key: field, ...(path.length > 0 ? { path: [...path] } : {}) });

  /** The rows are read again before anything is written: what was just typed may have made the text longer. */
  const write = (run: (now: string, tests: Test[], groups: Group[]) => string | null, own?: Path) =>
    change(editor, step, field, (now) => {
      const fresh = treeOf(now);
      return fresh && run(now, testsOf(fresh), groupsOf(fresh));
    }, own);
  const more = (run: typeof moreTest, group: number) => {
    let added: Added | null = null;
    const next = write((now, _, all) => (added = run(now, all[group] ?? null, isNew))?.text ?? null);
    if (next !== null && added) editor.startTyping(spot((added as Added).path), "panel", true);
  };
  const choose = (index: number, op: Op) => {
    const next = write((now, all) => (all[index] ? setOp(now, all[index], op) : null));
    if (next === null || !OPS[op].right || tests[index].right) return;
    const after = treeOf(next);
    const right = after && rightOf(next, testsOf(after)[index].outer);
    if (right) editor.startTyping(spot(right), "panel", true);
  };

  const nudge = (from: number, by: 1 | -1): number | null => {
    let moved: Moved | null = null;
    const next = write((now) => (moved = stepTo(now, from, by))?.text ?? null);
    return next === null ? null : (moved as Moved | null)?.index ?? null;
  };

  const row = (test: Test): ReactNode => {
    const index = tests.indexOf(test);
    const name = isMany ? `Test ${index + 1}` : "Test";
    const canGo = !waits(state, step, field, test.outer);
    return (
      <div key={index} className="wf-value-test" data-wf-row="">
        <div className="wf-value-test__left"><OneValue editor={editor} ctx={ctx} at={spot(test.left.path)} label={`${name}, value`} empty="Value" placeholder="Value" /></div>
        {isMany && <Grip label={`Move test ${index + 1}`} index={index} count={tests.length} disabled={isStuck} title={isStuck ? WAITS : undefined} onMove={(from, to) => void write((now) => moveTo(now, from, to))} onStep={nudge} />}
        <Words editor={editor} op={test.op} label={`${name}, how it is compared`} isStuck={isStuck} onChoose={(op) => choose(index, op)} />
        {test.right && <div className="wf-value-test__right"><OneValue editor={editor} ctx={ctx} at={spot(test.right.path)} label={`${name}, compared with`} empty="Value" placeholder="Value" /></div>}
        {isMany && (
          <button type="button" className="wf-value-x wf-value-test__x" title={canGo ? "Remove this test" : WAITS} aria-label={`Remove test ${index + 1}`} aria-disabled={!canGo || undefined}
            onClick={(event) => {
              focusRows(event.currentTarget, { step, key: field });
              write((now, all) => (all[index] ? without(now, all[index]) : null), test.outer);
            }}><Icon name="X" size={14} /></button>
        )}
      </div>
    );
  };

  const group = (one: Group): ReactNode => {
    const index = groups.indexOf(one);
    const members = one.members.map((member) => (member.kind === "test" ? row(member) : group(member)));
    const canGo = !waits(state, step, field, one.outer);
    const adds = <button type="button" className="wf-value-add" aria-disabled={isStuck || undefined} title={isStuck ? WAITS : undefined} onClick={() => more(moreTest, index)}><Icon name="Plus" size={15} />Test</button>;
    const isAlone = members.length === 1;
    const join = isAlone ? <span className="wf-value-group__not">{NOT_ONE}</span> : <JoinMenu join={one.join} words={one.not ? NOT_JOINS : JOINS} isStuck={isStuck} onChoose={(next) => void write((now, _, all) => (all[index] ? joinAs(now, all[index], next) : null))} />;
    if (index === 0 && !one.not) return <Fragment key="all"><div>{join}</div>{members}</Fragment>;
    return (
      <div key={`group ${index}`} className="wf-value-group">
        <div className="wf-value-group__head">
          {join}
          {/* The only test has the same button, and without a group nothing would be left. */}
          {!isAlone && index > 0 && <button type="button" className="wf-value-x" title={canGo ? "Remove this group" : WAITS} aria-label="Remove this group and its tests" aria-disabled={!canGo || undefined} onClick={(event) => {
            focusRows(event.currentTarget, { step, key: field });
            write((now, _, all) => (all[index] ? without(now, all[index]) : null), one.outer);
          }}><Icon name="X" size={14} /></button>}
        </div>
        {members}
        <div className="wf-value-group__foot">{adds}</div>
      </div>
    );
  };

  // What is turned round as a whole has its own button for one more test. The ones below go beside it.
  const around = tree.kind === "group" && !tree.not ? 0 : BESIDE;
  return (
    <div className={isMany ? "wf-value-condition is-many" : "wf-value-condition"} data-wf-rows="">
      {tree.kind === "group" ? group(tree) : row(tree)}
      <div className="wf-value-condition__foot">
        <button type="button" className="wf-value-add" aria-disabled={isStuck || undefined} title={isStuck ? WAITS : undefined} onClick={() => more(moreTest, around)}><Icon name="Plus" size={15} />Test</button>
        <button type="button" className="wf-value-add" aria-disabled={isStuck || undefined} title={isStuck ? WAITS : undefined} onClick={() => more(moreGroup, around)}><Icon name="Plus" size={15} />Group</button>
        <span className="wf-value-space" />
        {(tree.kind === "group" || tree.left.path.length > 0) && <button type="button" className="wf-value-link" onClick={() => editor.startTyping(spot([]), "panel")}>Edit as text</button>}
      </div>
    </div>
  );
}

function Words({ editor, op, label, isStuck, onChoose }: { editor: CanvasEditor; op: Op; label: string; isStuck: boolean; onChoose(op: Op): void }) {
  const mark = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button ref={mark} type="button" className="wf-value-box wf-value-box--pick" disabled={isStuck} title={isStuck ? WAITS : OPS[op].words} aria-label={`${label}: ${OPS[op].words}`}><span className="wf-value-cut">{OPS[op].words}</span><Icon name="ChevronDown" size={14} /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="wf-value-menu" {...KEEP} onCloseAutoFocus={(event) => keepCursor(editor, mark.current, event)}>
        {OP_GROUPS.map((ops, index) => (
          <Fragment key={index}>
            {index > 0 && <DropdownMenuSeparator />}
            {ops.map((one) => <DropdownMenuItem key={one} className="wf-value-menu__item" onSelect={() => onChoose(one)}><span className="wf-value-menu__words">{OPS[one].words}</span>{one === op && <Icon name="Check" size={14} className="wf-value-menu__check" />}</DropdownMenuItem>)}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function JoinMenu({ join, words, isStuck, onChoose }: { join: Join; words: Record<Join, string>; isStuck: boolean; onChoose(join: Join): void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button type="button" className="wf-value-pick" disabled={isStuck} title={isStuck ? WAITS : undefined}>{words[join]}<Icon name="ChevronDown" size={14} /></button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="wf-value-menu">
        {(["and", "or"] as const).map((one) => <DropdownMenuItem key={one} className="wf-value-menu__item" onSelect={() => one !== join && onChoose(one)}><span className="wf-value-menu__words">{words[one]}</span>{one === join && <Icon name="Check" size={14} className="wf-value-menu__check" />}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
