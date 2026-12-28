import { useCallback } from "react";
import * as onBlock from "../nodeShape/onBlock";
import { ReadOnlyRow, HintLine, TextField, type SimpleEditorProps } from "./shared";

export function OnBlockSimpleEditor({ node, onCommit }: SimpleEditorProps) {
  const n = node as any;
  // Event name has `event`/`eventName` divergence — onBlock.getEvent /
  // setEvent mirrors writes to both so any pipeline reading either name
  // sees the same value.
  const event = onBlock.getEvent(n);
  const bodyLen = (n.body ?? []).length;

  const setEvent = useCallback(
    (next: string) => { onBlock.setEvent(n, next); onCommit(); },
    [n, onCommit]
  );

  return (
    <div className="panel-rp-node-editor__section">
      <TextField
        label="Event name"
        value={event}
        placeholder="order.created"
        onChange={setEvent}
      />
      <ReadOnlyRow label="Body" value={`${bodyLen} statements`} />
      <HintLine>
        The handler runs whenever `emit "&lt;event&gt;"` fires the matching
        name. Inside the body, emitted args are bound to `$1`, `$2`, …
      </HintLine>
    </div>
  );
}
