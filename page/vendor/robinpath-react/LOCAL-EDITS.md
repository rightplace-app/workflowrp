# Local edits of the copied RobinPath editor

`src/` is a copy of `robinpath-project/apps/robinpath-react/src` (commit in
`../vendor.json`). To copy it again: replace `src/`, then make these edits.
`git log -- page/vendor/robinpath-react/src` shows them as one diff on top of
the plain copy.

Not from the source: `entry.js` and `entry.d.ts` (what the page may import, with
its types) and `shims/`.

## Imports sent to `shims/`

| File | Edit | Why |
|---|---|---|
| `RobinPathNodes/atoms/{clipboard,execution,script}.ts`, `components/NodeRenderer.tsx`, `components/ReactFlowCanvas/CustomNodes.tsx` | `jotai/utils` is `shims/jotai-utils` | The kit provides `jotai` only |
| `RobinPathEditor.tsx`, `components/EditorPreview.tsx`, `components/ObjectEditor.tsx` | `@monaco-editor/react` is `shims/monaco-react` | RightPlace's own code editor instead of a second Monaco from a CDN |
| `components/FormBuilder/FormBuilder.tsx`, `components/VariableTable/VariableTable.tsx`, `hooks/useWindowDragging.ts`, `utils/themeUtils.ts` | `localStorage` is `shims/storage` | A page has no `localStorage` |

## Nothing runs (`shims/run-available.ts`)

`RUN_AVAILABLE` is `false`. Set it to `true` and pass `onRemoteExecution` when a
workflow can run.

| File | Edit |
|---|---|
| `RobinPathNodes.tsx` | The run handlers are `undefined`: no Run All, no Cmd+Enter, nothing in the command palette or the node menu |
| `components/RobinPathGraphSection.tsx` | No result drawer without `onRun` |
| `components/ReactFlowCanvas/CustomNodes.tsx` | No "Run this node" button without `onRunNode` |
| `components/NodeEditor/components/NodeEditorTabs.tsx` | No Result tab |
| `components/ASTNavigator.tsx` | No Nodes / Variables tabs: variables have a value only after a run |
| `components/KeyboardShortcutsOverlay/KeyboardShortcutsOverlay.tsx` | No "Run script" line |

## Other

| File | Edit | Why |
|---|---|---|
| `RobinPathEditor.tsx` | Monaco is imported as a type only, `loader.config` is gone | The shim loads Monaco |
| `RobinPathEditor.tsx` | `monacoThemeProp` is a dependency of `handleEditorDidMount` | Without it the first code editor kept no theme and showed white on dark |
| `components/NodeForm.tsx` | No reset while a change waits to be written | Typing a field back to what it was when the node was opened brought the value before that back |
| `components/assignmentNode/AssignmentNodeForm.tsx`, `utils/astUpdaters.ts` | A new name leaves the value alone; a new value takes the place of the old one; "Result of a command" is shown | Renaming the variable of `$x = math.add($a, $b)` emptied its value |
| `components/NodeEditor/NodeEditor.tsx` | A loop or `node` block changed in its own tab is changed in the whole tree | It was looked for among the steps inside it, so the change was lost |
| `components/ui/Select.tsx` | Draws the package's own `CustomSelect` from the same `<option>` children | No native select in RightPlace |
| `components/NodeEditor/editors/thinkBlock.tsx` | Uses `Select` | The same |
| `components/MetadataDisplay.tsx` | The module name is text, not a link | It used `window.open` and `window.alert`; no module has an address |

## Known, left as it is

- `FormBuilder.tsx` calls `confirm()`. The page does not pass `formBuilder`, so it is never shown.
- Many stylesheets set their own text sizes and some faint text. `page/workflow.css`
  switches off the hover animations; `page/lib/robinpath-theme.ts` sets the colours,
  the font and the sizes that are variables.
