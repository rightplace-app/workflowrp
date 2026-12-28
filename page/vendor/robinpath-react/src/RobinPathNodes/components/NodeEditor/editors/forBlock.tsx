/**
 * Two forms:
 *   - `for $item in $list` (iterable form): iterator var + collection
 *   - `for $i from 1 to 10` (range form):   iterator var + from/to/step
 *
 * The iterator variable name is editable as a VariableInput (with `$`
 * prefix matching the DSL). The collection and range bounds are Arg
 * objects — surfaced read-only.
 */
import { useCallback } from "react";
import { formatExpr } from "../../../utils/nodeUtils";
import { VariableInput } from "../primitives";
import * as forBlock from "../nodeShape/forBlock";
import { ReadOnlyRow, HintLine, type SimpleEditorProps } from "./shared";

export function ForBlockSimpleEditor({ node, onCommit }: SimpleEditorProps) {
  const n = node as any;
  // Iterator var has three legacy aliases (variable / varName / iteratorName).
  // forBlock.getIteratorVar accepts any; setIteratorVar canonicalizes to
  // `variable` and deletes the aliases. Bare value — VariableInput adds `$`.
  const variable = forBlock.getIteratorVar(n);
  const iterable = n.iterable ?? n.iterableExpr;
  const isRange = !!n.isRange || iterable === undefined;
  const bodyLen = (n.body ?? []).length;

  const setVariable = useCallback(
    (next: string) => { forBlock.setIteratorVar(n, next); onCommit(); },
    [n, onCommit]
  );

  return (
    <div className="panel-rp-node-editor__section">
      <VariableInput
        label="for"
        value={variable}
        placeholder="$item"
        onChange={setVariable}
      />
      {isRange ? (
        <>
          <ReadOnlyRow label="From" value={formatExpr(n.from)} />
          <ReadOnlyRow label="To" value={formatExpr(n.to)} />
          {n.step !== undefined && (
            <ReadOnlyRow label="Step" value={formatExpr(n.step)} />
          )}
        </>
      ) : (
        <ReadOnlyRow label="Collection" value={formatExpr(iterable)} />
      )}
      <ReadOnlyRow label="Body" value={`${bodyLen} statements`} />
      <HintLine>
        Edit body statements on the canvas; collection / range bounds
        require code-mode editing.
      </HintLine>
    </div>
  );
}
