/** The form of a step that is not in the script yet, because a value it needs is still missing. */
import { useMemo } from "react";
import type { CatalogStep } from "../../model/catalog.ts";
import { draftFields } from "../../model/fields.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { Unfinished } from "../../state/types.ts";
import { DraftFields } from "../values/DraftField.tsx";
import { Message } from "../values/Message.tsx";
import { WordsField } from "../values/WordsField.tsx";
import { Section } from "./Section.tsx";
import { neededWords, nSteps } from "./shown.ts";

export function DraftForm({ editor, ctx, draft, entry }: { editor: CanvasEditor; ctx: Ctx; draft: Unfinished; entry: CatalogStep }) {
  const fields = useMemo(() => draftFields(entry, draft.values).filter((field) => !field.rare || field.text !== ""), [entry, draft.values]);
  const count = draft.around.length;
  return (
    <Section>
      {entry.help && <div className="wf-panel__about">{entry.help}{entry.id.includes(".") && <> <span title="Its name in the script">{entry.id}</span></>}</div>}
      <div className="wf-panel__problems">
        <Message kind="warn">Not in the workflow yet. {neededWords(entry, draft.values)}{count > 0 && ` Then it goes around ${nSteps(count)}.`}</Message>
      </div>
      <DraftFields editor={editor} ctx={ctx} unfinished={draft} fields={fields} />
      {entry.gives && count === 0 && <WordsField editor={editor} ctx={ctx} at={{ step: draft.id, key: "result" }} label="Save the result as" empty={`Type a name, for example ${entry.result ?? "result"}`} />}
    </Section>
  );
}
