/** The last parts of the panel: what a person says about a step, and the lines with "@" that the form does not know. */
import { useEffect } from "react";
import type { Mark } from "../../model/types.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditor } from "../../state/use-editor.ts";
import { heldAt } from "../../state/values.ts";
import { WordsField } from "../values/WordsField.tsx";
import { Fold, Section } from "./Section.tsx";

const KEYS = ["title", "note", "tail", "desc"] as const;

/** What this part has to know of a step, also of one that is not in the script yet. */
export interface Told {
  id: string;
  /** Some blocks have their name on their own line. It is the first field of the form then, and not here once more. */
  isNamed: boolean;
  tail: boolean;
  /** Its title and its description are the first fields of the form (`Lead`). */
  isLed?: boolean;
  /** It holds other steps, so it can be folded. */
  isBlock?: boolean;
}

/**
 * The title and the description of a group. They are most of what a group is: it does nothing by itself, and
 * mostly it is folded. So they stand first, and not among the notes.
 */
export function Lead({ editor, ctx, id, isNamed }: { editor: CanvasEditor; ctx: Ctx; id: string; isNamed: boolean }) {
  return (
    <>
      {!isNamed && <WordsField editor={editor} ctx={ctx} at={{ step: id, key: "title" }} label="Title" empty="A name for this group" />}
      <WordsField editor={editor} ctx={ctx} at={{ step: id, key: "desc" }} label="Description" empty="What these steps do together" help="Shown on the card while the group is folded." />
    </>
  );
}

/** `open`: as the person left it. It opens by itself when the cursor is wanted in it, and while a text in it is not saved. */
export function Notes({ editor, ctx, step, open, onOpen }: { editor: CanvasEditor; ctx: Ctx; step: Told; open: boolean; onOpen(open: boolean): void }) {
  const { typing, unsaved, unfinished } = useEditor(editor);
  const { isNamed, isLed = false } = step;
  const isAsked = (...keys: readonly string[]) => [typing?.at, ...unsaved.map((one) => one.at)].some((at) => at?.step === step.id && keys.includes(at.key));
  const keys = KEYS.filter((key) => !(isLed && (key === "title" || key === "desc")) && !(isNamed && key === "title"));
  const isWanted = isAsked(...keys);
  // Opened for one text it stays open: if it closed under a press on the next field, that press would be lost.
  useEffect(() => {
    if (isWanted && !open) onOpen(true);
  }, [isWanted, open, onOpen]);
  const said = (key: string) => heldAt({ ctx, unfinished }, { step: step.id, key })?.text ?? "";
  const hint = keys.map(said).find((text) => text.trim() !== "")?.split("\n")[0];
  const at = (key: string) => ({ step: step.id, key });
  return (
    <Fold title={isNamed || isLed ? "Notes" : "Notes and title"} hint={hint} open={open || isWanted} onOpen={onOpen}>
      {!isNamed && !isLed && <WordsField editor={editor} ctx={ctx} at={at("title")} label="Title" empty="A name for this step" help="Leads on the card; the sentence stays below it." />}
      <WordsField editor={editor} ctx={ctx} at={at("note")} label="Note" empty="Why it is done like this" help="A comment that touches the step, shown on the card." />
      {(step.tail || isAsked("tail")) && <WordsField editor={editor} ctx={ctx} at={at("tail")} label="At the end of its line" help="A comment behind the step, shown with the note." />}
      {!isLed && <WordsField editor={editor} ctx={ctx} at={at("desc")} label="Description" empty="Longer text for whoever takes over" help={step.isBlock ? "Shown here, and on the card while it is folded." : "Shown here and in the tooltip, not on the card."} />}
    </Fold>
  );
}

/** These have a field of their own. */
const KNOWN = new Set(["title", "desc", "description"]);
const FAILS = /^(?:retry|retries|timeout|fallback|catch|ignore|on_?(?:error|fail(?:ure)?))$/i;

/**
 * Every other line with "@" above a step. They are shown as they stand there and kept. Nothing can be
 * chosen for the case that a step fails: the language does nothing with such lines yet.
 */
export function OtherMarks({ marks, known = KNOWN }: { marks: readonly Mark[]; known?: ReadonlySet<string> }) {
  const others = marks.filter((mark) => !known.has(mark.name));
  if (others.length === 0) return null;
  return (
    <Section title={others.every((mark) => FAILS.test(mark.name)) ? "If it fails" : "Also in the script"}>
      {others.map(({ span, name, args }) => (
        <div key={span.from} className="wf-panel__mark"><span className="wf-value-pill wf-value-cut" title={`@${name} ${args}`.trim()}>{`@${name} ${args}`.trim()}</span><span className="wf-value-quiet">kept as it is</span></div>
      ))}
    </Section>
  );
}
