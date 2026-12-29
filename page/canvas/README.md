# The canvas

The node view of a workflow. It shows a script as sentences on cards and writes the same script back.

## The rules everything here keeps

1. **The script text is the only truth.** `model/read.ts` reads it into parts, lists and steps with the exact range of each. An edit replaces a range. Nothing is printed from a tree.
2. **What is not understood stays.** It is shown as text and never rewritten. A form that cannot show a step completely does not write it.
3. **One notion of a place**: a list and a position in it (`Place`). "+", paste, drop, "Add before", "Put into" all use it. When the place is gone, nothing is written: "This step could not be placed. Nothing was changed." Several unfinished steps can wait at one position: `Place.before` names the one a new thing stands above. "Below" a block with nothing in it is its first way (`placeNext` in `state/drafts.ts`).
4. **The lines of a step** are the comment that touches it, its `@` lines, and the statement to its last line. An empty line ends them. Copy, cut, delete, move and duplicate all take these lines.
5. **A step has an identity** that lasts over edits, moves and changes made by others. Selection, panel, folds and a value being typed hold on to it, never to a line number.
6. **One draft for one value.** The card and the panel show the same draft. It belongs to its step and is written to that step only, and only while the step still has the text the draft began with.
7. **One selection** for canvas, step list, panel and code, **and one row of steps back** for all of them. The code editor has an undo of its own, which is never asked: it would take back what was done on the canvas without knowing it. A script that somebody else wrote is one of these steps, too, and is not taken back without a question.
8. Below `model/` and `layout/` nothing knows React or the page, so all of it runs under `node --test`.

## Folders

| Folder | What is in it |
|---|---|
| `model/` | `types.ts` the contract · `tokens.ts`, `expr.ts`, `read.ts` reading · `edit.ts` every change of the script · `identity.ts` the same step after a change · `names.ts` who makes and who reads a name · `catalog.ts` the steps that can be added, with their values · `sentence.ts` the one place that puts a step into words · `fields.ts` the values of a step for the panel · `off.ts` why no step is shown as off yet |
| `layout/` | Sizes and positions as a plain function: boxes, lines, gaps |
| `state/` | `editor.ts` everything a person can do, one function each · `core.ts` writes it, with `history.ts` for undo · `steps.ts`, `adding.ts`, `typing.ts`, `values.ts` with steps, a new step, a value · `drafts.ts` the order of unfinished steps · `changed.ts` what to look at after undo · `kept.ts` what is there again the next time |
| `view/` | React: canvas, cards, frames, panel, step list, menus, code, and the run of the workflow (what runs it is `page/lib/run/`) |

## Where to look

| What | Files |
|---|---|
| Steps that are not finished | They stand in the state, not in the script (`Unfinished`). `model/gap.ts` is the sign for an empty place in a condition, `state/beginning.ts` the values a new step begins with. When the last gap is filled the step goes into the script |
| Dragging | `view/canvas/drag.ts` and `drag-list.ts` say where a step would land and in which words, `drag-run.ts` follows the pointer, on the canvas and in the step list alike. It asks the model before the drop, so what it shows is what happens |
| Several steps | `use-moving.ts` draws the box, `choose-box.ts` finds the steps in it, `SeveralBar.tsx` offers what can be done. "Put into" is `editor.wrap`, its way back `take-out.ts` |
| Keys and menus | `canvas/keys.ts` is the only table of keys: menus, tooltips and the window "Keys" read it. `canvas/menu.ts` has all menus. "Everything by name" (`command-list.ts`) is made from them, so a new entry is in both |
| The canvas window | `camera.ts` are the rules by which it moves; `Canvas.tsx` keeps what one looks at in its place while the cards around it change. While a value is written it gets no smaller than 70%, because below that no card has a field; "See all of it" puts the value aside first (`editor.putAside`). What is outside of the canvas moves it with `CanvasControls` (`use-go-about.tsx`) |
| Far away | From 50% down `view/canvas/Short.tsx` draws the short cards, with the words from `layout/far-short.ts`: no number is ever cut. `Far.tsx` is "See all of it" when the part does not fit at 70%: `layout/far.ts` puts the sections side by side, `far-rows.ts` with sentences up to 60 steps, `far-bars.ts` as bars above that. Everything a card says with a sign is told there, too: failed, not saved, something left to do, changed by somebody else, cannot be read |
| The map | `layout/map.ts` has the numbers, `view/canvas/MapStrip.tsx` draws the strip at the right. It is there at 50% and below, and for parts higher than three windows, as long as the steps keep 400 pixels. It leads no further than the first and the last step |
| Found by a search | The step list finds (`list-rows.ts`) and tells it to `view/hits.ts`. The short cards, `HitMarks.tsx`, the map and the far view read it from there, so all of them mark the same steps. While the list has the focus it stays where it is, also in a narrow page, where the panel would take its place (`room.ts`) |
| A part one opens | `view/canvas/first-opening.ts` folds the blocks of a part with more than 60 steps, the first time only. `view/trail.ts` keeps the way back to the step one came from, and `goToPart` is the way to a function: with a step chosen, its first card is chosen there. `BackTo.tsx` is the button for the way back |
| Changes by others | `state/outside.ts` keeps which steps somebody else changed, until one looks at them. `view/canvas/signs.ts` makes the marks of a card from it, and the red sign for a value that is not saved, `Signs.tsx` draws them. `lib/saved-here.ts` tells a change made in another tab from one that an agent made. All of it is only in memory |
| Saved, not saved, not readable | `lib/draft.ts` saves and reads, one after the other, and asks when two have changed the script; its head has the rules, `lib/use-workflow-draft.ts` gives it to React. The header says it in a word (`Header.tsx`), the footer in a sentence with its button (`lib/footer-items.ts`), and `Problem.tsx` explains a script that cannot be read. `model/problems.ts` counts the problems for all of them, and `read.ts` names an open block once. `lib/when.ts` has the words for a time. The footer does not repeat a value that one just typed (`Notice.seen`) |
| A name in other places | `model/edit-names.ts` says where a name is used and whether the new one is taken (`inTheWay`), `view/values/renaming.ts` what the panel offers for it, `RenamePlaces.tsx` draws that |
| Code | `CodePane.tsx` writes only the letters that differ into the code editor. The code editor knows one kind of line end, the script may have both: `typedInto` in `code-lines.ts` leaves the others as they are. `code-lines.ts` leads from a line to its step and back, and keeps the cursor in its line when the lines around it change (`spotAfter`), `code-view.ts` is how it looks |

The code editor and its checks still come from `page/vendor/robinpath-react`.
