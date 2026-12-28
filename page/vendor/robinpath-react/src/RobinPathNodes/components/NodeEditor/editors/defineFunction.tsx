import { useCallback } from "react";
import { ReadOnlyRow, HintLine, TextField, type SimpleEditorProps } from "./shared";

export function DefineFunctionSimpleEditor({ node, onCommit }: SimpleEditorProps) {
  const n = node as any;
  const name: string = n.name ?? "";
  // `@robinpath/core` names them `paramNames`.
  const params: string[] = Array.isArray(n.paramNames) ? n.paramNames : [];
  const bodyLen = (n.body ?? []).length;

  const setName = useCallback(
    (next: string) => {
      n.name = next.trim();
      onCommit();
    },
    [n, onCommit]
  );
  const setParams = useCallback(
    (next: string) => {
      // Accept comma- or whitespace-separated. Drop empty entries +
      // strip leading `$` so the user can type either form.
      n.paramNames = next
        .split(/[\s,]+/)
        .map((p) => p.trim().replace(/^\$/, ""))
        .filter(Boolean);
      onCommit();
    },
    [n, onCommit]
  );

  return (
    <div className="panel-rp-node-editor__section">
      <TextField
        label="Function name"
        value={name}
        placeholder="myFunction"
        onChange={setName}
      />
      <TextField
        label="Parameters"
        value={params.join(", ")}
        placeholder="name, tone"
        optional
        onChange={setParams}
      />
      <ReadOnlyRow label="Body" value={`${bodyLen} statements`} />
      <HintLine>
        Body editing happens on the canvas. Use `return` inside the body
        to set the function's result.
      </HintLine>
    </div>
  );
}
