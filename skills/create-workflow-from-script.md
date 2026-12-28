# Make a new workflow from a script

Put a script you already have into a Workflow Applet as a new workflow.

## Before

Every call needs `resourceId`, the id of one Workflow Applet in a project. `rprp resource ls --all` lists them (type
`rightplace.workflow.collection`), and a copied context names it. When there are several and the person did not say which,
ask.

A script is written in RobinPath. This skill does not teach the language: search for the RobinPath language guide
(`rprp discover skill --query "write a RobinPath script"`) before you write or change a script, and do not guess its syntax.

Look whether it is there already: `@rightplace/workflow.search` with `{ "resourceId", "query" }` and a word from its name. If one with the
same purpose exists, ask whether to change that one instead.

## Make it

`@rightplace/workflow.create` with

```json
{ "resourceId": "…", "name": "Daily order total", "description": "Adds up the day's orders.", "script": "…" }
```

- `name`: 1 to 120 characters, one line. Without it the workflow is called "Untitled workflow".
- `description`: optional, up to 2000 characters. Say what it is for, not how it works.
- `script`: optional, up to 1 MiB. Give it as it is, with its line breaks. A long script is easier from a file:
  `rprp call @rightplace/workflow.create --resource <resourceId> --set-str name="…" --set-file script=<file>`.
- `icon`: optional, `{ "name": "Zap", "color": "#f59e0b" }`. Leave it out unless the person asked for one.

The answer is the new record with its `id`. The script is kept as given: nobody checked it.

## Check

`@rightplace/workflow.outline` with `{ "resourceId", "id" }`: its functions and events must be the ones you wrote. Then tell the person the
name and the Workflow Applet it is in, and that it was not run.
