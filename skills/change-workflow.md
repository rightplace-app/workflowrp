# Change a workflow

Change the name, the description, the icon or the script of a workflow without losing what is in it.

## Before

Every call needs `resourceId`, the id of one Workflow Applet in a project. `rprp resource ls --all` lists them (type
`rightplace.workflow.collection`), and a copied context names it. When there are several and the person did not say which,
ask.

A script is written in RobinPath. This skill does not teach the language: search for the RobinPath language guide
(`rprp discover skill --query "write a RobinPath script"`) before you write or change a script, and do not guess its syntax.

Find the workflow's `id` with `@rightplace/workflow.search` `{ "resourceId", "query" }` or `@rightplace/workflow.list` `{ "resourceId" }`.

## Name, description or icon

`@rightplace/workflow.update` with `{ "resourceId", "id" }` and only what changes: `name`, `description`, or `icon`
(`{ "name", "color" }`, or `null` for none). What you leave out stays.

## The script

`update` takes the whole script, not a part of it.

1. Read it: `@rightplace/workflow.get` with `{ "resourceId", "id" }`. Keep `script` and `updatedAt`.
2. Change only the lines that need it. Comments, blank lines and the rest stay as they are.
3. The person may be editing it in the window. Read it once more right before you write: when `updatedAt` is another one,
   take the new script and make your change in that.
4. Write it: `@rightplace/workflow.update` with `{ "resourceId", "id", "script" }`. A long script is easier from a file:
   `rprp call @rightplace/workflow.update --resource <resourceId> --set-str id=<id> --set-file script=<file>`.
5. Read it back with `get` and compare it with what you wrote. `@rightplace/workflow.outline` with `{ "resourceId", "id" }` shows whether
   its functions and events are still there.

There is no undo for you. Before a large change make a copy with `@rightplace/workflow.duplicate` `{ "resourceId", "id" }`, or keep the old
script until the person agrees. An open window shows the change by itself.

Tell the person which lines changed.

## When it does not work

- `NOTHING_TO_UPDATE`: the call had an `id` and nothing to change.
- `NAME_REQUIRED`, `NAME_TOO_LONG`, `DESCRIPTION_TOO_LONG`, `SCRIPT_TOO_LARGE`: over the limits of 120 characters, 2000
  characters and 1 MiB.
- `NOT_FOUND`: it was deleted. Do not make it again without asking.
