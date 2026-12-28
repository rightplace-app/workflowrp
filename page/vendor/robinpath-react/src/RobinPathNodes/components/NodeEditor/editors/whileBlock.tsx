/**
 * `while <condition> ... endwhile`. Same shape as ifBlock minus
 * else/elseif — surface the condition (read-only Arg) + body count.
 */
import { formatExpr } from "../../../utils/nodeUtils";
import { ReadOnlyRow, HintLine, type SimpleEditorProps } from "./shared";

export function WhileBlockSimpleEditor({ node }: SimpleEditorProps) {
  const n = node as any;
  const condition = formatExpr(n.condition);
  const bodyLen = (n.body ?? []).length;

  return (
    <div className="panel-rp-node-editor__section">
      <ReadOnlyRow label="Condition" value={condition} />
      <ReadOnlyRow label="Body" value={`${bodyLen} statements`} />
      <HintLine>
        Edit the condition and body via code mode for now — the structured
        editor lands in a follow-up.
      </HintLine>
    </div>
  );
}
