# The canvas

The node view of a workflow. It shows a script as sentences on cards and writes the same script back.

## The rules everything here keeps

1. **The script text is the only truth.** `model/read.ts` reads it into parts, lists and steps with the exact range of each. An edit replaces a range. Nothing is printed from a tree.
2. **What is not understood stays.** It is shown as text and never rewritten. A form that cannot show a step completely does not write it.
3. **One notion of a place**: a list and a position in it (`Place`). "+", paste, drop, "Add before", "Put into" all use it. When the place is gone, nothing is written: "This step could not be placed. Nothing was changed."
4. **The lines of a step** are the comment that touches it, its `@` lines, and the statement to its last line. An empty line ends them. Copy, cut, delete, move and duplicate all take these lines.
5. **A step has an identity** that lasts over edits, moves and changes made by others. Selection, panel, folds and a value being typed hold on to it, never to a line number.
6. **One draft for one value.** The card and the panel show the same draft. It belongs to its step and is written to that step only, and only while the step still has the text the draft began with.
7. **One selection** for canvas, step list, panel and code.
8. Below `model/` and `layout/` nothing knows React or the page, so all of it runs under `node --test`.

## Folders

| Folder | What is in it |
|---|---|
| `model/` | `types.ts` the contract · `tokens.ts`, `expr.ts`, `read.ts` reading · `edit.ts` every change of the script · `identity.ts` the same step after a change · `names.ts` who makes and who reads a name · `catalog.ts` the steps that can be added, with their values · `sentence.ts` the one place that puts a step into words · `fields.ts` the values of a step for the panel · `off.ts` why no step is shown as off yet |
| `layout/` | Sizes and positions as a plain function: boxes, lines, gaps |
| `state/` | Selection, folds, drafts, undo |
| `view/` | React: canvas, cards, frames, panel, step list, menus, and the run of the workflow (what runs it is `page/lib/run/`) |

The code editor and its checks still come from `page/vendor/robinpath-react`.
