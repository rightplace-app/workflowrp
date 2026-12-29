/** The form of the first card: of the workflow itself, of a function and of an event. */
import { useState } from "react";
import { reachedIn } from "../../layout/order.ts";
import { usesOfPart } from "../../model/edit.ts";
import { inputsOf } from "../../model/names.ts";
import { countSteps } from "../../model/read.ts";
import { problemsOfPart } from "../../model/problems.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Part } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditor } from "../../state/use-editor.ts";
import { Icon } from "../Icon.tsx";
import { goToPart } from "../trail.ts";
import { Grip } from "../values/Grip.tsx";
import { Message } from "../values/Message.tsx";
import { focusRows, typingAt, unsavedAt } from "../values/spots.ts";
import { Label } from "../values/ValueField.tsx";
import { WAITS } from "../values/whole.ts";
import { WordsField } from "../values/WordsField.tsx";
import { CalledFrom } from "./Names.tsx";
import { OtherMarks } from "./Notes.tsx";
import { GoRow, Pill, Section } from "./Section.tsx";
import { nSteps } from "./shown.ts";

const NONE: ReadonlySet<string> = new Set();

export function PartForm({ editor, ctx, part }: { editor: CanvasEditor; ctx: Ctx; part: Part }) {
  const at = (key: string) => ({ step: part.id, key });
  // Nothing in a script tells the two apart but that one of them comes first.
  const [first, second] = part.list.items;
  const next = part.kind === "main" && first?.type === "section" && second?.type === "section" ? second.text.split("\n")[0] : null;
  return (
    <>
      <Section>
        <div className="wf-panel__problems">{problemsOfPart(part, ctx).map((text) => <Message key={text} kind="warn">{text}</Message>)}</div>
        {part.kind !== "main" && <WordsField editor={editor} ctx={ctx} at={at("name")} label={part.kind === "on" ? "Name of the event" : "Name"} />}
        <WordsField editor={editor} ctx={ctx} at={at("note")} label="What it is for" empty="In one or two sentences" help={next ? `If this is emptied, the heading “${next}” takes its place: the first words of a script say what it is for.` : undefined} />
        {part.kind === "def" && <Inputs editor={editor} ctx={ctx} part={part} />}
        {part.kind === "on" && <Sent ctx={ctx} part={part} />}
      </Section>
      {part.kind === "main" ? <Belongs editor={editor} ctx={ctx} /> : <CalledFrom editor={editor} ctx={ctx} part={part} />}
      {part.kind === "def" && <GivesBack editor={editor} ctx={ctx} part={part} />}
      {part.kind === "def" && <Section><div className="wf-value-quiet">A function knows only what it gets, not the names of main.</div></Section>}
      <OtherMarks marks={part.marks} known={NONE} />
    </>
  );
}

/** What a function gets. The steps that call it give their values in the same order. */
function Inputs({ editor, ctx, part }: { editor: CanvasEditor; ctx: Ctx; part: Part }) {
  const state = useEditor(editor);
  const names = part.params.map((param) => param.name + param.path);
  const at = (index: number) => ({ step: part.id, key: `param:${index}` });
  const last = at(names.length);
  const isMore = typingAt(state, last) !== null || unsavedAt(state, last) !== null;
  // What could not be saved belongs to its place, so the places stay as they are until it is.
  const isStuck = state.unsaved.some((one) => one.at.step === part.id && one.at.key.startsWith("param:"));
  // The steps that call the function are not changed with it, and nothing else would say so.
  const [first] = useState(names);
  const [before, setBefore] = useState<string[] | null>(null);
  // Moved back, or undone: a name that is changed after that is no other order.
  if (before !== null && before.join() === names.join()) setBefore(null);
  const callers = usesOfPart(ctx.script, part.id).length;
  const isOtherOrder = callers > 0 && (before !== null || names.length > first.length);
  const move = (from: number, to: number) => {
    setBefore(before ?? names);
    const next = [...names];
    next.splice(to, 0, ...next.splice(from, 1));
    editor.setParams(part.id, next);
  };
  const row = (index: number) => <WordsField editor={editor} ctx={ctx} at={at(index)} label={`Input ${index + 1}`} bare empty="Type a name, for example order" />;
  return (
    <div className="wf-value-field">
      <Label text="What it gets" />
      <div className="wf-value-many" data-wf-rows="">
        {names.map((name, index) => (
          <div key={index} className="wf-panel__input" data-wf-row="">
            <Grip label={`Move ${name}`} index={index} count={names.length} disabled={isStuck} title={isStuck ? WAITS : undefined} onMove={move} />
            {row(index)}
            <button type="button" className="wf-value-x" title={isStuck ? WAITS : "Remove this input"} aria-label={`Remove ${name}`} aria-disabled={isStuck || undefined} onClick={(event) => {
              if (isStuck) return;
              focusRows(event.currentTarget, at(Math.max(0, Math.min(index, names.length - 2))));
              setBefore(before ?? names);
              editor.setValue(part.id, `param:${index}`, null);
            }}><Icon name="X" size={14} /></button>
          </div>
        ))}
        {isMore && <div className="wf-panel__input">{row(names.length)}</div>}
      </div>
      {!isMore && <button type="button" className="wf-value-add wf-value-many__add" onClick={() => editor.startTyping(last, "panel")}><Icon name="Plus" size={15} />Add an input</button>}
      {isOtherOrder && <Message kind="warn">{callers === 1 ? "1 step calls this function. It still gives" : `${callers} steps call this function. They still give`} the same values in the same order as before.</Message>}
    </div>
  );
}

/** What is sent along with an event has no names of its own, so there is nothing to change. */
function Sent({ ctx, part }: { ctx: Ctx; part: Part }) {
  const names = inputsOf(ctx.script, part);
  if (names.length === 0) return null;
  return (
    <div className="wf-value-field">
      <Label text="What it gets" />
      <div className="wf-panel__given">{names.map((name) => <Pill key={name} name={name} />)}<span className="wf-value-quiet">{names.length === 1 ? "the value that is sent along" : "the values that are sent along"}</span></div>
    </div>
  );
}

/** So many ends of a function are named, the others are counted. */
const ENDS = 4;

/** The steps with which it ends early or at its last line, and what the step that calls it gets there. */
function GivesBack({ editor, ctx, part }: { editor: CanvasEditor; ctx: Ctx; part: Part }) {
  const ends = reachedIn(part.list, "return").map((step) => step.id);
  if (ends.length === 0) return null;
  return (
    <Section title="Gives back">
      {ends.slice(0, ENDS).map((id) => <GoRow key={id} editor={editor} ctx={ctx} id={id} />)}
      {ends.length > ENDS && <div className="wf-panel__rest">and {nSteps(ends.length - ENDS)} more</div>}
    </Section>
  );
}

/** The functions and events of a workflow. */
function Belongs({ editor, ctx }: { editor: CanvasEditor; ctx: Ctx }) {
  const parts = ctx.script.parts.filter((one) => one.kind !== "main");
  if (parts.length === 0) return null;
  return (
    <Section title="What belongs to it">
      {parts.map((one) => (
        <button key={one.id} type="button" className="wf-panel__go" title={`Open ${one.name}`} onClick={() => goToPart(editor, one.id)}>
          <span className="wf-panel__number"><Icon name={one.kind === "on" ? "Zap" : "SquareFunction"} size={14} /></span>
          <span className="wf-value-cut">{one.kind === "on" ? `on ${one.name}` : one.name} <span className="wf-value-quiet">{nSteps(countSteps(one))}</span></span>
          <span className="wf-panel__space" />
          <Icon name="ChevronRight" size={14} />
        </button>
      ))}
    </Section>
  );
}
