# Workflow

Keep RobinPath workflows in a project: create, read, find, change, copy, delete and run them.

One Resource (`rightplace.workflow.collection`) is one folder, with one folder per workflow:

```text
<resource folder>/<workflowId>/meta.json   id, name, description, icon, createdAt, updatedAt
<resource folder>/<workflowId>/index.rp    the RobinPath script
```

`backend/` holds the Rust methods and `page/` the screen; both use the same methods agents use.
The editor is in `page/canvas/` (see its README): the steps on a canvas, the step list, the panel and the code, all of
one script. `page/components/WorkflowEditor.tsx` is the one place where it meets the page. Only the code editor and the
list of modules still come from the RobinPath node editor, copied into `page/vendor/robinpath-react/` (its
`LOCAL-EDITS.md` lists what differs from the source).
The parts of a script (main, its functions and events) are rows under their workflow in RightPlace's left sidebar
(`page/lib/workflow-host-sidebar.ts`). What the page says in the footer is in `page/lib/footer-items.ts`.

How a person left a workflow is in Applet State: its mode, its part, the chosen steps, what stood in the place of the panel,
each part's canvas, which blocks are folded, and what is not finished or not saved yet. The widths and the open notes are the
same for all workflows (`page/lib/editor-view.ts`), the open rows of the sidebar belong to the Resource (`page/lib/rows-left.ts`). It is in Applet
State, not in the workflow's files (`page/lib/canvas-views.ts`).
`outline` names the parts of a script for agents and counts their steps as the page does. For that, `backend/src/parts.rs`,
`blocks.rs`, `pieces.rs` and `values.rs` have the rules of the page's reader (`page/canvas/model/read.ts`) once more, in
Rust. A change of the reader is made there, too. Then add a script to `backend/src/outline-fixtures.json` and write the
page's answers with `node --experimental-strip-types page/lib/workflow-outline-cases.ts`. `pnpm test` and `cargo test`
both check against that file.

## Running

The Run button (⌘↩, and ⌘. to stop) runs the script as the editor shows it. The work is done by a program of its own,
RobinPath, one for all windows of the Applet. RightPlace publishes it as the sidecar `rightplace.robinpath` and checks it
at every start; its source and its packing are in `robinpath-project`, `apps/robinpath-rs/rp-robinpath-host/sidecar/`.
`applet.json` names it (`sidecars`), and no key and no switch is needed, in Dev mode neither. The first Run on a computer
finds it missing: RightPlace's page of Workflow in Settings opens (`ctx.sdk.setup.open`), and the workflow runs when all is
installed there. A RightPlace without that page asks in a window of its own after a press on "Install"
(`page/lib/run/program.ts`). It has to be on RightPlace's list of the lane before Workflow is released there.

The step list and the panel can be pulled wider at their edges, with RightPlace's own handle (`page/canvas/view/Edge.tsx`).
The run can also fill the whole place of the editor, and Escape brings it back.

A workflow can ask for values before it runs. A line for each at the top of its script says which, in the form of
RobinPath's own run form (`page/canvas/model/asks.ts`):

```
@type string $email "Email" "" {required: true, placeholder: "name@example.com", help: "Who gets it"}
@type number $count "How many" 3 {min: 1, max: 10}
@type select $tone "Tone" "kind" {choices: ["kind", "short"]}
```

The kind, the name, the label, the value it has when nobody fills it in, and more in `{ }`. The kinds are `string`, `multiline`,
`number`, `bool`, `select`, `multiselect`, `date`, `datetime`, `json`, `array`, `resource` (the id of a Resource) and `credential` (its name,
never a password); any other is a text. Without `required: true` a value is optional. Saved runs, the widget and Run in the editor show
these fields and nothing else; a run does not begin while a required one is empty. On the canvas the lines are one card of
their own, and no step takes them with it. For the language they do nothing: the program gets the values as its variables. A start value can
not be a list: the language does not read one there.

A run that is over in a moment is drawn once, when it is over (`page/lib/run/seen.ts`).

While it runs, the step it is at has a blue line around it on the canvas, and is marked in the step list and in the code
(dashed while it waits for an answer). Nothing can be changed until it is over or waits. "Run from here" (⌘⇧↩, the header, the
menu of a step) begins with the chosen step: the steps before it are gone through once more in silence, with the answers of
the last run, so nothing is asked, logged or waited for again. When a person approved something in it, only a person can begin there. `applet.json` asks for RobinPath 0.4.0, the first in which an approval can let the person choose; a computer with an older one is offered the new one like a missing one.

Two examples to try: `docs/examples/ask-then-approve.rp` asks an agent and shows its answer in an approval;
`docs/examples/research-to-docs.rp` lets an agent write a document and saves it with a tool of Docs, where the person chooses.

### The tools of the installed Applets

Each tool that an installed Applet declares is a step here, as it is: `@author/applet.verb $resource {fields} into $x`. Nothing is made
for that in any Applet, and nothing here knows one. `page/canvas/model/tool-steps.ts` makes the step and its form from the schema of the
tool, `page/canvas/view/values/ToolFields.tsx` draws the form, and "All steps" has them in its third part, by Applet.

RightPlace lists and calls them (`tools.list`, `tools.allow`, `tools.call` of its operations) and asks the person once for each workflow,
tool and Resource. `backend/src/tools.rs` adds what only Workflow knows: a tool is called once for its place in a run, also when the run
waits afterwards and goes on another day, and when somebody else than the person changed the workflow, RightPlace is told and asks again. What was allowed belongs to the script that runs: a run
with other steps than the workflow as it is saved is asked for on its own, and a workflow that was copied or made anew has nothing of it.
A tool may work for ten minutes, and a run with such a step may take fifteen. Design: `rightplace-project/docs/proposals/2027-01-01-workflow-applet-tools.md`.

| Where | What |
|---|---|
| `backend/src/run.rs` | Five methods for the page: whether the program is here, start it, write to it, ask for it, end it. They are no tools for agents |
| `page/lib/run/` | The runs of this page, without a screen: what is sent, what comes back, and every word about it (`words.ts`) |
| `page/components/runs/` | The saved runs: the form, the page of one with its history, and the widget in the right panel (`RunWidget.tsx`) |
| `page/lib/saved-runs.ts`, `page/lib/run/history.ts`, `backend/src/saved.rs` | What a saved run is, what came of it on this computer, and where both are kept |
| `page/canvas/view/panel/Run.tsx` | The run in the place of the panel: its state, the error, the last value, the log |

The page hears the program over an event that every page of the Applet gets. RightPlace never takes a listener away, so a
page that was closed and opened again hears each piece several times, all copies in a row. So before a run the page asks
the program about a run that nobody has, and counts how often the answer comes (`hearing.ts`). No answer at all within
ten seconds means that the page can not hear, and nothing is run. Reading and sending events needs no permission, so
none is asked for.

The program tells log lines and one end: the result, or an error with its line. It does not tell which step runs or what a
step gave, so nothing on the screen says it does. A `return` in the main steps ends the workflow well; the program calls
that an error without a line and leaves out the value, so the page says that it can not show it. Steps that need
something outside the language (files, the web) end the run with "is not available when a workflow runs here
yet". The program knows no `@disabled` either: such a step runs, and its card says so (`page/canvas/model/off.ts`). A
script that the editor can not read does not run at all, for the program would leave out what it can not read and call
the rest done. A run may take 60 seconds (fifteen minutes with a tool of an Applet), a script about 60,000 bytes. The last run of each workflow is kept until the page is
closed, and is written nowhere, except for one that waits.

A saved run is a workflow with values that are set at the top when it begins; the workflow stays as it is. Each is a file
(`runs/<id>.json` in the folder of the Resource), so it is on every computer the workflows are on. Its history (the last 100
runs with their logs) is only on the computer it ran on. The widget "Workflow runs" shows the saved runs of one Workflow Resource, starts
them and takes the answers to their questions.

A step that asks a person (`approve`) ends the run in the program. What it had so far goes into a database of this computer
that is never synchronized (`page/lib/run/keeper.ts`), and the question stands in Approvals, in the panel of the run and in
RightPlace's notifications. With the answer the script begins again with everything it was answered and goes on where it
asked. There is no method and no tool for the answer, so no agent can approve. Design: `docs/ask-approve-continue.md`.

`ask "Read this: $mail" from "Kai" as json like {"sum": 1} into $info` gives a prompt to an agent and waits in the same way.
The backend takes the answer only in the form the step asks for, and tells the agent what is wrong with another one. The agents are those that are connected to
RightPlace and that a person has let in (`backend/src/agents.rs`, in a database of this computer): an agent offers itself
after it got a line from "Connect an agent", gets a question as a message, and answers with a tool. Only the one that was
asked can answer, and only the person at the page lets one in.

Before a release:

- From 0.2.0 on a person allows new permissions (`resourceDb:*`, `notifications:send` and more), from 0.4.0 on also `projects:read`.
- `minHostVersion` has to name the first version of which every RightPlace can start such a program. 1.0.0-rc.21 is not
  that one, and 0.2.0 went out with it: those built before 2026-12-28 refuse the Applet with a technical message, or install it and Run does nothing.
- A browser that is paired with RightPlace can not open an Applet that asks for a `sidecars:` permission. So whoever uses
  Workflow there loses all of it with this version, not only Run. That is for the owner to decide, and to be told.
- The tools of Applets need a RightPlace with the operations `tools.*` (after 1.0.0-rc.21). An older one refuses the permission `tools:call`.
- What a run writes is on that event, so another page that RightPlace itself has signed can read it, too.

`skills/` tells agents how to work with workflows. How to write RobinPath is another skill, not here.

## Checks

```bash
cd backend && cargo test
pnpm typecheck
pnpm test
```
