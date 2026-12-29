# Find a workflow and read it

Find one workflow among those a Workflow Applet keeps, and read what it says. Nothing here changes a workflow, and nothing
runs one: only a person can, with the Run button in the editor.

## The Workflow Applet

Every call needs `resourceId`, the id of one Workflow Applet in a project. `rprp resource ls --all` lists them (type
`rightplace.workflow.collection`), and a copied context names it. When there are several and the person did not say which,
ask.

## Find it

- By words in it: `@rightplace/workflow.search` with `{ "resourceId", "query" }`. The query is one piece of text looked for as it stands, in
  the name, the description and the script; letter case does not matter. It answers

  ```json
  { "workflows": [{ "id": "…", "name": "…", "matchedIn": ["name", "script"], "lineCount": 3,
      "lines": [{ "line": 12, "text": "…" }] }], "total": 1 }
  ```

  `lines` holds the first 10 matching lines, each cut to 200 characters; `lineCount` says how many there are. `limit`
  (1 to 50, else 20) is the most workflows it answers, and `total` how many there are.
- All of them: `@rightplace/workflow.list` with `{ "resourceId" }`, newest first: `id`, `name`, `description`, `icon`, `updatedAt`.

Two workflows can have the same name. Go on with the `id`, never with the name.

## Read it

1. `@rightplace/workflow.outline` with `{ "resourceId", "id" }` gives its parts without the script: `main` with the number of steps of the
   whole script, then each function and event with `kind`, `name`, `line` and `steps`. It is short: ask it first when the
   question is what a workflow is made of. It counts the steps as the page shows them, and does not say whether the script is right.
2. `@rightplace/workflow.get` with `{ "resourceId", "id" }` gives the whole record with `script`. A script can be up to 1 MiB.

Tell the person the workflow's name, what it is made of, and the lines that answer the question, with their line numbers.

## When it does not work

- `NOT_FOUND`: no workflow has this id here. It was deleted, or it is in another Workflow Applet.
- `RESOURCE_REQUIRED`: the call had no `resourceId`.
