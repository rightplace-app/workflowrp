# Make a new workflow from a script

Put a script you already have into a Workflow Applet as a new workflow.

## Before

Every call needs `resourceId`, the id of one Workflow Applet in a project. `rprp resource ls --all` lists them (type
`rightplace.workflow.collection`), and a copied context names it. When there are several and the person did not say which,
ask.

A script is written in RobinPath. How to write it is not in this skill: the language guide is a skill of its own, elsewhere.
Do not guess the syntax.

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

When the workflow needs something from the person each time it runs, such as an address or a number, let it ask. Write one line for each at
the top of the script, above the first step:

```
@type string $email "Email" "" {required: true, placeholder: "name@example.com", help: "Who gets it"}
@type number $count "How many" 3 {min: 1, max: 10}
@type select $tone "Tone" "kind" {choices: ["kind", "short"]}
@type bool $urgent "Urgent" false
@type resource $doc "Document"
```

In this order: the kind (`string`, `multiline`, `number`, `bool`, `select`, `multiselect`, `date`, `datetime`, `json`, `resource`), the
name as the script reads it, the label the person sees, the value it has when nobody fills it in, and the rest in `{ }`. Without
`required: true` it is optional. The person gets exactly these fields before a run. Do not ask for a password this way.

### Tools of other Applets as steps

Every tool an installed Applet has can be a step. Write it with its full name, then the id of the Resource it works on, then one object
with its fields, as `rprp tool get <tool>` shows them without `resourceId`:

```
ask "Collect material on $topic. Answer with a Markdown document." from "Kai" into $text
approve "Save this document?" "$text" choose "docs" into $docs
  @rightplace/docs.createFromData $docs {items: [{type: "text", value: $text, label: $topic}]} into $saved
  log `Saved as $saved.path`
endapprove
```

- A tool with no Resource of its own (`scope` is `global`) takes only the object.
- `choose "<resource type>" into $name` behind an `approve` lets the person choose the Resource. Use it when you do not know which one
  they want. Otherwise write the id in quotes.
- RightPlace asks the person once whether this workflow may use the tool on that Resource, and again after an agent changed the
  workflow. You can not answer that, and only a person can start such a run.
- Tools tagged `safety:destructive` can not be steps.
- What a tool says when it fails is an error of its step. `do … catch $e … enddo` goes on after it.

The answer is the new record with its `id`. The script is kept as given: nobody checked it.

## Check

`@rightplace/workflow.outline` with `{ "resourceId", "id" }`: its functions and events must be the ones you wrote. Then tell the person the
name and the Workflow Applet it is in, and that it was not run.
