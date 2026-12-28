/**
 * `together` runs N branches concurrently. The only editable thing is
 * which branches exist — adds/removes happen on the canvas, not here.
 */
import { ReadOnlyRow, HintLine, type SimpleEditorProps } from "./shared";

export function TogetherBlockSimpleEditor({ node }: SimpleEditorProps) {
  const n = node as any;
  const branches = Array.isArray(n.branches) ? n.branches : [];
  return (
    <div className="panel-rp-node-editor__section">
      <ReadOnlyRow
        label="Parallel branches"
        value={`${branches.length} ${branches.length === 1 ? "branch" : "branches"}`}
      />
      <HintLine>
        Each branch runs concurrently. Add or remove branches on the canvas.
      </HintLine>
    </div>
  );
}
