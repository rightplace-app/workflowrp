# Workflow

Keep RobinPath workflows in a project: create, read, change and delete them.
Running a workflow is not part of this Applet yet.

One Resource (`rightplace.workflow.collection`) is one folder, with one folder per workflow:

```text
<resource folder>/<workflowId>/meta.json   id, name, description, icon, createdAt, updatedAt
<resource folder>/<workflowId>/index.rp    the RobinPath script
```

`backend/` holds the Rust methods and `page/` the screen; both use the same methods agents use.
The script editor is behind `page/components/WorkflowEditor.tsx`.

```bash
cd backend && cargo test
pnpm typecheck
```
