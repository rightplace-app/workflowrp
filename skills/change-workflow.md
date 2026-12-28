# Change a workflow

Change the name, the description, the icon or the script of a workflow without losing what is in it.

## Before

Every call needs `resourceId`, the id of one Workflow Applet in a project. `rprp resource ls --all` lists them (type
`rightplace.workflow.collection`), and a copied context names it. When there are several and the person did not say which,
ask.

A script is written in RobinPath. How to write it is not in this skill: the language guide is a skill of its own, elsewhere.
Do not guess the syntax.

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
- `invalid params for @rightplace/workflow.update`, with the name of the field: a name has 1 to 120 characters and a
  description at most 2000.
- `NAME_REQUIRED`: the name has only spaces in it.
- `SCRIPT_TOO_LARGE`: the script is over 1 MiB.
- `NOT_FOUND`: it was deleted. Do not make it again without asking.
