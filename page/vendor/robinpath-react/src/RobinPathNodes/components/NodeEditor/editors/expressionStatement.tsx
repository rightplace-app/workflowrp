import { formatExpr } from "../../../utils/nodeUtils";
import { ReadOnlyRow, HintLine, type SimpleEditorProps } from "./shared";

export function ExpressionStatementSimpleEditor({ node }: SimpleEditorProps) {
  const n = node as any;
  // Expression statements in the TS AST may carry the value under
  // `expression`, `value`, or `command`. Try them in priority order.
  const expression = n.expression ?? n.value ?? n.command;
  return (
    <div className="panel-rp-node-editor__section">
      <ReadOnlyRow label="Expression" value={formatExpr(expression)} />
      <HintLine>
        A bare expression at the top level becomes the script's final
        result. Edit the expression in code mode.
      </HintLine>
    </div>
  );
}
