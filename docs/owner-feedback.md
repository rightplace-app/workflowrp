# Owner feedback on the first cut

Board thread "RobinPath를 연구 하거나 개발했던 세션이 있었던 걸로 기억나는데",
2026-12-28. Each item is the owner's; status is kept here.

| # | Item (owner's words in short) | Status |
|---|---|---|
| F1 | The node view matters most: "우리는 이 노드뷰에 굉장히 신경써야함". It is the default view. | done: every workflow opens with its nodes, also after Code was the last choice ("Both" is kept). `shots/1-node-view-one-header.png` |
| F2 | The dots behind the node view are too strong; tone them down slightly. | done in `page/workflow.css`: 10% of the text colour, so they are faint in dark and in light. Seen in dark; light not seen |
| F3 | Turn off the Alpha ribbon on this Applet. | done: `applet.json` `maturity` is `stable` |
| F4 | Three things look like headers at the top (name + Save button; the description field; the editor's own bar). Bring them into one clean header. | done: one row with the step tree button, name, open part, save state, Edit/Code, Copy context, details, settings. The description is in "Name and description" (the details button, or the row's menu). Saving is automatic; Cmd+S saves at once. `shots/1-node-view-one-header.png` |
| F5 | Work out what belongs in RightPlace's global footer and put it there. | done with `workspaces.setFooter`: workflow and open part, number of steps, "1 problem" (a click goes to its line in Code), and line and column while code is shown. The save state is in the header only. `shots/5-code-view-footer.png` |
| F6 | RobinPath has its own tabs inside the editor (usually one, "main"). Move them into the left sidebar menu: each tab is a nested child under its workflow (the file) in the sidebar (owner's clarification). | done: main, every function and event, and the blocks opened on their own (with a close button) are rows under their workflow; the strip and the breadcrumb row are gone. `shots/2-sidebar-parts.png`, `3-opened-block.png`, `4-function-part.png` |
| F7 | Use the RobinPath logo as the Applet logo. | done: `public/applet-icon.svg` (the coloured robin, in the project sidebar and wherever RightPlace draws the Applet's icon); the tab and the sidebar header show RightPlace's own one-colour RobinPath mark (`updateTab({ icon: "robinpath" })`). `shots/6-applet-icon-project-sidebar.png` |

## Found on the way

| Item | Status |
|---|---|
| The list jumped while typing | done: sorted by when a workflow was made |
| A step added at the end landed in the middle when the script has functions or events | done (`LOCAL-EDITS.md`) |
| A number typed in Add Node was written as text; Add Node right after typing wrote `null` | done (`LOCAL-EDITS.md`) |
| The Parameters field of a function was empty, and changes on the header card of a function's or event's own view were lost | done (`LOCAL-EDITS.md`) |
| `list` failed 13 times with `METHOD_PERMISSION_DENIED` | not a fault of the page: calls with no or a wrong Resource id. None since |
| With a syntax error in the script, the nodes stayed editable on the old text: deleting a node took another line out of the script | done (`LOCAL-EDITS.md`): the nodes are faded and cannot be used, a notice names the error and opens Code. `shots/7-script-cannot-be-read.png` |
| The footer counted all steps while a function was open, and old steps while the script could not be read | done: the steps of the open function or event; none while there is a problem |
| The sidebar keeps the last known parts while the script cannot be read | left: they would come and go with every keystroke in Code |
| The code editor's first opening was a blank area | done: a loading skeleton |
| Add Node offers the 12 modules of the language, not `log`, `set`, `if`, `for` | open: the source package has no description of them |
