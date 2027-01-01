/** The form of a step that is not in the script yet, because a value it needs is still missing. */
import { useMemo } from "react";
import type { CatalogStep } from "../../model/catalog.ts";
import { rootsOf } from "../../model/edit-lines.ts";
import { draftFields } from "../../model/fields.ts";
import { countWith } from "../../model/names.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { Unfinished } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { DraftFields } from "../values/DraftField.tsx";
import { Message } from "../values/Message.tsx";
import { RareFields, WordsField } from "../values/WordsField.tsx";
import { Notes } from "./Notes.tsx";
import { Section } from "./Section.tsx";
import { ToolAbout } from "./ToolAbout.tsx";
import { neededWords, nSteps } from "./shown.ts";
import { NewWays } from "./Ways.tsx";

export interface DraftFormProps { editor: CanvasEditor; ctx: Ctx; draft: Unfinished; entry: CatalogStep; notes: { open: boolean; onOpen(open: boolean): void } }

export function DraftForm({ editor, ctx, draft, entry, notes }: DraftFormProps) {
  const { typing, unsaved } = useEditor(editor);
  const all = useMemo(() => draftFields(entry, draft.values), [entry, draft.values]);
  const isAsked = (key: string) => [typing, ...unsaved].some((one) => one?.at.step === draft.id && one.at.key === key);
  // The fields of a tool come with the step: first it has to know where it works.
  const fields = all.filter((field) => (!field.rare && field.key !== entry.tool?.fieldsKey) || field.text !== "" || isAsked(field.key));
  const count = countWith(rootsOf(ctx.script, draft.around));
  // A heading, a function and an event are no steps: nobody writes a note to them here.
  const isStep = entry.adds === undefined;
  return (
    <>
      <Section>
        {entry.help && !entry.block && <div className="wf-panel__about">{entry.help}{entry.id.includes(".") && <> <span title="Its name in the script">{entry.id}</span></>}</div>}
        {entry.tool && <ToolAbout tool={entry.tool} />}
        <div className="wf-panel__problems">
          <Message kind="warn">Not in the workflow yet. {neededWords(entry, draft.values)}{count > 0 && ` Then it goes around ${nSteps(count)}.`}</Message>
        </div>
        <DraftFields editor={editor} ctx={ctx} unfinished={draft} fields={fields} />
        <RareFields editor={editor} step={draft.id} fields={all.filter((field) => field.rare && !fields.includes(field))} />
        {entry.gives && count === 0 && <WordsField editor={editor} ctx={ctx} at={{ step: draft.id, key: "result" }} label="Save the result as" empty={`Type a name, for example ${entry.result ?? "result"}`} />}
      </Section>
      {entry.id === "if" && <NewWays editor={editor} id={draft.id} steps={count} />}
      {isStep && <Notes editor={editor} ctx={ctx} step={{ id: draft.id, isNamed: all.some((field) => field.key === "title"), tail: false }} {...notes} />}
    </>
  );
}
