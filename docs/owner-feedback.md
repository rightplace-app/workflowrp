# Owner feedback on the first cut

Board thread "RobinPath를 연구 하거나 개발했던 세션이 있었던 걸로 기억나는데",
2026-12-28. Each item is the owner's; status is kept here.

On 2026-12-29 the RobinPath node editor was replaced by an editor of our own (`page/canvas/`), and workflows can be run
from it. The statuses below are of the day they were written: where they name `LOCAL-EDITS.md`, `node-editor.test.ts` or
a screenshot of nodes, they speak of the editor before. What is different now:

| Item | Now |
|---|---|
| F1, F4 | The same header, with Run left of Edit/Code. The steps are cards on a canvas |
| F5 | Also the last run ("Failed at step 13, after 2.1 s"), what was just done with Undo, and what is not finished or not saved |
| F6 | Main, functions and events. Blocks are folded and unfolded in their place and not opened on their own any more |
| F8 | The view of each part, and which blocks are folded |
| Steps in `while`, after `catch` and in `with` | Shown and counted |

| # | Item (owner's words in short) | Status |
|---|---|---|
| F1 | The node view matters most: "우리는 이 노드뷰에 굉장히 신경써야함". It is the default view. | done: every workflow opens with its nodes, also after Code was the last choice ("Both" is kept). `shots/1-node-view-one-header.png` |
| F2 | The dots behind the node view are too strong; tone them down slightly. | done in `page/workflow.css`: 10% of the text colour, so they are faint in dark and in light. Seen in dark; light not seen |
| F3 | Turn off the Alpha ribbon on this Applet. | done: `applet.json` `maturity` is `stable` |
| F4 | Three things look like headers at the top (name + Save button; the description field; the editor's own bar). Bring them into one clean header. | done: one row with the step tree button, name, open part, save state, Edit/Code, Copy context, details, settings. The description is in "Name and description" (the details button, or the row's menu). Saving is automatic; Cmd+S saves at once. `shots/1-node-view-one-header.png` |
| F5 | Work out what belongs in RightPlace's global footer and put it there. | done with `workspaces.setFooter`: workflow and open part, number of steps, "1 problem" (a click goes to its line in Code), and line and column while code is shown. The save state is in the header only. `shots/5-code-view-footer.png` |
| F6 | RobinPath has its own tabs inside the editor (usually one, "main"). Move them into the left sidebar menu: each tab is a nested child under its workflow (the file) in the sidebar (owner's clarification). | done: main, every function and event, and the blocks opened on their own (with a close button) are rows under their workflow; the strip and the breadcrumb row are gone. `shots/2-sidebar-parts.png`, `3-opened-block.png`, `4-function-part.png` |
| F7 | First "use the RobinPath logo as the Applet logo", then (2026-12-28): the workflow icon, never the robin. | done: `applet.json` `icon` is `Workflow`, and the page no longer asks for RightPlace's RobinPath mark. A tab that was open before keeps the robin until it is closed and opened again. A tab opened by an agent (`rprp open`) shows RightPlace's general icon: such a tab does not carry the Resource's type, and a page can only name icons of a fixed list without a workflow in it |
| F8 | Keep each part's panning and zoom, per workflow and part, and delete it when the part is closed or the workflow is deleted ("지우는거 잊지 말고"). | done: `page/lib/canvas-views.ts`, one row of Applet State per Resource. Opened blocks come back too, with their view, until they are closed. Goes when a block is closed, when a function or event is gone from the script, and when a workflow is deleted, from here or from outside. When the Applet is not open at that moment, it goes the next time it is opened |
| F9 | A few more tools strictly about workflows. | done: `duplicate`, `search`, `outline`. The outline is held to what the page shows by scripts both sides are tested with (`backend/src/outline-fixtures.json`) |
| F10 | Skills strictly about workflows; the language skill lives elsewhere. | done: `skills/`: find and read, create from a script, change, copy or delete |

## Found on the way

| Item | Status |
|---|---|
| The list jumped while typing | done: sorted by when a workflow was made |
| A step added at the end landed in the middle when the script has functions or events | done (`LOCAL-EDITS.md`) |
| A number typed in Add Node was written as text; Add Node right after typing wrote `null` | done (`LOCAL-EDITS.md`) |
| The Parameters field of a function was empty, and changes on the header card of a function's or event's own view were lost | done (`LOCAL-EDITS.md`) |
| `list` failed 13 times with `METHOD_PERMISSION_DENIED` | not a fault of the page: calls with no or a wrong Resource id. None since |
| With a syntax error in the script, the nodes stayed editable on the old text: deleting a node took another line out of the script | done (`LOCAL-EDITS.md`): the nodes are faded and cannot be used, but the canvas still pans and zooms; a notice names the error, and "Fix in Code" opens Code at its line. `shots/7-script-cannot-be-read.png` |
| The footer counted all steps while a function was open, and old steps while the script could not be read | done: the steps of the open function or event; none while there is a problem |
| The sidebar keeps the last known parts while the script cannot be read | left: they would come and go with every keystroke in Code |
| The code editor's first opening was a blank area | done: a loading skeleton |
| Add Node offered the 12 modules of the language, not `log`, `set`, `if`, `for` | done: "Basic steps" stands first in the list, each opens its form. `shots/8-add-node-basic-steps.png` |
| An `if` with nothing in it had no place to add a step | done (`LOCAL-EDITS.md`). `shots/9-empty-if-takes-a-step.png` |
| Why a step could not be added was told to the console only | done: shown above the button |
| The language does not read a `for` with no line in it | a new one gets a blank line; deleting a loop's last step from the nodes is still refused |
| A view, or the open part itself, went to another part when steps came or went above it | done: functions and events are followed by name, two of one name by their order; the horizontal layout does not touch the stored views |
| `set $price as $total` typed in Add Node was written as `null`; lists, objects and `$( )` too; `[완료]` in a Log became an empty list | done (`LOCAL-EDITS.md`), with tests of what is typed and what is written (`page/lib/node-editor.test.ts`) |
| An `if` or `together` opened on its own showed only its header, and an opened `if` lost its name | done (`LOCAL-EDITS.md`) |
| The Delete key in a function's own view took the whole function out of the script | done: only steps inside it |
| `outline` miscounted text for a model with a bracket, an apostrophe or a `;` in it, and `with $a, $b` | done, four scripts added to the fixtures |
| A backslash typed in Add Node is not escaped (`C:\new` gets a line break), and `$5 off` typed in a Log is read as code | left |
| Steps in `while`, after `catch` in a `do`, and in a `with` block are not counted | done: the page reads the script itself now (`page/canvas/model/read.ts`) and shows these steps; `outline` has the same rules and counts them, too |
