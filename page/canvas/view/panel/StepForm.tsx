/** Everything the panel shows of one step of the script. The parts always stand in the same order; one without anything to say is left out. */
import { useMemo } from "react";
import type { ReactNode } from "react";
import { entryOf } from "../../model/catalog.ts";
import { canMend } from "../../model/edit.ts";
import { fieldsOf, problemsOf, resultField } from "../../model/fields.ts";
import { callersOf, missing, missingText } from "../../model/names.ts";
import { countSteps, isAsks, placeOfStep, walk } from "../../model/read.ts";
import { functionOf } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Problem, Step } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt } from "../../state/values.ts";
import { LOST } from "../../state/waiting.ts";
import { goToPart } from "../trail.ts";
import { Message } from "../values/Message.tsx";
import { ValueField } from "../values/ValueField.tsx";
import { ValueText } from "../values/ValueText.tsx";
import { NewWayField, RareFields, WordsField } from "../values/WordsField.tsx";
import { HOW_TO_SAVE, InScript } from "./InScript.tsx";
import { NamesFrom, UsedIn } from "./Names.tsx";
import { Lead, Notes, OtherMarks } from "./Notes.tsx";
import { Section } from "./Section.tsx";
import { nSteps } from "./shown.ts";
import { ToolAbout } from "./ToolAbout.tsx";
import { Ways } from "./Ways.tsx";

export interface StepFormProps {
  editor: CanvasEditor;
  ctx: Ctx;
  step: Step;
  onOpenCode?(line: number): void;
  notes: { open: boolean; onOpen(open: boolean): void };
}

export function StepForm({ editor, ctx, step, onOpenCode, notes }: StepFormProps) {
  const fields = useMemo(() => fieldsOf(step, ctx), [step, ctx]);
  const result = useMemo(() => resultField(step, ctx), [step, ctx]);
  const isCode = step.kind === "code";
  const isGroup = step.kind === "group";
  const isNamed = step.slots.some((slot) => slot.key === "title");
  const { typing, unsaved } = useEditor(editor);
  const isAsked = (key: string) => [typing, ...unsaved].some((one) => one?.at.step === step.id && one.at.key === key);
  const shown = fields.filter((field) => !field.rare || field.text !== "" || isAsked(field.key));
  const isEmpty = !isGroup && fields.length === 0 && !result && !isCode && step.ways.length === 0;
  return (
    <>
      <Section>
        <About editor={editor} ctx={ctx} step={step} hasFields={fields.length > 0} />
        <Problems editor={editor} ctx={ctx} step={step} keys={[...fields, ...(result ? [result] : [])].map((field) => field.key)} />
        {isGroup && !isNamed && <Lead editor={editor} ctx={ctx} id={step.id} isNamed={false} />}
        {shown.map((field) => <ValueField key={field.key} editor={editor} ctx={ctx} step={step} field={field} />)}
        {isGroup && isNamed && <Lead editor={editor} ctx={ctx} id={step.id} isNamed />}
        <RareFields editor={editor} step={step.id} fields={fields.filter((field) => !shown.includes(field))} />
        {step.kind === "if" && <NewWayField editor={editor} ctx={ctx} step={step.id} />}
        {isCode && <WordsField editor={editor} ctx={ctx} at={{ step: step.id, key: "code" }} label="Its text" help={HOW_TO_SAVE} />}
        {result && <ValueField editor={editor} ctx={ctx} step={step} field={result} />}
        {isEmpty && <div>There is nothing to fill in here.</div>}
      </Section>
      <StillSaid editor={editor} ctx={ctx} step={step} />
      <Lost editor={editor} step={step} />
      <Ways editor={editor} ctx={ctx} step={step} />
      <NamesFrom editor={editor} ctx={ctx} step={step} />
      <UsedIn editor={editor} ctx={ctx} step={step} />
      <InScript editor={editor} ctx={ctx} step={step} onOpenCode={onOpenCode} />
      <Notes editor={editor} ctx={ctx} step={{ id: step.id, isNamed, tail: step.tail !== null, isLed: isGroup || isAsks(step), isBlock: step.ways.length > 0 }} {...notes} />
      <OtherMarks marks={step.marks} />
    </>
  );
}

/** What the step does, and its name in the script. */
function About({ editor, ctx, step, hasFields }: { editor: CanvasEditor; ctx: Ctx; step: Step; hasFields: boolean }) {
  const { script, catalog } = ctx;
  const entry = entryOf(catalog, step);
  const said = (text: string, more?: ReactNode) => <div className="wf-panel__about">{text}{more && <> {more}</>}</div>;
  const own = step.kind === "call" ? functionOf(script, step.name) : null;
  if (own) {
    const note = own.note?.text.trim();
    return said(`${note ? `${note.replace(/([^.!?…])$/, "$1.")} ` : ""}A function of this workflow, ${nSteps(countSteps(own))}.`, <button type="button" className="wf-link wf-panel__open" onClick={() => goToPart(editor, own.id)}>Open it</button>);
  }
  if (step.kind === "code") return said("The editor cannot read this piece as a step. It is kept as it is written.");
  const code = <span title="Its name in the script">{step.name}</span>;
  if (step.kind === "emit") {
    const listener = script.parts.find((part) => part.kind === "on" && callersOf(script, part).includes(step.id));
    if (listener) return said(`Starts “on ${listener.name}”.`, <button type="button" className="wf-link wf-panel__open" onClick={() => goToPart(editor, listener.id)}>Open it</button>);
  }
  if (!entry && step.name.startsWith("@")) return said("No installed Applet has this tool here. The step is kept as it is written.", code);
  if (!entry) return step.kind === "call" ? said("The editor does not know this step. Its values can be changed all the same.") : null;
  // What a condition, a loop or "Set" does is said by the fields themselves.
  if (hasFields && (step.ways.length > 0 || (step.kind === "set" && ["set", "assign", "var"].includes(step.form)))) return null;
  if (step.kind === "set" && step.form === "const") return said("Gives a name to a value that never changes.", code);
  if (entry.tool) return <>{said(entry.help, code)}<ToolAbout tool={entry.tool} /></>;
  return entry.help ? said(entry.help, step.kind === "call" || step.ways.length === 0 ? code : undefined) : null;
}

interface Line { text: string; help?: { label: string; run(): void } }

/** What is wrong with the step as a whole. What belongs to one value stands at its field. */
function Problems({ editor, ctx, step, keys }: { editor: CanvasEditor; ctx: Ctx; step: Step; keys: readonly string[] }) {
  const lines = useMemo(() => {
    const { script } = ctx;
    const all: Line[] = writtenWrong(ctx, step).map(({ text }) => ({ text }));
    for (const { key, text } of problemsOf(step, ctx)) if (!keys.includes(key)) all.push({ text });
    if (all.length > 0 && canMend(script, step)) all[0].help = { label: "Write it this way", run: () => void editor.mendStep(step.id) };
    const names = missing(script).get(step.id);
    if (names) all.push(notKnown(editor, ctx, step, names));
    return all.filter((one, index) => all.findIndex((other) => other.text === one.text) === index);
  }, [editor, ctx, step, keys.join()]);
  if (lines.length === 0) return null;
  return (
    <div className="wf-panel__problems">
      {lines.map(({ text, help }) => (
        <Message key={text} kind="warn">
          {/[.!?]$/.test(text) ? text : `${text}.`}
          {help && <> <button type="button" className="wf-value-link" onClick={help.run}>{help.label}</button></>}
        </Message>
      ))}
    </div>
  );
}

/** In a function a name is mostly missing because main has it, and a function does not see the names of main. */
function notKnown(editor: CanvasEditor, { script }: Ctx, step: Step, names: readonly string[]): Line {
  const text = missingText(names);
  const part = placeOfStep(script, step.id)?.part;
  // "$1" is a value that is sent along. That is no name a function could get.
  const own = names.filter((name) => !/^\$(\d+|args)$/.test(name));
  if (part?.kind !== "def" || own.length === 0) return { text };
  const inputs = [...part.params.map((param) => param.name + param.path), ...own];
  return { text: `${text} A function knows only what it gets.`, help: { label: own.length === 1 ? "Add it as an input" : "Add them as inputs", run: () => void editor.setParams(part.id, inputs) } };
}

/** The problems of the script that lie in this step itself, and not in a step inside of it. */
function writtenWrong({ script }: Ctx, step: Step): Problem[] {
  const isIn = (one: Step, at: number) => one.text.from <= at && at < one.text.to;
  return script.problems.filter((problem) => {
    if (problem.locks || !isIn(step, problem.span.from)) return false;
    let isInner = false;
    for (const way of step.ways) walk(way.list, (one) => void (isInner ||= isIn(one, problem.span.from)));
    return !isInner;
  });
}

/** What stands in the script, and so on the card, while something else is typed that cannot be saved. */
function StillSaid({ editor, ctx, step }: { editor: CanvasEditor; ctx: Ctx; step: Step }) {
  const { unsaved, unfinished, typing } = useEditor(editor);
  const said = unsaved.flatMap((one) => {
    const held = one.at.step === step.id && one.at.key !== "code" && !(typing?.outside && typing.at.step === step.id) ? heldAt({ ctx, unfinished }, one.at) : null;
    return held && held.text !== "" ? [{ one, held }] : [];
  });
  if (said.length === 0) return null;
  return (
    <Section title="What the card still says">
      {said.map(({ one, held }) => (
        <div key={one.id ?? one.at.key} className="wf-panel__still">
          <span className="wf-panel__still-value"><span className="wf-value-pill wf-value-cut" title={held.text}>{held.text}</span></span>
          <button type="button" className="wf-link" onClick={() => editor.startTyping(one.at, "panel") && editor.cancel()}>Go back to this</button>
        </div>
      ))}
    </Section>
  );
}

/** What was typed for a value that the step does not have any more. No field can show it, so it stands here until one is done with it. */
function Lost({ editor, step }: { editor: CanvasEditor; step: Step }) {
  const { unsaved, typing } = useEditor(editor);
  const lost = unsaved.filter((one) => one.at.step === step.id && one.at.key.startsWith(LOST) && one.at.key !== typing?.at.key);
  if (lost.length === 0) return null;
  return (
    <Section title="Typed for a value that is gone">
      {lost.map((one) => (
        <div key={one.id ?? one.at.key} className="wf-panel__still">
          <span className="wf-panel__still-value"><span className="wf-value-cut">{one.text}</span></span>
          <button type="button" className="wf-link" onClick={() => editor.startTyping(one.at, "panel")}>Copy or drop it</button>
        </div>
      ))}
    </Section>
  );
}
