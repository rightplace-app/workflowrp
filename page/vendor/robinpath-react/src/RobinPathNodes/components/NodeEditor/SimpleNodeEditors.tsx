/**
 * Compatibility shim — the original 1165-line `SimpleNodeEditors.tsx`
 * has been split into one file per node type under `editors/`. This
 * shim re-exports everything from the new location so existing imports
 * (`NodeEditor.tsx:26`) keep working without churn.
 *
 * New code should import from `./editors` directly. After one release
 * window with this shim in place, callers will be migrated and this
 * file removed.
 */
export {
  SimpleNodeEditorFor,
  IfBlockSimpleEditor,
  WhileBlockSimpleEditor,
  ForBlockSimpleEditor,
  DoBlockSimpleEditor,
  DefineFunctionSimpleEditor,
  TogetherBlockSimpleEditor,
  OnBlockSimpleEditor,
  EmitSimpleEditor,
  ThinkBlockSimpleEditor,
  FlowControlSimpleEditor,
  ExpressionStatementSimpleEditor,
  CommentSimpleEditor,
} from "./editors";
export type { SimpleEditorProps } from "./editors";
