import { useCallback } from "react";
import { formatExpr } from "../../../utils/nodeUtils";
import * as emit from "../nodeShape/emit";
import { ReadOnlyRow, HintLine, TextField, type SimpleEditorProps } from "./shared";

export function EmitSimpleEditor({ node, onCommit }: SimpleEditorProps) {
  const n = node as any;
  const event = emit.getEvent(n);
  const args = (n.args ?? []) as any[];

  const setEvent = useCallback(
    (next: string) => { emit.setEvent(n, next); onCommit(); },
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
      <ReadOnlyRow
        label="Args"
        value={args.length ? args.map((a) => formatExpr(a)).join(", ") : ""}
      />
      <HintLine>
        Args are passed positionally to every `on "&lt;event&gt;"` handler
        registered for this name. Edit args via code mode for now.
      </HintLine>
    </div>
  );
}
