# Workflow

Keep RobinPath workflows in a project: create, read, change and delete them.
Running a workflow is not part of this Applet yet.

One Resource (`rightplace.workflow.collection`) is one folder, with one folder per workflow:

```text
<resource folder>/<workflowId>/meta.json   id, name, description, icon, createdAt, updatedAt
<resource folder>/<workflowId>/index.rp    the RobinPath script
```

`backend/` holds the Rust methods and `page/` the screen; both use the same methods agents use.
The script editor is behind `page/components/WorkflowEditor.tsx`: the RobinPath node editor, copied
into `page/vendor/robinpath-react/` (its `LOCAL-EDITS.md` lists what differs from the source).
The parts of a script (main, its functions and events, and blocks opened on their own) are rows under their
workflow in RightPlace's left sidebar (`page/lib/workflow-host-sidebar.ts`); what the page says in the footer is
in `page/components/WorkflowView.tsx`.
`page/lib/robinpath-language.ts` writes a changed step into the script and keeps the rest as it is.

```bash
cd backend && cargo test
pnpm typecheck
pnpm test
```
