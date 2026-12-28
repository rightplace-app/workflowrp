/**
 * `do` runs a grouped sequence; `do into $X` captures the last value
 * into `$X`. Editing the capture name is the one user-facing knob the
 * editor needs.
 */
import { useCallback } from "react";
import { VariableInput } from "../primitives";
import * as doBlock from "../nodeShape/doBlock";
import { ReadOnlyRow, HintLine, type SimpleEditorProps } from "./shared";

export function DoBlockSimpleEditor({ node, onCommit }: SimpleEditorProps) {
  const n = node as any;
  // `into` shape was inconsistent: DoBlock wrote `{ name }` while
  // ThinkBlock wrote `{ targetName }`. doBlock.getInto/setInto accept
  // either on read and canonicalize to `{ targetName }` on write so both
  // node types now share one shape and one VariableInput primitive.
  const into = doBlock.getInto(n);
  const bodyLen = (n.body ?? []).length;
  const params: string[] = Array.isArray(n.params) ? n.params : [];

  const setInto = useCallback(
    (next: string) => { doBlock.setInto(n, next); onCommit(); },
    [n, onCommit]
  );

  // Catch clause is parsed onto the same do-block node as `catchVar`
  // (the error variable name) + `catchBody` (the recovery statements).
  // Surface them here so users see "this do has error handling" without
  // diving into the canvas.
  const catchVar = doBlock.getCatchVar(n);
  const catchBodyLen = (n.catchBody ?? []).length;

  const setCatchVar = useCallback(
    (next: string) => { doBlock.setCatchVar(n, next); onCommit(); },
    [n, onCommit]
  );

  return (
    <div className="panel-rp-node-editor__section">
      <VariableInput
        label="into"
        value={into}
        placeholder="$result"
        optional
        onChange={setInto}
      />
      {params.length > 0 && (
        <ReadOnlyRow label="Params" value={params.join(", ")} />
      )}
      <ReadOnlyRow label="Body" value={`${bodyLen} statements`} />
      {(catchVar || catchBodyLen > 0) && (
        <>
          <VariableInput
            label="catch"
            value={catchVar}
            placeholder="$err"
            onChange={setCatchVar}
          />
          <ReadOnlyRow
            label="Catch body"
            value={`${catchBodyLen} recovery statements`}
          />
        </>
      )}
      <HintLine>
        The `do` block runs its body and (optionally) captures the last
        value into a variable. A trailing `catch $err` clause runs when
        the body throws. Body editing happens on the canvas.
      </HintLine>
    </div>
  );
}
