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

## The page shows the tabs and the header

| File | Edit | Why |
|---|---|---|
| `RobinPathNodes/types.ts`, `RobinPathNodes.tsx` | New props `activeTab` (the open tab, named by the page), `controls` (`closeTab`, `showCode`) and `onFixInCode` (the page shows the code at the line of the problem). Outward the page uses `onUiStateChange`, which was there | A workflow's functions, events and opened blocks are rows in RightPlace's left sidebar |
| `components/TabBar.tsx` | `hideTabs`: no tab strip when `activeTab` is given | The same. The bar itself is the page's one header row, through `headerLeft` and `headerRight`, which were there |
| `hooks/useTabManager.tsx`, `utils/astParts.ts` (`movedKey`, `nthOfName`) | A function's or event's tab follows it by name when steps above it come or go, two of one name by their order; a tab whose place holds another kind of step closes. | A tab is a place in the script (`root-2`), so it showed whatever moved there. |
| `utils/nodeUtils.tsx` (`tabLabel`), `hooks/useNodeSelection.tsx`, `hooks/useTabManager.tsx` | One name for an opened block, in place of five ways to make it | `if $total > 3` was called "if block" after the next change |
| `components/RobinPathGraphSection.tsx`, `ReactFlowCanvas/useASTToFlow.ts`, `ReactFlowCanvas/ReactFlowCanvas.tsx` | An `if` or `together` opened on its own is drawn whole, with its branches | Only its header card was there: its steps are not in `body` |
| `hooks/useKeyboardShortcuts.ts`, `hooks/useGraphCanvasShortcuts.ts`, `components/RobinPathGraphSection.tsx` | In the tab of a block, the Delete and Cut keys take steps inside it, never the block (Delete in the block's own menu still does); a right-click on several chosen steps finds them in every tab | The block is the chosen step when its tab opens, so Delete took the whole function out of the script |
| `RobinPathNodes.tsx` | A part the page asked for is opened once, not again at every new tree | When a tab moved with its step, the page still had the old place, and the step that is there now was opened and kept as a block |
| `RobinPathEditor.tsx` | `onReady` gives the Monaco editor | Cursor position in the footer, going to a line |

`page/workflow.css` hides the breadcrumb row: the header names the open part.

## The nodes change only the script they were read from

A step is found in the script by its line. While the script could not be read,
or had just been changed elsewhere, the nodes on screen were of an older text,
and a change of them took lines out of the new one.

| File | Edit |
|---|---|
| `atoms/ast.ts`, `atoms/index.ts` | `astScriptAtom`: the script the tree was read from. `treeAtom` sets both together, with the functions and events. `nodesLockedAtom`: why the nodes are of an older script |
| `RobinPathNodes.tsx` | Everything the nodes write goes through `nodesMayWrite`; what does not fit is refused with a message. Undo, redo and Format do not depend on the nodes and still work |
| `components/RobinPathGraphSection.tsx` | While locked: no form is open, and the notice says why, with "Fix in Code". Props `onRestoreScript` and `onFixInCode` are new |
| `components/ReactFlowCanvas/ReactFlowCanvas.tsx` | While locked: the layer with the nodes is `inert`, so the mouse reaches the pane under it and still pans (by dragging too) and zooms; nothing can be selected, moved, deleted or added, and there is no menu |
| `hooks/useASTGeneration.ts`, `utils/astParts.ts` | One reader instead of two; it leaves a tree alone that is of this script already; an error stays until the script can be read. The flags `isUpdatingFromNodeEditorAtom` and `lastScriptFromNodeEditorAtom` have no use left |
| `components/NodeEditor/NodeEditor.tsx`, `components/NodeEditor/hooks/useNodeEditorActions.ts` | A change after which the script could not be read is shown as an error and not written |

## Each tab keeps its panning and zoom

| File | Edit |
|---|---|
| `types.ts`, `RobinPathNodes.tsx`, `contexts/RobinPathOpsContext.tsx` | New prop `canvasViews`: `get(tab)` and `keep(tab, view)`. The page stores the views (`page/lib/canvas-views.ts`). Only for the orientation the editor opens with, in every tab: the other one is not remembered either |
| `components/ReactFlowCanvas/ReactFlowCanvas.tsx` | A canvas opens with the kept view, and hands over every later one. What the first layout gave is not kept, so a part nobody moved still fits a growing script. `nth` of the tab tells two parts of one name apart |
| `components/ReactFlowCanvas/useLayoutNodes.ts` | `onFirstFit`: the first layout does not fit a kept view, and tells when it has fitted another |

## Add Node offers the steps of the language

The page passes a module `core` with `log`, `set`, `if` and `for` (`page/lib/core-steps.ts`); the editor
already wrote a `core` step without a prefix and had the `expression` field for a condition.

| File | Edit |
|---|---|
| `components/NodeEditor/components/AddModePanel.tsx` | The steps of `core` stand in the list by name, not behind a module row. Why a step could not be added is shown; it went to the console only |
| `components/NodeEditor/nodeFactory.ts`, `components/NodeEditor/NodeEditor.tsx` | `coreStepCode`: the text of a new `log`, `set`, `if` or `for`, which is parsed before it is added. An empty field is refused with a message; it became `null`, and a missing name became `$x`. Every line of a new step is set in, not only the first |
| `utils/astUtils.ts` | `argToCode` writes a list, an object, `$( )` and `$`, which were left out, for steps of modules too. The `assignment` of `astNodeToCode` is gone: `coreStepCode` writes a new `set` |
| `components/ReactFlowCanvas/useASTToFlow.ts` | An `if` with nothing in it keeps the label of its branch, whose `+` adds the first step; there was no way to put one in |

## Other

| File | Edit | Why |
|---|---|---|
| `RobinPathEditor.tsx` | Monaco is imported as a type only, `loader.config` is gone | The shim loads Monaco |
| `RobinPathEditor.tsx` | `monacoThemeProp` is a dependency of `handleEditorDidMount` | Without it the first code editor kept no theme and showed white on dark |
| `components/NodeForm.tsx` | No reset while a change waits to be written | Typing a field back to what it was when the node was opened brought the value before that back |
| `components/assignmentNode/AssignmentNodeForm.tsx`, `utils/astUpdaters.ts` | A new name leaves the value alone; a new value takes the place of the old one; "Result of a command" is shown | Renaming the variable of `$x = math.add($a, $b)` emptied its value |
| `components/ReactFlowCanvas/useASTToFlow.ts`, `atoms/execution.ts` | A step's key counts the functions and events above it; events use `root-` keys as all steps do | A step added after the last one landed as many steps too early as there were functions and events; the step tree opened the wrong step |
| `components/NodeForm.tsx` | In Add Node a typed value is handed over at once, not after 150 ms | "Add Node" right after typing wrote `null` |
| `utils/astUpdaters.ts` (`newArg`), `components/NodeEditor/NodeEditor.tsx` | In Add Node a number typed for a parameter that takes numbers is a number, `""` is an empty text, and spaces around `$price` are left out. Text in brackets is a list or an object only when it is one from end to end. `true`, `false` and `null` are themselves where any value fits | `math.add` got `"12"`; `if` reads the text `"false"` as true; `[INFO] done [ok]` became three values and `[완료]` an empty list |
| `components/NodeEditor/NodeEditor.tsx` | The forms of blocks get the step from the tree that is written back | A second change, or one on the header card of a block's own tab, was lost |
| `components/NodeEditor/editors/shared.tsx` | Enter writes a changed text field, as leaving it does | Enter did nothing |
| `components/NodeEditor/editors/defineFunction.tsx` | Parameters are read and written as `paramNames` | The field was empty; `@robinpath/core` uses that name |
| `components/NodeEditor/NodeEditor.tsx` | A loop or `node` block changed in its own tab is changed in the whole tree | It was looked for among the steps inside it, so the change was lost |
| `components/ui/Select.tsx` | Draws the package's own `CustomSelect` from the same `<option>` children | No native select in RightPlace |
| `components/NodeEditor/editors/thinkBlock.tsx` | Uses `Select` | The same |
| `components/MetadataDisplay.tsx` | The module name is text, not a link | It used `window.open` and `window.alert`; no module has an address |

## Known, left as it is

- The language does not read a `for` without a line in it, so a new one gets a blank line, and the last step of a loop cannot be deleted from the nodes.
- `FormBuilder.tsx` calls `confirm()`. The page does not pass `formBuilder`, so it is never shown.
- Many stylesheets set their own text sizes and some faint text. `page/workflow.css`
  switches off the hover animations; `page/lib/robinpath-theme.ts` sets the colours,
  the font and the sizes that are variables.
