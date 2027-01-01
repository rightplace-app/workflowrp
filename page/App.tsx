import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button, useConfirm, useToast } from "@rightplace/ui";
import {
  getAppletUiState, setAppletUiState, useAppletQuery, useSidebarHost, type AppletCtx, type SidebarAction, type SidebarHostMenuItem,
} from "@rightplace/applet-sdk/v2";
import { Copy, ListStart, Pencil, Play, Plus, SquareFunction, Trash2, Zap } from "lucide-react";
import { api, messageOf, type Api, type WorkflowRow } from "./api.js";
import { DetailsModal, type Details } from "./components/DetailsModal.js";
import { ApprovalsView } from "./components/ApprovalsView.js";
import { AgentsView } from "./components/AgentsList.js";
import { WorkflowMenu } from "./components/WorkflowMenu.js";
import type { LineAsked, NewPart } from "./components/WorkflowEditor.js";
import { WorkflowSkeleton, WorkflowView } from "./components/WorkflowView.js";
import { setParts, setPlace, setWorkflows, type CanvasViews } from "./lib/canvas-views.js";
import { useCanvasViews } from "./lib/use-canvas-views.js";
import { copiedWords, copyErrorContext, copyWorkflowContext, placeOf, type ChosenSteps } from "./lib/copy-context.js";
import { CopyContextIcon } from "./lib/CopyContextIcon.js";
import { isHeld, onHeld } from "./lib/draft.ts";
import { useAgents } from "./lib/use-agents.js";
import { useTools } from "./lib/use-tools.js";
import { useEditorView } from "./lib/use-editor-view.js";
import { useRowsLeft } from "./lib/use-rows-left.js";
import { approvalOf, lineOf, runOf, useForgetGone, useRunner } from "./lib/use-runner.js";
import { RunForm } from "./components/runs/RunForm.js";
import { RunPage } from "./components/runs/RunPage.js";
import { lookAnew, newerOf, startRun, useRuns, ValuesWanted } from "./components/runs/use-runs.js";
import { useResources } from "./components/runs/use-resources.js";
import { ToolPlaces } from "./components/ToolPlaces.js";
import { readKey, runKey, type RunValue, type SavedRun } from "./lib/saved-runs.ts";
import type { Shown } from "./lib/rows-left.js";
import { draftKey } from "./lib/use-workflow-draft.js";
import { readScript } from "./canvas/model/read.ts";
import { seenOf } from "./lib/run/seen.ts";
import type { Run, RunState } from "./lib/run/types.ts";
import { AGENTS_ROW, APPROVALS_BLOCK, buildWorkflowSidebarModel, LIST_BLOCK, NEW_RUN, NEW_WORKFLOW, readRowId, RUNS_BLOCK, RUNS_SECTION, WORKFLOWS_SECTION } from "./lib/workflow-host-sidebar.js";
import { MAIN, partsOf, type Part } from "./lib/workflow-parts.js";

/** How long RightPlace may take to show the menu before the page draws its own. */
const HOST_SIDEBAR_WAIT_MS = 1_000;
const SAME_CLICK_MS = 500;
const NO_FEATURES: readonly string[] = [];

/** `address`: where a link brought one, such as `/resource/<id>?approve=<run>`. */
export default function App({ ctx, address }: { ctx: AppletCtx; address?: string }) {
  const methods = useMemo(() => api(ctx), [ctx]);
  const place = useMemo(() => placeOf(ctx), [ctx]);
  const toast = useToast();
  const confirm = useConfirm();
  const { data: rows, error } = useAppletQuery(ctx, useCallback(() => methods.list(), [methods]));
  const [openId, keepOpenId] = useOpenWorkflow(ctx);
  const [view, keepView] = useEditorView(ctx);
  const views = useCanvasViews(ctx);
  const [rowsLeft, keepRows] = useRowsLeft(ctx);
  const runs = useRuns(methods);
  const resources = useResources(ctx);
  const nameOf = useCallback((workflow: string, saved: string | null) => {
    const row = rows?.find((one) => one.id === workflow);
    // One whose workflow was deleted is not gone on with.
    return saved === null || !row ? row?.name : runs.all?.find((run) => run.id === saved)?.name;
  }, [rows, runs.all]);
  const flushOpen = useRef<(() => Promise<boolean>) | null>(null);
  const openNow = useRef(openId);
  openNow.current = openId;
  const tools = useTools(methods, resources);
  const toolsOfRun = {
    factsOf: (name: string) => tools.catalog.byId.get(name)?.tool,
    nameOf: resources.nameOf,
    save: async (workflow: string) => void (workflow === openNow.current && (await flushOpen.current?.())),
  };
  const runner = useRunner(ctx, { nameOf, look: () => lookAnew(methods, runs), isReady: rows !== undefined && runs.all !== undefined, onEnd: runs.onEnd, tools: toolsOfRun });
  useForgetGone(runner, rows, runs.all, openId ?? null);
  const allWaiting = useSyncExternalStore(runner.subscribe, runner.waiting, runner.waiting);
  const waiting = useMemo(() => allWaiting.filter((run) => !run.question!.to), [allWaiting]);
  // A notification brings one here.
  const [shown, setShown] = useState<Shown>(() => shownBy(address));
  useEffect(() => {
    const next = shownBy(address);
    if (next) setShown(next);
  }, [address]);
  const shownRun = shown?.startsWith("run:") ? shown.slice(4) : null;
  /** Goes up when the form for a new run is asked for with another workflow. */
  const [form, setForm] = useState(0);
  /** The saved run that is being changed. */
  const [editing, setEditing] = useState<string | null>(null);
  /** The values the run could not begin with, when they are others than those that are saved. */
  const [given, setGiven] = useState<readonly RunValue[] | null>(null);
  useEffect(() => void (editing === null && setGiven(null)), [editing]);
  const isApprovals = shown === "approvals";
  const agents = useAgents(methods);
  const waitingAgents = agents.agents.filter((agent) => !agent.isAllowed).length;
  const agentsRow = useMemo(() => ({ waiting: waitingAgents, isOpen: shown === "agents" }), [waitingAgents, shown]);
  const approvals = useMemo(() => ({ count: waiting.length, isOpen: isApprovals }), [waiting.length, isApprovals]);
  // Which of them runs now, or how it ended, for its row.
  const liveStates = useSyncExternalStore(seenOf(runner).subscribe, () => (runs.all ?? []).map((run) => newerOf(seenOf(runner).get(runKey(run.workflow, run.id)), runs.last.get(run.id))?.state ?? "").join());
  const runRows = useMemo(() => {
    const live = liveStates.split(",");
    return runs.all?.map((run, at) => ({ id: run.id, name: run.name, state: (live[at] || null) as RunState | null, isMissing: rows !== undefined && !rows.some((row) => row.id === run.workflow) }));
  }, [runs.all, liveStates, rows]);
  const [naming, setNaming] = useState<"new" | WorkflowRow | null>(null);
  /** A line of a workflow that somebody asked for. Its editor goes there, as soon as it is there. */
  const [lineAsked, setLineAsked] = useState<LineAsked | null>(null);
  /** The part of the open workflow that is shown. */
  const [chosenPart, setPart] = useState<string | null>(null);
  /** A function or event the menu of a workflow asked for. The editor of that workflow makes it, as soon as it is there. */
  const [newPart, setNewPart] = useState<{ workflow: string; kind: NewPart } | null>(null);
  // Until somebody goes to another one, it is the part in which the workflow was left.
  const part = chosenPart ?? ((openId && views?.of(openId)?.place?.part) || MAIN.id);
  const showPart = useCallback((next: string) => {
    setPart(next);
    if (openId) views?.change(setPlace(openId, { part: next }));
  }, [openId, views]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  /** The sections of the sidebar that are folded. What is made new is shown, so its section opens. */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const fold = useCallback((id: string, isFolded: boolean) => setFolded((now) => {
    if (now.has(id) === isFolded) return now;
    const next = new Set(now);
    if (isFolded) next.add(id);
    else next.delete(id);
    return next;
  }), []);
  /** Rows the host lists beside the sidebar (the pointer rests on them while they are closed). */
  const [pointed, setPointed] = useState<ReadonlySet<string>>(new Set());
  const withParts = useMemo(() => new Set([...expanded, ...pointed]), [expanded, pointed]);
  const { parts, broken, keepParts } = useParts(methods, rows, withParts, openId ?? null, views);
  /** A click on a workflow's row also turns it open or closed; the one that opened it leaves it open. */
  const justOpened = useRef<{ id: string; at: number } | null>(null);
  /** Made here and not in the list yet. */
  const justMade = useRef<string | null>(null);
  /** The open workflow, once it was in the list. */
  const wasThere = useRef<string | null>(null);
  const unsaved = useHeld(ctx, rows);

  const setOpenId = useCallback((id: string | null, next: string | null = null) => {
    keepOpenId(id);
    setPart(next);
    if (id && next) views?.change(setPlace(id, { part: next }));
  }, [keepOpenId, views]);
  const open = (id: string, next?: string) => {
    setShown(null);
    if (id !== openId) setOpenId(id, next);
    else if (next) showPart(next);
  };
  const followed = useRef<string | undefined>(undefined);
  useEffect(() => {
    const asked = lineOf(address);
    if (!rowsLeft || !asked || address === (followed.current ?? rowsLeft.followed)) return;
    followed.current = address;
    setLineAsked(asked);
  }, [address, rowsLeft]);
  // Its workflow is opened for it, whatever was open before. Once: whoever goes elsewhere meanwhile is not held here.
  const opened = useRef<LineAsked | null>(null);
  useEffect(() => {
    if (!lineAsked || !rows || openId === undefined) return;
    if (opened.current === lineAsked) return openId === lineAsked.workflow && shown === null ? undefined : setLineAsked(null);
    opened.current = lineAsked;
    if (rows.some((row) => row.id === lineAsked.workflow)) return open(lineAsked.workflow);
    setLineAsked(null);
    toast({ title: "This workflow was deleted", message: "So its line can not be shown.", severity: "info" });
  }, [lineAsked, rows, openId, shown]);
  // What was open in the sidebar, and which page of it. A link that brings one to an approval counts more.
  useEffect(() => {
    if (!rowsLeft?.isKept) return;
    setExpanded(new Set(rowsLeft.expanded));
    setFolded(new Set(rowsLeft.folded));
    setShown((now) => now ?? rowsLeft.shown);
  }, [rowsLeft]);
  useEffect(() => {
    if (rowsLeft && rows) keepRows({ expanded: rows.map((row) => row.id).filter((id) => expanded.has(id)), shown, folded: [...folded], followed: followed.current ?? rowsLeft.followed });
  }, [rowsLeft, keepRows, rows, expanded, shown, folded, lineAsked]);

  // A workflow that is opened shows its parts. The one that is open from the last time is as it was left.
  const isFirst = useRef(true);
  useEffect(() => {
    if (!openId || !rowsLeft) return;
    const isBack = isFirst.current && rowsLeft.isKept;
    isFirst.current = false;
    if (!isBack) setExpanded((now) => new Set(now).add(openId));
  }, [openId, rowsLeft]);

  // What was kept of a workflow goes with it, wherever it was deleted.
  useEffect(() => {
    if (!views || !rows) return;
    views.change(setWorkflows(new Set([...rows.map((row) => row.id), ...(justMade.current ? [justMade.current] : [])])), { stored: true });
  }, [views, rows]);

  // Keep something open: the kept workflow, else the newest one. One that was deleted elsewhere while somebody
  // was at work in it stays: it says so itself, and gives back what was typed.
  useEffect(() => {
    if (openId === undefined || !rows || (lineAsked && rows.some((row) => row.id === lineAsked.workflow))) return;
    const listed = rows.some((row) => row.id === openId);
    if (listed && justMade.current === openId) justMade.current = null;
    if (listed) wasThere.current = openId;
    if (listed || (openId !== null && openId === wasThere.current) || (openId !== null && openId === justMade.current)) return;
    const next = rows[0]?.id ?? null;
    if (next !== openId) setOpenId(next);
  }, [rows, openId, setOpenId, lineAsked]);

  const create = async (details: Details) => {
    const made = await methods.create(details);
    justMade.current = made.id;
    setOpenId(made.id);
    setShown(null);
    setNaming(null);
    fold(WORKFLOWS_SECTION, false);
  };
  const begin = (row: WorkflowRow, kind: NewPart) => {
    open(row.id);
    setNewPart({ workflow: row.id, kind });
  };
  const duplicate = async (row: WorkflowRow) => {
    try {
      // The copy has what is typed now, not what was saved a moment ago.
      if (row.id === openId) await flushOpen.current?.();
      const made = await methods.duplicate(row.id);
      justMade.current = made.id;
      setOpenId(made.id);
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const change = async (row: WorkflowRow, details: Details) => {
    if (row.id === openId) await flushOpen.current?.();
    // Only what was changed: somebody else may have written the other one while the window was open.
    const changed = { ...(details.name === row.name ? {} : { name: details.name }), ...(details.description === row.description ? {} : { description: details.description }) };
    if (Object.keys(changed).length > 0) await methods.update(row.id, changed);
    setNaming(null);
  };
  const remove = async (row: WorkflowRow) => {
    const yes = await confirm({
      title: `Delete “${row.name}”?`,
      description: "The workflow and its script are deleted. This cannot be undone.",
      confirmLabel: "Delete",
      variant: "danger",
      kind: "workflow.delete",
    });
    if (!yes) return;
    try {
      // A save on its way must not write the folder again after it is gone.
      if (row.id === openId) await flushOpen.current?.();
      await methods.remove(row.id);
      if (row.id === openId) setOpenId(rows?.find((other) => other.id !== row.id)?.id ?? null);
    } catch (failed) {
      toast({ title: "Not deleted", message: messageOf(failed), severity: "error" });
    }
  };
  const copyContext = async (row: WorkflowRow, steps?: ChosenSteps) => {
    try {
      toast(copiedWords(await copyWorkflowContext(ctx, row, steps)));
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const copyError = async (row: Pick<WorkflowRow, "id" | "name">, run: Run, saved?: string) => {
    try {
      toast(copiedWords(await copyErrorContext(ctx, row, run, saved), true));
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const copyText = async (text: string) => {
    try {
      if (!ctx.sdk.clipboard) throw new Error("This page cannot use the clipboard.");
      await ctx.sdk.clipboard.write(text);
      toast({ title: "Script copied", message: "Paste it into a new workflow, or keep it in a file.", severity: "success" });
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const start = async (run: SavedRun, values: readonly RunValue[] | null) => {
    setShown(`run:${run.id}`);
    try {
      // What is typed now is run, not what was saved a moment ago.
      const isSaved = run.workflow !== openId || (await flushOpen.current?.()) !== false;
      if (!isSaved || isHeld(draftKey(ctx, run.workflow))) throw new Error("The last changes of this workflow are not saved. Open it first.");
      await startRun(methods, runner, run, values, resources, "page");
    } catch (failed) {
      // The form shows what is asked for.
      if (failed instanceof ValuesWanted) {
        setEditing(run.id);
        setGiven(values);
      }
      toast({ title: "Not run", message: messageOf(failed), severity: "error" });
    }
  };
  const editRun = (id: string) => {
    setShown(`run:${id}`);
    setEditing(id);
  };
  const removeRun = async (run: SavedRun) => {
    const yes = await confirm({ title: `Delete “${run.name}”?`, description: "The saved run and its history on this computer are deleted. The workflow stays.", confirmLabel: "Delete", variant: "danger", kind: "workflow.run.delete" });
    if (!yes) return;
    try {
      await methods.deleteRun(run.id);
      runner.forget(runKey(run.workflow, run.id));
      await runs.history.forget(run.id);
      setShown((now) => (now === `run:${run.id}` ? null : now));
      await runs.again();
    } catch (failed) {
      toast({ title: "Not deleted", message: messageOf(failed), severity: "error" });
    }
  };
  const runMenuOf = (id: string): SidebarHostMenuItem[] => {
    const run = runs.all?.find((one) => one.id === id);
    if (!run) return [];
    return [
      { label: "Run", icon: Play, onAction: () => void start(run, null) },
      { label: "Edit", icon: Pencil, onAction: () => editRun(id) },
      { label: "Duplicate", icon: Copy, onAction: () => void methods.saveRun({ name: `${run.name} copy`.slice(0, 120), workflow: run.workflow, values: run.values }).then((made) => runs.again().then(() => editRun(made.id)), (failed) => toast({ title: "Not copied", message: messageOf(failed), severity: "error" })) },
      { separator: true },
      { label: "Delete …", icon: Trash2, danger: true, onAction: () => void removeRun(run) },
    ];
  };
  const ways = useMemo(() => {
    const { setup } = ctx.sdk;
    return { look: methods.program, ...(setup ? { setup: () => setup.open() } : {}) };
  }, [ctx, methods]);
  const menuOf = (row: WorkflowRow): SidebarHostMenuItem[] => [
    { label: "New function", icon: SquareFunction, onAction: () => begin(row, "function") },
    { label: "New event", icon: Zap, onAction: () => begin(row, "event") },
    { separator: true },
    { label: "New run with values", icon: ListStart, onAction: () => (setOpenId(row.id), setShown("run:new"), setForm((count) => count + 1)) },
    { label: "Name and description", icon: Pencil, onAction: () => setNaming(row) },
    { label: "Duplicate", icon: Copy, onAction: () => void duplicate(row) },
    { separator: true },
    { label: "Copy context", icon: CopyContextIcon, onAction: () => void copyContext(row) },
    { label: "Delete …", icon: Trash2, danger: true, onAction: () => void remove(row) },
  ];

  const runsRow = useMemo(() => ({ all: runRows, openId: shownRun, isOpen: shownRun !== null }), [runRows, shownRun]);
  const features = ctx.sdk.workspaces?.capabilities?.sidebarFeatures ?? NO_FEATURES;
  const model = useMemo(
    () => buildWorkflowSidebarModel({ rows, failed: Boolean(error), openId: openId ?? null, openPart: part, parts, broken, unsaved, expanded, place, approvals, agents: agentsRow, runs: runsRow, folded, features }),
    [rows, error, openId, part, parts, broken, unsaved, expanded, place, approvals, agentsRow, runsRow, folded, features],
  );
  const { hostSidebar } = useSidebarHost({
    ctx,
    model,
    onAction: (action: SidebarAction, host) => {
      if ((action.type === "sectionAction" || action.type === "emptyAction") && action.id === NEW_WORKFLOW) setNaming("new");
      else if (action.type === "sectionToggle") fold(action.id, action.collapsed);
      else if (action.type === "sectionAction" && action.id === NEW_RUN) setShown("run:new");
      else if (action.type === "select" && action.blockId === RUNS_BLOCK) {
        setEditing(null);
        setShown(`run:${action.id}`);
      } else if (action.type === "contextMenu" && action.blockId === RUNS_BLOCK) host.presentMenu(action.token, action.id === null ? [{ label: "New run", icon: Plus, onAction: () => setShown("run:new") }] : runMenuOf(action.id));
      else if (action.type === "select" && action.blockId === APPROVALS_BLOCK) setShown(action.id === AGENTS_ROW ? "agents" : "approvals");
      else if (action.type === "select") {
        const row = readRowId(action.id);
        if (row.workflow !== openId && !row.part) justOpened.current = { id: row.workflow, at: Date.now() };
        open(row.workflow, row.part);
      } else if (action.type === "expand") {
        const now = new Set(action.expanded);
        if (justOpened.current && Date.now() - justOpened.current.at < SAME_CLICK_MS) now.add(justOpened.current.id);
        justOpened.current = null;
        setExpanded(now);
      } else if (action.type === "loadChildren" && action.blockId === LIST_BLOCK) {
        setPointed((now) => (now.has(action.id) ? now : new Set(now).add(action.id)));
      } else if (action.type === "contextMenu" && action.blockId === LIST_BLOCK) {
        const at = action.id === null ? null : readRowId(action.id).workflow;
        const row = rows?.find((entry) => entry.id === at);
        host.presentMenu(action.token, row ? menuOf(row) : [{ label: "New workflow", icon: Plus, onAction: () => setNaming("new") }]);
      }
    },
  });
  const ownMenu = useOwnMenu(hostSidebar, typeof ctx.sdk.workspaces?.setSidebar === "function");

  const run = shownRun === null ? undefined : runs.all?.find((one) => one.id === shownRun);
  return (
    <ToolPlaces tools={tools} resources={resources}>
    <div className="page-workflow">
      {ownMenu && rows && rows.length > 0 && (
        <WorkflowMenu
          rows={rows}
          openId={openId ?? null}
          openPart={shown === null ? part : ""}
          parts={parts[openId ?? ""] ?? [MAIN]}
          broken={broken}
          unsaved={unsaved}
          resourceId={ctx.resourceId}
          approvals={approvals}
          onApprovals={() => setShown("approvals")}
          runs={runRows ?? []}
          openRun={shownRun}
          onRun={(id) => (setEditing(null), setShown(`run:${id}`))}
          onNewRun={() => setShown("run:new")}
          runMenuOf={runMenuOf}
          folded={folded}
          onFold={fold}
          isAgents={shown === "agents"}
          onAgents={() => setShown("agents")}
          onOpen={open}
          onNew={() => setNaming("new")}
          menuOf={menuOf}
        />
      )}
      <main className="page-workflow__main">
        {isApprovals && rows ? (
          <ApprovalsView
            waiting={waiting}
            nameOf={(key) => nameOf(readKey(key).workflow, readKey(key).saved) ?? "Workflow"}
            resourceId={ctx.resourceId}
            onAnswer={runner.answer}
            onOpen={(key) => {
              const { workflow, saved } = readKey(key);
              if (saved === null) open(workflow);
              else setShown(`run:${saved}`);
            }}
            onStop={(workflow) => runner.stop(workflow)}
          />
        ) : shownRun !== null && rows && runs.all && (shownRun === "new" || run) ? (
          shownRun === "new" || editing === shownRun ? (
            <RunForm
              key={shownRun === "new" ? `new ${form}` : shownRun} methods={methods} rows={rows} resources={resources} run={run} start={given ?? undefined} workflow={openId}
              onDone={async (saved, isRun) => {
                fold(RUNS_SECTION, false);
                await runs.again();
                setEditing(null);
                setShown(`run:${saved.id}`);
                if (isRun) await start(saved, null);
              }}
              onClose={() => (setEditing(null), shownRun === "new" && setShown(null))}
            />
          ) : (
            <RunPage
              key={shownRun} run={run!} runs={runs} runner={runner} row={rows.find((row) => row.id === run!.workflow)} resources={resources} ways={ways} agents={agents.agents.filter((agent) => agent.isAllowed).map((agent) => agent.name)}
              width={view?.outcomeWidth} onWidth={(outcomeWidth) => keepView({ outcomeWidth })}
              onError={{
                ...(rows.some((row) => row.id === run!.workflow) ? { onSpot: ({ line, column, code }) => setLineAsked({ workflow: run!.workflow, line, column, code }) } : {}),
                onCopy: (one) => void copyError(rows.find((row) => row.id === run!.workflow) ?? { id: run!.workflow, name: run!.name }, one, run!.name),
              }}
              onStart={(values) => void start(run!, values)} onEdit={() => setEditing(shownRun)} onOpen={() => open(run!.workflow)}
            />
          )
        ) : shown === "agents" && rows ? (
          <AgentsView ctx={ctx} methods={methods} agents={agents} />
        ) : openId && rows && view && views ? (
          <WorkflowView
            key={openId}
            ctx={ctx}
            methods={methods}
            id={openId}
            rows={rows}
            view={view}
            views={views}
            onViewChange={keepView}
            part={part}
            onPart={showPart}
            onParts={keepParts}
            flushRef={flushOpen}
            onCopyContext={(row, steps) => void copyContext(row, steps)}
            onDetails={setNaming}
            runner={runner}
            agents={agents}
            tools={tools}
            newPart={newPart?.workflow === openId ? newPart.kind : null}
            onNewPart={() => setNewPart(null)}
            lineAsked={lineAsked?.workflow === openId ? lineAsked : null}
            onLineShown={() => setLineAsked(null)}
            onCopyRun={(row, one) => void copyError(row, one)}
            onCopyText={(text) => void copyText(text)}
            onClose={() => setOpenId(rows[0]?.id ?? null)}
          />
        ) : !rows && error ? (
          <p className="page-workflow__message" role="alert">The workflows could not be read: {messageOf(error)}</p>
        ) : !rows || !view || !views || openId === undefined || rows.length > 0 ? (
          <WorkflowSkeleton />
        ) : (
          <div className="page-workflow__empty">
            <h2>No workflows yet</h2>
            <p>A workflow is a list of steps written in RobinPath.</p>
            <Button onClick={() => setNaming("new")}><Plus /> New workflow</Button>
          </div>
        )}
      </main>
      {naming === "new" && <DetailsModal title="New workflow" action="Create" onSubmit={create} onClose={() => setNaming(null)} />}
      {naming && naming !== "new" && <DetailsModal title="Name and description" action="Save" initial={naming} onSubmit={(details) => change(naming, details)} onClose={() => setNaming(null)} />}
    </div>
    </ToolPlaces>
  );
}

/** What a link leads to: an approval, or a saved run. */
function shownBy(address: string | undefined): Shown {
  if (approvalOf(address) !== null) return "approvals";
  const run = runOf(address);
  return run === null ? null : `run:${run}`;
}

/** The open workflow, kept in Applet State. `undefined` until the kept value is read. */
function useOpenWorkflow(ctx: AppletCtx): [string | null | undefined, (id: string | null) => void] {
  const key = `workflow:${ctx.resourceId}:open`;
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const found = (kept: string | null) => live && setId((now) => (now === undefined ? kept : now));
    getAppletUiState(ctx, key, "").then((kept) => found(kept || null), () => found(null));
    return () => {
      live = false;
    };
  }, [ctx, key]);
  const open = useCallback(
    (next: string | null) => {
      setId(next);
      setAppletUiState(ctx, key, next ?? "").catch((error) => console.warn("[workflow] the open workflow was not kept:", error));
    },
    [ctx, key],
  );
  return [id, open];
}

/** The parts of the workflows whose rows show them. The open workflow's come from its editor. */
function useParts(methods: Api, rows: WorkflowRow[] | undefined, expanded: ReadonlySet<string>, openId: string | null, views: CanvasViews | undefined) {
  const [parts, setAll] = useState<Readonly<Record<string, Part[]>>>({});
  /** The workflows whose script cannot be read, as far as this page looked into them. */
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const read = useRef(new Map<string, number>());
  const known = useRef<Record<string, Part[]>>({});
  const keepParts = useCallback((id: string, found: Part[], readable = true) => {
    if (readable) {
      views?.change(setParts(id, found, known.current[id]));
      known.current[id] = found;
    }
    setAll((now) => ({ ...now, [id]: found }));
    setBroken((now) => (now.has(id) !== readable ? now : new Set(readable ? [...now].filter((other) => other !== id) : [...now, id])));
  }, [views]);
  useEffect(() => {
    if (!views) return;
    for (const row of rows ?? []) {
      if (!expanded.has(row.id) || row.id === openId || read.current.get(row.id) === row.updatedAt) continue;
      read.current.set(row.id, row.updatedAt);
      methods.get(row.id).then(
        ({ script }) => {
          const found = readScript(script);
          keepParts(row.id, partsOf(found), !found.problems.some((problem) => problem.locks));
        },
        () => setAll((now) => ({ ...now, [row.id]: now[row.id] ?? [MAIN] })), // it could not be fetched
      );
    }
  }, [methods, rows, expanded, openId, views, keepParts]);
  return { parts, broken, keepParts };
}

/** The workflows with something that could not be saved when they were left. It waits until they are opened again. */
function useHeld(ctx: AppletCtx, rows: WorkflowRow[] | undefined): ReadonlySet<string> {
  const held = useSyncExternalStore(onHeld, () => (rows ?? []).filter((row) => isHeld(draftKey(ctx, row.id))).map((row) => row.id).join(" "));
  return useMemo(() => new Set(held.split(" ").filter(Boolean)), [held]);
}

function useOwnMenu(hostSidebar: boolean, possible: boolean): boolean {
  const [waited, setWaited] = useState(!possible);
  useEffect(() => {
    if (waited) return;
    const timer = setTimeout(() => setWaited(true), HOST_SIDEBAR_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waited]);
  return waited && !hostSidebar;
}
