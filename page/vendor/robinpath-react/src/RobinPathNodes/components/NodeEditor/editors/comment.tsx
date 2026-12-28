/**
 * Comment-line editor (`# this is a comment`).
 *
 * Previously the dispatcher returned `null` for `type: "comment"` and
 * the full-fat NodeEditor.tsx branch only handled assignment/command —
 * so selecting a comment line opened the Configure tab with an empty
 * body and a generic fallback hint. This editor surfaces the comment
 * text as an editable multiline, which is the obvious behavior the
 * other editors model (single editable surface + body preview).
 *
 * The parser hydrates comment text under `text` (canonical). Older
 * code paths used `value` — accept both on read; write to `text`.
 */
import { useCallback } from "react";
import { Field, MultilineInput } from "../primitives";
import { HintLine, type SimpleEditorProps } from "./shared";

export function CommentSimpleEditor({ node, onCommit }: SimpleEditorProps) {
  const n = node as any;
  const text: string = (n.text as string | undefined) ?? (n.value as string | undefined) ?? "";

  const setText = useCallback(
    (next: string) => {
      n.text = next;
      // Drop the legacy alias so a future read of `value` can't shadow
      // the canonical name on the next round-trip.
      if (n.value !== undefined) delete n.value;
      onCommit();
    },
    [n, onCommit]
  );

  return (
    <div className="panel-rp-node-editor__section">
      <Field label="Comment">
        <MultilineInput
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="# what this line is for"
          minHeight={60}
          maxHeight={240}
        />
      </Field>
      <HintLine>
        Comments are ignored at runtime — write here why future-you (or a
        teammate) needs context.
      </HintLine>
    </div>
  );
}
