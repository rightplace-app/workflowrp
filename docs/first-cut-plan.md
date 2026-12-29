# Workflow Applet: first cut plan

Status: plan, 2026-12-28. Owner order of the same day: a RightPlace Applet for
workflows with RobinPath; it brings the RobinPath UI in from
`robinpath-project`; workflows get light create, read, update and delete first.

## 1. Outcome

A person adds a "Workflow" Applet to a project, sees the list of workflows in
RightPlace's left sidebar, creates one, edits it in the RobinPath node editor
(or as code), renames it and deletes it. An agent can do the same through
`rprp call`. What an agent changes shows in the open page without a reload.

> Since then (2026-12-29): the node view of section 2 was replaced by the editor in
> `page/canvas/`, and a workflow can be run (see "Running" in the README). What
> follows is the plan as it was.

Not in this cut: running a workflow. A Rust runner (`rp-robinpath-host`,
design in `rightplace-project/docs/proposals/2026-12-28-robinpath-rust-sidecar.md`)
is being built in another session. Add no run path; hide the UI's run
controls, module search, marketplace and AI chat instead of leaving dead
buttons.

## 2. Facts found (2026-12-28)

| Fact | Where |
|---|---|
| The workflow UI is the package `@robinpath/core-react` | `~/Dev/robinpath-project/apps/robinpath-react` (57,500 lines; `src/RobinPathNodes` 49,400) |
| A workflow is one RobinPath script string, not a graph | `RobinPathNodes` props `script`, `onChange(script, ast)`, `onScriptChange(script)` |
| The retired Applet used `RobinPathNodes` directly | `~/Dev/rightplace-bundles-old/rightplace-automation-marketing-bundle/shared/robinpath/RobinPathPage.tsx` (props near line 1160; theme in `robinpathThemeMapping.ts`) |
| The retired Applet stored a workflow as two files | `meta.json` (`id, name, description, icon, createdAt, updatedAt`) and `index.rp`; record shape in `rightplace-project/apps/rightplace-core/src-tauri/src/automations/mod.rs` |
| The package is not on npm; `@robinpath/core` 0.40.0 is | `npm view` |
| Monaco is used in three components only | `RobinPathEditor.tsx`, `RobinPathNodes/components/EditorPreview.tsx`, `ObjectEditor.tsx`, plus `modes/robinpathMonacoLang.ts` |
| About ten `localStorage` uses (panel sizes, theme) | `src/RobinPathNodes` |
| Runtime packages | `@xyflow/react`, `elkjs`, `json5`, `react-hook-form`, `react-icons`, `jotai`, `@robinpath/core` |
| A new Applet id cannot use `rprp app link` | `rprp app build --dir <folder>` opens a development session from the folder (read from code, not yet tried) |
| The kit provides | `react`, `react-dom`, `jotai` (not `jotai/utils`), `lucide-react`, `zod`, `@rightplace/ui`, `@rightplace/applet-sdk`, `@rightplace/code-editor` |
| A page may not use | `localStorage`, web `fetch`, `alert`, `window.open`, a CDN, uninstalled Monaco |

`robinpath-project` has other people's uncommitted work (`robinpath-wp`,
`robinpath-landing`). Read it only; change nothing there.

## 3. Decisions

1. **Id and place.** `@rightplace/workflow`, name "Workflow", folder
   `~/Dev/rightplace-applets/workflow`, in-app layout (`page/`, `backend/`),
   its own local git repository. No remote, no push, no release, no Channel.
2. **Resource type.** `rightplace.workflow.collection` (rule 67). One Resource
   holds many workflows.
3. **Storage.** In the Resource's own folder, one folder per workflow:
   `<workflowId>/meta.json` and `<workflowId>/index.rp`, the two files the
   retired Applet used. The backend reaches them through the `project.*`
   operations only. An id is one safe path segment; nothing is written outside
   the Resource folder.
4. **Methods.** `@rightplace/workflow.health`, `.list`, `.get`, `.create`,
   `.update`, `.delete`, each also a tool. Rust in `backend/` (rule 27).
5. **Page.** The list is in RightPlace's left sidebar (host sidebar model),
   with New, Rename, Delete and Copy context. The main area is the editor.
6. **UI port: copy, then edit the least possible.** Copy the needed source of
   `robinpath-react` verbatim into `page/vendor/robinpath-react/` with a
   `vendor.json` (source commit, local edits) and a `LOCAL-EDITS.md`. Do not
   reformat vendored files.
7. **Monaco.** First a small local adapter that gives the three components
   their `Editor` on top of `@rightplace/code-editor`. Bundle Monaco only if
   the adapter cannot carry what the node editor needs.
8. **`localStorage`.** One small shim for the vendored code (in memory, or the
   SDK's view state if the page SDK offers it).
9. **Theme.** Map RightPlace's CSS variables to the RobinPath theme, as the
   retired page did. Light and dark must both be readable.
10. **No Core change.** If Core lacks a general capability, stop and report it
    to the session that started this work; do not work around it in Core.

## 4. Steps

| # | Step | Done when |
|---|---|---|
| 1 | Scaffold: `applet.json`, `backend/`, `page/`, `.cargo/config.toml` | `rprp app build` answers `ok: true` with no diagnostics |
| 2 | Backend CRUD with input checks and unit tests | create, list, get, update, delete answer correctly through `rprp call`; an empty name, an id `../x`, an unknown id and a 2 MB script each answer with a clear error |
| 3 | Page: sidebar list, New, Rename, Delete, an editor boundary `page/components/WorkflowEditor.tsx` (`{script, onChange, readOnly}`) with the kit code editor inside | a screenshot shows the list and the editor; a rename through `rprp call` shows in the sidebar without a reload |
| 4 | Vendor copy of the RobinPath UI and its packages | the page builds with the copy present |
| 5 | Monaco adapter, storage shim, theme, hidden run controls | no page error in `rprp app logs` |
| 6 | Wire `RobinPathNodes` into `WorkflowEditor.tsx` with the code toggle | a sample script (statements, an `if`, a loop) shows as nodes; an edit saves and survives closing and reopening the tab; switching between two workflows shows the right one |
| 7 | Independent check, then repair | every row above re-checked by someone who did not write it |

A partial scaffold from an interrupted run is already in the folder
(`applet.json`, `backend/src/{lib,store,model,tests}.rs`, `.cargo/`), not
committed, not built. Read it, keep what is right, fix or replace the rest.

## 5. How to build and check

Follow `rightplace-project/.claude/skills/building-applets-on-internal/SKILL.md`.
Use only `"/Applications/RightPlace Core Internal.app/Contents/MacOS/rprp"`.
Page packages are added only with `rprp app add <name>@<version> --dir <folder>`.
Screens are read with `rprp ui screenshot`
(`.claude/skills/debugging-with-ui-screenshots/SKILL.md`).

Models to copy the shape from (read only): `../work-journal` (project file
storage), `../people`, `../rss-feed` (`page/vendor` convention). Guides:
`rightplace-project/apps/applet-skill/` (page rules, `left-sidebar.md`,
`hand-context-to-agents.md`), `.claude/skills/applet-ui/SKILL.md`,
`docs/design/frontend/ui-guidelines.md`. Rules of `CLAUDE.md` that bind the
page: 5, 6, 8 to 15, 32, 67, 87.

For the actual flow, create one Resource named "Workflow test" in a project
that is plainly a test or scratch project. If none is plainly so, create
nothing and report it. Leave two sample workflows in it.

## 6. Limits

- Never restart or quit the app.
- Never run `cargo` on anything under `rightplace-project` (rule 84). The kit
  builds the backend through `rprp`; `cargo test` inside this folder's
  `backend/` is allowed.
- This Mac ran out of memory today from an unbounded test. Run one heavy
  process at a time and nothing that can grow without a ceiling.
- Edit nothing in `rightplace-project`, `robinpath-project` or another Applet.
- Do not delete or change the owner's existing Resources.
- The same error twice with no new idea: stop and report what was run and seen.

## 7. Report

Commands run with their answers, the Resource and project used, screenshot
paths with what each shows, every local edit of the vendored code, bundle
size, and a plain list of what a person still cannot do.
