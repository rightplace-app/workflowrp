/**
 * Loop-control statements. They don't carry editable fields except
 * for `return` which optionally has a value expression. Surfaced so
 * users see the right node type (and the read-only value for return),
 * not an empty Configure.
 */
import { formatExpr } from "../../../utils/nodeUtils";
import { ReadOnlyRow, HintLine, type SimpleEditorProps } from "./shared";

export function FlowControlSimpleEditor({ node }: SimpleEditorProps) {
  const n = node as any;
  const kind = n.type;
  const value = n.value ?? n.expression;
  return (
    <div className="panel-rp-node-editor__section">
      <ReadOnlyRow label="Statement" value={kind} />
      {kind === "return" && value !== undefined && (
        <ReadOnlyRow label="Returns" value={formatExpr(value)} />
      )}
      <HintLine>
        {kind === "break"
          ? "Exits the surrounding loop."
          : kind === "continue"
            ? "Skips to the next iteration of the surrounding loop."
            : "Returns a value from the surrounding function or script."}
      </HintLine>
    </div>
  );
}
