# Copy, tidy and delete workflows

Copy a workflow to begin another one from it, give a set of workflows clear names, and delete what is not needed.

## Before

Every call needs `resourceId`, the id of one Workflow Applet in a project. `rprp resource ls --all` lists them (type
`rightplace.workflow.collection`), and a copied context names it. When there are several and the person did not say which,
ask.

`@rightplace/workflow.list` with `{ "resourceId" }` shows what is there: `id`, `name`, `description`, `icon`, `updatedAt` (milliseconds).

## Copy

`@rightplace/workflow.duplicate` with `{ "resourceId", "id" }` and, if you have one, `name`. The copy has its own `id`, and the script,
description and icon of the first one. Without `name` it is called "<name> copy", then "<name> copy 2". It answers the new
record. A copy stays in the same Workflow Applet. To bring one to another, read it with `@rightplace/workflow.get` `{ "resourceId", "id" }`
and make it there with `@rightplace/workflow.create` `{ "resourceId", "name", "description", "icon", "script" }`: the
`resourceId` of the other one, and the rest as `get` gave it.

## Tidy

There are no folders: the names and descriptions are what a person finds a workflow by. Show the person the old and the new
names first, then change them one at a time with `@rightplace/workflow.update` `{ "resourceId", "id", "name", "description" }`. The list is
in the order the workflows were made, and a change does not move them.

To find two that are the same, compare their scripts with `get`, not their names.

## Delete

`@rightplace/workflow.delete` with `{ "resourceId", "id" }` removes the workflow and its script for good. There is no trash.

1. Name each workflow you would delete to the person, and wait for a clear yes to these ones.
2. Delete them one at a time. Each answers `{ "deleted": true, "id" }`.
3. Read `list` once more and say what is left.

`NOT_FOUND` means it is gone already.
