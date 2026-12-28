/**
 * Editor dispatcher — picks the right per-type editor for the selected
 * node and returns it. Returns `null` for node types that have their
 * own full-fat renderer in `NodeEditor.tsx` (assignment, command,
 * commandCall, prompt_block, forLoop), so the parent doesn't render
 * both.
 *
 * Each editor lives in its own file under `editors/` — one per node
 * type. The switch is the only routing surface; adding a new node type
 * is one new file + one new `case`.
 */
import type { SimpleEditorProps } from "./shared";
import { ReadOnlyRow, HintLine } from "./shared";

import { IfBlockSimpleEditor } from "./ifBlock";
import { WhileBlockSimpleEditor } from "./whileBlock";
import { ForBlockSimpleEditor } from "./forBlock";
import { DoBlockSimpleEditor } from "./doBlock";
import { DefineFunctionSimpleEditor } from "./defineFunction";
import { TogetherBlockSimpleEditor } from "./togetherBlock";
import { OnBlockSimpleEditor } from "./onBlock";
import { EmitSimpleEditor } from "./emit";
import { ThinkBlockSimpleEditor } from "./thinkBlock";
import { FlowControlSimpleEditor } from "./flowControl";
import { ExpressionStatementSimpleEditor } from "./expressionStatement";
import { CommentSimpleEditor } from "./comment";

export type { SimpleEditorProps } from "./shared";
export { IfBlockSimpleEditor } from "./ifBlock";
export { WhileBlockSimpleEditor } from "./whileBlock";
export { ForBlockSimpleEditor } from "./forBlock";
export { DoBlockSimpleEditor } from "./doBlock";
export { DefineFunctionSimpleEditor } from "./defineFunction";
export { TogetherBlockSimpleEditor } from "./togetherBlock";
export { OnBlockSimpleEditor } from "./onBlock";
export { EmitSimpleEditor } from "./emit";
export { ThinkBlockSimpleEditor } from "./thinkBlock";
export { FlowControlSimpleEditor } from "./flowControl";
export { ExpressionStatementSimpleEditor } from "./expressionStatement";
export { CommentSimpleEditor } from "./comment";

import type React from "react";

export function SimpleNodeEditorFor({
  node,
  onCommit,
  ast,
  formManifest,
  formValues,
}: SimpleEditorProps): React.ReactElement | null {
  const common = { node, onCommit, ast, formManifest, formValues };
  switch (node.type) {
    case "ifBlock":
      return <IfBlockSimpleEditor {...common} />;
    case "forBlock":
    case "forLoop":
      return <ForBlockSimpleEditor {...common} />;
    case "whileBlock":
    case "while":
      return <WhileBlockSimpleEditor {...common} />;
    case "doBlock":
    case "do":
    case "node":
      return <DoBlockSimpleEditor {...common} />;
    case "defineFunction":
    case "define":
      return <DefineFunctionSimpleEditor {...common} />;
    case "togetherBlock":
    case "together":
      return <TogetherBlockSimpleEditor {...common} />;
    case "onBlock":
      return <OnBlockSimpleEditor {...common} />;
    case "emit":
    case "emitStatement":
      return <EmitSimpleEditor {...common} />;
    case "think":
    case "thinkBlock":
      return <ThinkBlockSimpleEditor {...common} />;
    case "expressionStatement":
      return <ExpressionStatementSimpleEditor {...common} />;
    case "break":
    case "continue":
    case "return":
    case "returnStatement":
      return <FlowControlSimpleEditor {...common} />;
    case "comment":
      return <CommentSimpleEditor {...common} />;
    // Types with their own full-fat renderer in NodeEditor.tsx —
    // return null so this dispatcher doesn't double-render.
    case "assignment":
    case "shorthand":
    case "command":
    case "commandCall":
    case "prompt_block":
      return null;
    default:
      // Catch-all so unknown / new node types never open with an
      // empty Configure tab.
      return (
        <div className="panel-rp-node-editor__section">
          <ReadOnlyRow label="Node type" value={node.type ?? "unknown"} />
          <HintLine>
            No dedicated editor for this node type yet. Edit it via the
            code tab — selecting it on the canvas surfaces its shape
            here as a fallback.
          </HintLine>
        </div>
      );
  }
}
